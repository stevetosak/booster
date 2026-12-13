package board

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// The Tasks of each Project with the session that works on each, for the cards.
// They come from the same reads as the Board, and one more thing reads them
// again: Changed, at a sign that a Task began, moved or ended. Such a read is one
// kalfa run for one Project, and none runs without a sign.

const (
	// settle gathers the signs that come together, as at the start of a session.
	settle = 200 * time.Millisecond
	// gap is the least time between two reads that Changed asks for of one
	// Project, so that agents that stop and go on all the time cost little.
	gap = 3 * time.Second
)

// asking is how Changed paces the reads of one Project.
type asking struct {
	coming bool      // a read waits for its time
	last   time.Time // when the last one began
}

// taskList is one read of a Project's Tasks.
type taskList struct {
	all   []kalfa.Task
	shown []kalfa.Task // the ones that the Board shows, in its order
	Reading
}

// lastTasks is what the cards go by. A read that fails changes only the fault:
// a kalfa that does not answer for a moment takes no card's Task away.
type lastTasks struct {
	list     *taskList           // nil before the first good read
	closings map[string]Closing  // how the Tasks of Sources.Linked were closed, by id; never changed
	plans    map[string]CardPlan // how far the Plans of Sources.Plans are, by the Task's id; never changed
	fault    string              // why the read after it failed
}

// Closing is how a Task was closed.
type Closing struct {
	At    time.Time // when; a Task that was closed at another moment is read again
	Parts []kalfa.Part
	Err   string // why kalfa did not give them
}

// Text is a closing part; "" when the close has none.
func (c Closing) Text(name string) string {
	for _, p := range c.Parts {
		if p.Name == name {
			return p.Text
		}
	}
	return ""
}

// ErrNoTask says that kalfa has no such Task, or booster no such Project.
var ErrNoTask = errors.New("no such Task")

// Changed says that the Tasks of a Project may have changed. The Board reads
// them again soon, once for the calls that come together; it does not block.
func (b *Board) Changed(name string) {
	name = strings.ToLower(name)
	b.mu.Lock()
	defer b.mu.Unlock()
	a := b.asked[name]
	if a == nil {
		a = &asking{}
		b.asked[name] = a
	}
	if a.coming {
		return
	}
	a.coming = true
	time.AfterFunc(max(b.settle, b.gap-time.Since(a.last)), func() {
		b.mu.Lock()
		a.coming, a.last = false, time.Now()
		b.mu.Unlock()
		b.readAgain(name)
	})
}

// ChangedIn is Changed for the Project whose worktree a folder is in. It does
// not block.
func (b *Board) ChangedIn(dir string) {
	go func() {
		overview, err := b.src.Projects()
		if err != nil {
			return
		}
		if i, _ := project.Locate(dir, overview.Projects); i >= 0 {
			b.Changed(overview.Projects[i].Name)
		}
	}()
}

// ChangedBy is Changed for the Projects that an Agent owns, as far as the
// registry was read. It does not block.
func (b *Board) ChangedBy(agent string) {
	b.mu.Lock()
	r := b.agents
	b.mu.Unlock()
	if r == nil || r.running() {
		return
	}
	go func() {
		overview, err := b.src.Projects()
		if err != nil {
			return
		}
		for _, p := range overview.Projects {
			if a, ok := ownerOf(p, r.value.agents); ok && a.Name == agent {
				b.Changed(p.Name)
			}
		}
	}()
}

// Owner is the Agent that owns a Project's repository. Where the registry as it
// was read names none, it is read again: the Agent may be a new one.
func (b *Board) Owner(ctx context.Context, name string) (string, error) {
	overview, err := b.src.Projects()
	if err != nil {
		return "", err
	}
	i := projectNamed(name, overview.Projects)
	if i < 0 {
		return "", fmt.Errorf("booster has no Project %s", name)
	}
	for again := false; ; again = true {
		r, fresh, err := b.registry(ctx, again)
		if err != nil {
			return "", err
		}
		a, ok := ownerOf(overview.Projects[i], r.agents)
		switch {
		case ok:
			return a.Name, nil
		case !fresh && !again:
			continue
		case len(r.Errors) > 0:
			return "", fmt.Errorf("kalfa's registry cannot be read: %s", strings.Join(r.Errors, "; "))
		}
		return "", fmt.Errorf("no Agent of kalfa's registry owns the Project %s", name)
	}
}

// registry gives the registry, read again when it is too old or with force;
// fresh says that this call began the read.
func (b *Board) registry(ctx context.Context, force bool) (_ registry, fresh bool, err error) {
	b.mu.Lock()
	if fresh = stale(b.agents, force, b.now()); fresh {
		b.beginAgents()
	}
	r := b.agents
	b.mu.Unlock()
	select {
	case <-r.done:
		return r.value, fresh, nil
	case <-ctx.Done():
		return registry{}, fresh, ctx.Err()
	}
}

// KnownOwner is the Agent that owns a Project's repository, by the registry as
// it was read last; it runs no kalfa.
func (b *Board) KnownOwner(name string) (string, bool) {
	overview, err := b.src.Projects()
	if err != nil {
		return "", false
	}
	i := projectNamed(name, overview.Projects)
	if i < 0 {
		return "", false
	}
	b.mu.Lock()
	agents := b.owners
	b.mu.Unlock()
	a, ok := ownerOf(overview.Projects[i], agents)
	return a.Name, ok
}

// KnownAgents are the Agents of the registry as it was read last; it runs no
// kalfa. A read that fails changes nothing, and before the first good one there
// are none.
func (b *Board) KnownAgents() []kalfa.Agent {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.owners
}

func ownerOf(p project.Detail, agents []kalfa.Agent) (kalfa.Agent, bool) {
	if len(p.Worktrees) == 0 {
		return kalfa.Agent{}, false
	}
	i, ok := ownersOf(agents).repos[p.Worktrees[0].Key]
	if !ok {
		return kalfa.Agent{}, false
	}
	return agents[i], true
}

func projectNamed(name string, projects []project.Detail) int {
	return slices.IndexFunc(projects, func(p project.Detail) bool { return strings.EqualFold(p.Name, name) })
}

// readAgain begins a read of the Project's Tasks that sees all that happened
// until now.
func (b *Board) readAgain(name string) {
	overview, err := b.src.Projects()
	if err != nil {
		return
	}
	i := projectNamed(name, overview.Projects)
	if i < 0 {
		return // it left the list
	}
	p := overview.Projects[i]
	b.mu.Lock()
	r := b.readsOf(p.Dir)
	before := r.tasks
	b.mu.Unlock()
	if before != nil {
		<-before.done // it may have begun before the change
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if r.tasks == before { // else another one began since
		b.beginTasks(p, r)
	}
}

// beginTasks begins a read of a Project's Tasks. The Board has them at once; the
// cards have them once it is also read how the linked ones were closed, so that
// no closed Task shows without its result. The lock is held.
func (b *Board) beginTasks(p project.Detail, r *projectReads) {
	tasks := &read[taskList]{done: make(chan struct{})}
	r.tasks = tasks
	go func() {
		tasks.value = b.readTasks(p)
		close(tasks.done)
		b.keep(p, r, tasks.value)
		if b.src.OnTasks != nil {
			b.src.OnTasks()
		}
	}()
}

func (b *Board) readTasks(p project.Detail) taskList {
	if p.Error != "" { // git cannot read the checkout, so kalfa cannot either
		return taskList{Reading: Reading{ReadAt: b.now(), Errors: []string{p.Error}}}
	}
	var tasks []kalfa.Task
	var err error
	b.side(func() { tasks, err = b.src.Kalfa.Tasks(context.Background(), p.Dir) })
	return taskList{all: tasks, shown: b.shown(tasks), Reading: Reading{ReadAt: b.now(), Errors: texts(err)}}
}

// keep makes t what the cards go by.
func (b *Board) keep(p project.Detail, r *projectReads, t taskList) {
	b.mu.Lock()
	had := r.last
	b.mu.Unlock()
	next := lastTasks{list: &t}
	if next.fault = strings.Join(t.Errors, "; "); next.fault != "" {
		next.list, next.closings, next.plans = had.list, had.closings, had.plans
	} else {
		next.closings, next.plans = b.closingsOf(p, t.all, had.closings), b.plansOf(p, t.all, had.plans)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if r.last.list == nil || !t.ReadAt.Before(r.last.list.ReadAt) { // else a later read was faster
		r.last = next
	}
}

// closingsOf reads how the linked Tasks were closed. A Task is closed once, so
// each is read once, and again only where kalfa failed.
func (b *Board) closingsOf(p project.Detail, tasks []kalfa.Task, had map[string]Closing) map[string]Closing {
	out := map[string]Closing{}
	if b.src.Linked == nil {
		return out
	}
	linked := b.src.Linked(p.Name)
	var mu sync.Mutex // of out
	var reads []func()
	for _, t := range tasks {
		if t.Status != kalfa.StatusClosed || !slices.Contains(linked, t.ID) {
			continue
		}
		at := t.ClosedMoment()
		if c, ok := had[t.ID]; ok && c.Err == "" && c.At.Equal(at) {
			out[t.ID] = c
			continue
		}
		reads = append(reads, func() {
			parts, err := b.src.Kalfa.Closing(context.Background(), p.Dir, t.ID)
			c := Closing{At: at, Parts: parts}
			if err != nil {
				c.Err = err.Error()
			}
			mu.Lock()
			defer mu.Unlock()
			out[t.ID] = c
		})
	}
	b.side(reads...)
	return out
}

// Tasks is what the Board knows of every Project's Tasks, with the sessions as
// they are now. To make it runs no kalfa.
type Tasks struct {
	known
	last []lastTasks              // by the Projects' places
	on   map[taskID]*session.Info // the live session of each Task that has one
}

// taskID names a Task by its Project's place in the list and its id.
type taskID struct {
	project int
	id      string
}

// WorkedTask is a Task with where it is worked on.
type WorkedTask struct {
	kalfa.Task
	Project string
	// Checkout is the one that has the Task's branch, and for a Task with no
	// branch, an orchestrator's, the main one; none when no checkout has it.
	Checkout string
	// Session is the live session that the Agents tree gives the Task to; nil
	// when none lives.
	Session *session.Info
	// Closing is how the Task was closed; nil for one that is open, and for one
	// that no card waited for at the last read.
	Closing *Closing
	// Plan is how far the Plan of its card is; nil for a card that is none, and
	// where no page has it.
	Plan *CardPlan
	// Fault says why the last read failed; the Task is then as it was before.
	Fault string
}

// Tasks joins what was read with the sessions and the Projects.
func (b *Board) Tasks(sessions []session.Info, projects []project.Detail) Tasks {
	t := Tasks{known: known{projects: projects}, on: map[taskID]*session.Info{}}
	b.mu.Lock()
	for _, p := range projects {
		var last lastTasks
		if r := b.projects[p.Dir]; r != nil {
			last = r.last
		}
		var w work
		if last.list != nil {
			w.tasks = last.list.shown
		}
		t.last, t.work = append(t.last, last), append(t.work, w)
	}
	b.mu.Unlock()
	for _, s := range byStart(sessions) {
		if s.Kind == session.KindShell {
			continue
		}
		i, task := t.taskOf(s)
		if task == nil {
			continue
		}
		// Of several it is the one that waits for the Operator, else the last
		// that started.
		id := taskID{i, task.ID}
		if on := t.on[id]; on == nil || !Waits(*on) || Waits(s) {
			t.on[id] = &s
		}
	}
	return t
}

// Waits says that a session's agent asks the Operator.
func Waits(s session.Info) bool {
	return s.Status != nil && s.Status.State == agentstate.Waiting
}

// Find gives a Task of a Project. ErrNoTask says that there is none; another
// error, that kalfa did not say yet.
func (t Tasks) Find(name, id string) (WorkedTask, error) {
	i := projectNamed(name, t.projects)
	if i < 0 {
		return WorkedTask{}, fmt.Errorf("%w: booster has no Project %s", ErrNoTask, name)
	}
	last := t.last[i]
	switch {
	case last.list == nil && last.fault != "":
		return WorkedTask{}, fmt.Errorf("the Tasks of %s cannot be read: %s", name, last.fault)
	case last.list == nil:
		return WorkedTask{}, fmt.Errorf("the Tasks of %s were not read yet", name)
	}
	at := slices.IndexFunc(last.list.all, func(k kalfa.Task) bool { return k.ID == id })
	if at < 0 {
		return WorkedTask{}, fmt.Errorf("%w: kalfa has no Task %s in %s", ErrNoTask, id, name)
	}
	return t.worked(i, last.list.all[at]), nil
}

// Live are the open Tasks on which a session works, in the order of the
// Projects and of the Board.
func (t Tasks) Live() []WorkedTask {
	var out []WorkedTask
	for i, w := range t.work {
		for _, task := range w.tasks {
			if task.Status == kalfa.StatusOpen && t.on[taskID{i, task.ID}] != nil {
				out = append(out, t.worked(i, task))
			}
		}
	}
	return out
}

func (t Tasks) worked(i int, task kalfa.Task) WorkedTask {
	p := t.projects[i]
	out := WorkedTask{Task: task, Project: p.Name, Session: t.on[taskID{i, task.ID}], Fault: t.last[i].fault}
	at := worktreeWith(task.Branch, p.Worktrees)
	if task.Branch == "" && len(p.Worktrees) > 0 {
		at = 0
	}
	if at >= 0 {
		out.Checkout = p.Worktrees[at].Dir
	}
	if c, ok := t.last[i].closings[task.ID]; ok && task.Status == kalfa.StatusClosed {
		out.Closing = &c
	}
	if plan, ok := t.last[i].plans[task.ID]; ok {
		out.Plan = &plan
	}
	return out
}

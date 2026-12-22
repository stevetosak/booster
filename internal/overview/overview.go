// Package overview makes the Overview: the Tasks, Plans and deferred items of every
// Project, as kalfa gives them, with the worktree and the live sessions of
// each open Task; and kalfa's Agents with their sessions and request threads.
//
// A kalfa run costs about 0.3 s, so the Overview keeps what it read. It reads
// again only when a client asks and what it has is older than MaxAge, or when
// the client forces it; clients that ask during a read share it. The Tasks of a
// Project are a read of their own, which Changed asks for (see tasks.go).
package overview

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/past"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

const (
	// MaxAge is how old what the Overview shows may be.
	MaxAge = 60 * time.Second
	// ClosedDays is how long a closed Task stays on the Overview.
	ClosedDays = 14
	// maxRuns is how many kalfa run at once.
	maxRuns = 4
)

// Kalfa reads one repository's work, and the Agents and their threads;
// *kalfa.Client is the one that runs kalfa.
type Kalfa interface {
	Tasks(ctx context.Context, dir string) ([]kalfa.Task, error)
	Closing(ctx context.Context, dir, id string) ([]kalfa.Part, error)
	Plans(ctx context.Context, dir string) ([]kalfa.Plan, []string, error)
	Deferred(ctx context.Context, dir string, layer kalfa.Layer) ([]kalfa.Deferred, []string, error)
	Agents(ctx context.Context, dir string) ([]kalfa.Agent, []string, error)
	Requests(ctx context.Context, dir string) ([]kalfa.Request, []string, error)
	Nudge(ctx context.Context, dir string) (string, error)
}

// Sources is what the Overview is made from.
type Sources struct {
	Kalfa    Kalfa
	Projects func() (project.Overview, error)
	Sessions func() []session.Info
	// Linked are the ids of the Tasks of a Project that a card waits for, so
	// that how they were closed is read too; none without it.
	Linked func(project string) []string
	// Plans are the Tasks of a Project whose card is a Plan, by their ids, with
	// the card's title; none without it.
	Plans func(project string) map[string]string
	// OnTasks, when set, runs after each read of a Project's Tasks, and OnAgents
	// after each one of the registry. They must not block.
	OnTasks, OnAgents func()
	// Home is the folder the personal deferred items, the Agents and their
	// threads are read in.
	Home string
	// Nudge has each read of the Agents first run kalfa agents request nudge, which
	// starts a request session for a thread that has none: on in one core only,
	// so that a dev core never starts a second one.
	Nudge bool
	// Activity is what the activity keeps of the time before now; nil for a log
	// that ends with the Overview.
	Activity *activity.Log
	// Past are the sessions that ended; nil for none.
	Past *past.Store
}

// View is the Overview at one moment.
type View struct {
	Projects []Project `json:"projects"` // in the registry's order
	Personal Personal  `json:"personal"`
	// Folders are the live sessions in no Project's worktree.
	Folders []Session `json:"folders"`
	Agents  Agents    `json:"agents"`
}

// Project is one Project's work.
type Project struct {
	Name     string           `json:"name"`
	Dir      string           `json:"dir"`   // the main checkout
	Tasks    []Task           `json:"tasks"` // the open ones first, the last written first
	Plans    []kalfa.Plan     `json:"plans"` // the open ones
	Finished []FinishedPlan   `json:"finished"`
	Deferred []kalfa.Deferred `json:"deferred"`
	Sessions []Session        `json:"sessions"` // the live ones in its worktrees
	Reading
}

// FinishedPlan is a Plan that is done and that one of the closed Tasks on the
// Overview worked on. kalfa does not say when a Plan ended, and an older one
// would only make the answer longer.
type FinishedPlan struct {
	Path  string `json:"path"`
	Title string `json:"title"`
}

// Session is a live session, with what its agent does.
type Session struct {
	ID     string             `json:"id"`
	Kind   session.Kind       `json:"kind"`
	Dir    string             `json:"dir"`
	Status *agentstate.Status `json:"status,omitempty"` // nil for a program that is no agent
	Shown  *agentstate.Shown  `json:"shown,omitempty"`  // what the Operator is shown of it
}

// Personal is the deferred work of no one Project.
type Personal struct {
	Deferred []kalfa.Deferred `json:"deferred"`
	Reading
}

// Reading says when a part of the Overview was read and what went wrong.
type Reading struct {
	ReadAt   time.Time `json:"readAt"`
	Problems []string  `json:"problems"` // faults kalfa found in pages and items it left out
	Errors   []string  `json:"errors"`   // reads that failed; what they would give is missing
}

// Task is a Task with where it is worked on; a closed Task has no place.
type Task struct {
	kalfa.Task
	Worktree string `json:"worktree,omitempty"` // the checkout that has the Task's branch
	// Sessions are the ids of the live sessions in it, or of the one that a Task
	// with no branch names.
	Sessions []string `json:"sessions,omitempty"`
}

// Overview keeps what it read of each Project.
type Overview struct {
	src  Sources
	now  func() time.Time
	runs chan struct{} // a slot per running kalfa
	// settle and gap pace the reads that Changed asks for.
	settle, gap time.Duration

	mu       sync.Mutex
	projects map[string]*projectReads // by main checkout
	personal *read[work]
	agents   *read[registry]
	owners   []kalfa.Agent      // the registry as it was read last; nil before the first good read
	threads  []kalfa.Request    // the live threads as they were read last
	asked    map[string]*asking // by the Project's name in lower case

	settling sync.Mutex // held while SettlePast runs
}

// projectReads are the reads of one Project.
type projectReads struct {
	tasks *read[taskList]
	rest  *read[work] // the Plans and the deferred items
	last  lastTasks
}

// work is what kalfa gives of one Project, or of the personal layer.
type work struct {
	tasks    []kalfa.Task // the ones shown
	old      []kalfa.Task // the ones closed too long ago to be shown; only the cards have them
	all      []kalfa.Task // every one, in kalfa's order
	plans    []kalfa.Plan // the open ones
	finished []FinishedPlan
	deferred []kalfa.Deferred
	Reading
}

// read is one read of T, running or done.
type read[T dated] struct {
	done  chan struct{} // closed once value is set
	value T
}

// dated is what a read gives: it says when it was read.
type dated interface{ readAt() time.Time }

func (r Reading) readAt() time.Time { return r.ReadAt }

func (r *read[T]) running() bool {
	select {
	case <-r.done:
		return false
	default:
		return true
	}
}

// New makes an Overview that has read nothing yet.
func New(src Sources) *Overview {
	if src.Activity == nil {
		src.Activity = &activity.Log{}
	}
	return &Overview{src: src, now: time.Now, runs: make(chan struct{}, maxRuns), settle: settle, gap: gap, projects: map[string]*projectReads{}, asked: map[string]*asking{}}
}

// View is the Overview; force reads every Project again, whatever its age. It
// returns early only when ctx ends; the reads it started go on for the next
// client.
func (o *Overview) View(ctx context.Context, force bool) (View, error) {
	k, err := o.read(ctx, force)
	if err != nil {
		return View{}, err
	}
	// Where a Task is worked on, and whose a session is, change with each
	// session, so they are joined now and not kept.
	sessions := o.src.Sessions()
	places := place(sessions, k.projects)
	v := View{
		Projects: make([]Project, 0, len(k.projects)),
		Personal: Personal{Deferred: list(k.personal.deferred), Reading: k.personal.Reading.lists()},
		Folders:  list(places[worktreeID{-1, -1}]),
		Agents:   agentsOf(k.agents, sessions, k.projects),
	}
	for i, w := range k.work {
		v.Projects = append(v.Projects, newProject(i, k.projects[i], w, places))
	}
	return v, nil
}

// known is all that kalfa gives, with the Projects it was read for.
type known struct {
	projects []project.Detail
	work     []work // by the Projects' places
	personal work
	agents   registry
}

// read gives what kalfa says, reading again what is too old, or everything
// with force. It returns early only when ctx ends.
func (o *Overview) read(ctx context.Context, force bool) (known, error) {
	overview, err := o.src.Projects()
	if err != nil {
		return known{}, err
	}
	tasks, rest, personal, agents := o.start(overview.Projects, force)
	dones := []chan struct{}{personal.done, agents.done}
	for i := range rest {
		dones = append(dones, tasks[i].done, rest[i].done)
	}
	for _, done := range dones {
		select {
		case <-done:
		case <-ctx.Done():
			return known{}, ctx.Err()
		}
	}
	k := known{projects: overview.Projects, personal: personal.value, agents: agents.value}
	for i := range rest {
		k.work = append(k.work, rest[i].value.with(tasks[i].value))
	}
	return k, nil
}

// start returns the two reads of each Project, one for the personal layer and
// one for the Agents: the one it has when that is fresh or still runs, else a
// new one. It forgets the Projects that left the list.
func (o *Overview) start(projects []project.Detail, force bool) (tasks []*read[taskList], rest []*read[work], personal *read[work], agents *read[registry]) {
	o.mu.Lock()
	defer o.mu.Unlock()
	kept := make(map[string]*projectReads, len(projects))
	for _, p := range projects {
		r := o.readsOf(p.Dir)
		if stale(r.tasks, force, o.now()) {
			o.beginTasks(p, r)
		}
		if stale(r.rest, force, o.now()) {
			r.rest = begin(func() work { return o.readRest(p) })
		}
		kept[p.Dir] = r
		tasks, rest = append(tasks, r.tasks), append(rest, r.rest)
	}
	o.projects = kept
	if stale(o.personal, force, o.now()) {
		o.personal = begin(o.readPersonal)
	}
	if stale(o.agents, force, o.now()) {
		o.beginAgents()
	}
	return tasks, rest, o.personal, o.agents
}

// readsOf are the reads of the Project with that main checkout. The lock is
// held.
func (o *Overview) readsOf(dir string) *projectReads {
	if o.projects[dir] == nil {
		o.projects[dir] = &projectReads{}
	}
	return o.projects[dir]
}

func stale[T dated](r *read[T], force bool, now time.Time) bool {
	if r == nil {
		return true
	}
	if r.running() {
		return false
	}
	return force || now.Sub(r.value.readAt()) > MaxAge
}

func begin[T dated](fn func() T) *read[T] {
	r := &read[T]{done: make(chan struct{})}
	go func() {
		defer close(r.done)
		r.value = fn()
	}()
	return r
}

// readRest reads what kalfa has of a Project beside its Tasks.
func (o *Overview) readRest(p project.Detail) work {
	if p.Error != "" { // the read of the Tasks says it
		return work{Reading: Reading{ReadAt: o.now()}}
	}
	var w work
	var planProblems, itemProblems []string
	var errs [2]error
	o.side(
		func() { w.plans, planProblems, errs[0] = o.src.Kalfa.Plans(context.Background(), p.Dir) },
		func() {
			w.deferred, itemProblems, errs[1] = o.src.Kalfa.Deferred(context.Background(), p.Dir, kalfa.LayerProject)
		},
	)
	w.Reading = Reading{ReadAt: o.now(), Problems: slices.Concat(planProblems, itemProblems), Errors: texts(errs[:]...)}
	return w
}

// with is a Project's work, of the read of its Plans and deferred items and that
// of its Tasks. It is as old as the older one.
func (w work) with(t taskList) work {
	w.tasks, w.all = t.shown, t.all
	w.plans, w.finished = splitPlans(w.plans, w.tasks)
	w.Errors = slices.Concat(t.Errors, w.Errors)
	if t.ReadAt.Before(w.ReadAt) {
		w.ReadAt = t.ReadAt
	}
	return w
}

// beginAgents begins a read of the registry. The lock is held.
func (o *Overview) beginAgents() {
	var this *read[registry]
	this = begin(func() registry {
		r := o.readAgents()
		o.mu.Lock()
		if o.agents == this { // else a change came since, which this read may not have
			if len(r.agents) > 0 || len(r.Errors) == 0 {
				o.owners = append([]kalfa.Agent{}, r.agents...) // else they stay as they were read last
			}
			if len(r.threads) > 0 || len(r.Errors) == 0 {
				o.threads = r.threads
			}
		}
		o.mu.Unlock()
		if o.src.OnAgents != nil {
			o.src.OnAgents()
		}
		return r
	})
	o.agents = this
}

func (o *Overview) readPersonal() work {
	var w work
	var problems []string
	var err error
	o.side(func() {
		w.deferred, problems, err = o.src.Kalfa.Deferred(context.Background(), o.src.Home, kalfa.LayerPersonal)
	})
	w.Reading = Reading{ReadAt: o.now(), Problems: problems, Errors: texts(err)}
	return w
}

// side runs each fn in a kalfa slot, side by side, and waits for all.
func (o *Overview) side(fns ...func()) {
	var wg sync.WaitGroup
	for _, fn := range fns {
		wg.Go(func() {
			o.runs <- struct{}{}
			defer func() { <-o.runs }()
			fn()
		})
	}
	wg.Wait()
}

// split gives the Tasks the Overview has room for, in its order: the open ones,
// then the ones closed in the last ClosedDays days; the last written first. The
// old ones are the others, in the same order.
func (o *Overview) split(tasks []kalfa.Task) (shown, old []kalfa.Task) {
	since := o.now().AddDate(0, 0, -ClosedDays).Format(time.DateOnly)
	for _, t := range inOrder(tasks) {
		if t.Status != kalfa.StatusOpen && t.Closed < since {
			old = append(old, t)
		} else {
			shown = append(shown, t)
		}
	}
	return shown, old
}

func inOrder(tasks []kalfa.Task) []kalfa.Task {
	tasks = slices.Clone(tasks)
	slices.SortStableFunc(tasks, func(x, y kalfa.Task) int {
		if xo, yo := x.Status == kalfa.StatusOpen, y.Status == kalfa.StatusOpen; xo != yo {
			if xo {
				return -1
			}
			return 1
		}
		return cmp.Or(y.Updated.Compare(x.Updated), strings.Compare(x.ID, y.ID))
	})
	return tasks
}

// splitPlans gives the open Plans, and the finished ones that a closed Task of
// tasks worked on.
func splitPlans(plans []kalfa.Plan, tasks []kalfa.Task) (open []kalfa.Plan, finished []FinishedPlan) {
	for _, p := range plans {
		worked := func(t kalfa.Task) bool { return t.Status == kalfa.StatusClosed && t.Plan == p.Path }
		switch {
		case p.Open():
			open = append(open, p)
		case p.Status == kalfa.PlanDone && slices.ContainsFunc(tasks, worked):
			finished = append(finished, FinishedPlan{Path: p.Path, Title: p.Title})
		}
	}
	return open, finished
}

func newProject(index int, p project.Detail, w work, places map[worktreeID][]Session) Project {
	out := Project{Name: p.Name, Dir: p.Dir, Tasks: []Task{}, Plans: list(w.plans), Finished: list(w.finished), Deferred: list(w.deferred), Sessions: []Session{}, Reading: w.Reading.lists()}
	for i := range p.Worktrees {
		out.Sessions = append(out.Sessions, places[worktreeID{index, i}]...)
	}
	for _, t := range w.tasks {
		task := Task{Task: t}
		if i := worktreeOf(t, p.Worktrees); i >= 0 {
			task.Worktree = p.Worktrees[i].Dir
			for _, s := range places[worktreeID{index, i}] {
				task.Sessions = append(task.Sessions, s.ID)
			}
		} else if t.Branch == "" && t.Status == kalfa.StatusOpen && slices.ContainsFunc(out.Sessions, func(s Session) bool { return is(t.Session, s.ID) }) {
			task.Sessions = []string{t.Session.ID}
		}
		out.Tasks = append(out.Tasks, task)
	}
	return out
}

// worktreeOf is the checkout an open Task's branch is in, or -1.
func worktreeOf(t kalfa.Task, worktrees []project.Worktree) int {
	if t.Status != kalfa.StatusOpen {
		return -1
	}
	return worktreeWith(t.Branch, worktrees)
}

func worktreeWith(branch string, worktrees []project.Worktree) int {
	return slices.IndexFunc(worktrees, func(w project.Worktree) bool { return branch != "" && w.Branch == branch && !w.Prunable })
}

// worktreeID names the worktree of a Project by their places in the lists;
// {-1, -1} is a place in no Project.
type worktreeID struct{ project, worktree int }

// place sorts the sessions by the worktree their folder is in.
func place(sessions []session.Info, projects []project.Detail) map[worktreeID][]Session {
	places := map[worktreeID][]Session{}
	for _, s := range sessions {
		i, j := project.Locate(s.Dir, projects)
		at := worktreeID{i, j}
		places[at] = append(places[at], Session{ID: s.ID, Kind: s.Kind, Dir: s.Dir, Status: s.Status, Shown: s.Shown})
	}
	return places
}

// list is s, or an empty list for nil: in JSON a list is never null.
func list[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

func (r Reading) lists() Reading {
	r.Problems, r.Errors = list(r.Problems), list(r.Errors)
	return r
}

func texts(errs ...error) []string {
	var out []string
	for _, err := range errs {
		if err != nil {
			out = append(out, err.Error())
		}
	}
	return out
}

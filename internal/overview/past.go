package overview

import (
	"cmp"
	"context"
	"fmt"
	"log"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/oneline"
	"github.com/stevetosak/booster/internal/past"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// The past sessions, joined with what kalfa says of their work: for the Agents
// tree the last ones of each Agent, for the view of all of them a filtered list,
// and one alone with how its Task was closed.

const (
	// recentFor and recentPerAgent say which past sessions the tree shows. The
	// number keeps a busy Agent's group short: it can end dozens of workers in a
	// day. The time keeps the group of an Agent at rest free of old work.
	recentFor      = 3 * 24 * time.Hour
	recentPerAgent = 5

	// maxPastGoal is how many characters of a goal a list has; a goal is often a
	// whole prompt.
	maxPastGoal = 300
	// maxResult is the same for what came of the work.
	maxResult = 300

	// worktreesEnd ends the folder in which kalfa makes the worktrees of a
	// repository, beside its main checkout: "<main checkout>.worktrees/<name>".
	worktreesEnd = ".worktrees"
)

// PastSession is a session that ended, as the Operator reads of it. Its
// transcript is read by its id alone, so the agent's own id stays in the core.
type PastSession struct {
	ID   string       `json:"id"`
	Kind session.Kind `json:"kind"`
	Dir  string       `json:"dir"`
	// Label names it: the Operator's name, else its Task's, its thread's, the
	// title of its program, or its folder's.
	Label string `json:"label"`
	// Agent is the one it worked for; none for a session that no Agent owns.
	Agent     string    `json:"agent,omitempty"`
	Role      string    `json:"role,omitempty"`
	StartedBy string    `json:"startedBy,omitempty"`
	Started   time.Time `json:"started"`
	Ended     time.Time `json:"ended"`
	Project   string    `json:"project,omitempty"`
	Branch    string    `json:"branch,omitempty"`
	// Task is its kalfa Task, while kalfa has it.
	Task *PastTask `json:"task,omitempty"`
	// Thread is the request thread that a request session worked on.
	Thread *PastThread `json:"thread,omitempty"`
	// Verdict and Result are what came of its work, where that is known.
	Verdict kalfa.Verdict `json:"verdict,omitempty"`
	Result  string        `json:"result,omitempty"`
}

// PastTask is the Task of a past session.
type PastTask struct {
	ID     string `json:"id"`
	Goal   string `json:"goal"`
	Status string `json:"status"`

	thread string // the request thread whose work it does
}

// PastThread is the request thread of a past session.
type PastThread struct {
	ID      string `json:"id"`
	Summary string `json:"summary"`
	From    string `json:"from"`
	To      string `json:"to"`
	Status  string `json:"status"`
}

// PastQuery says which past sessions a list has.
type PastQuery struct {
	// Text is words that each session has all of, in any order and case, in its
	// names, its Task, its thread or what came of it; none for every session.
	Text string
	// Agent is the one they worked for, NoAgent for those that no Agent owns, and
	// "" for every one.
	Agent string
	Limit int // the most sessions
}

// NoAgent stands for no Agent in a PastQuery. An Agent's name has no dash first.
const NoAgent = "-"

// PastList is a list of past sessions, the last ended first. Shells are in
// none: they are no agents.
type PastList struct {
	Sessions []PastSession `json:"sessions"`
	// Found is how many the query has, with those over its limit.
	Found int `json:"found"`
	// Agents count what the text finds of each Agent, also with another one
	// chosen: in the registry's order, then those that left it, and last "" for
	// those that no Agent owns.
	Agents []PastCount `json:"agents"`
}

// PastCount is how many past sessions an Agent has.
type PastCount struct {
	Agent string `json:"agent"`
	Count int    `json:"count"`
}

// PastDetail is one past session with all that is known of its work.
type PastDetail struct {
	PastSession
	DoneWhen string `json:"doneWhen,omitempty"`
	// Done and Proof are the parts of the Task's close as its agent wrote them.
	Done  string `json:"done,omitempty"`
	Proof string `json:"proof,omitempty"`
	// Fault is why kalfa did not give them.
	Fault string `json:"fault,omitempty"`
	// Starter is the session that started it, live or past; none where no one
	// knows it.
	Starter *Actor `json:"starter,omitempty"`
	// DirGone says that its folder is not there any more.
	DirGone bool `json:"dirGone"`
	// Conversation says that booster knows which transcript is its own.
	Conversation bool `json:"conversation"`
}

// Recent are the last past sessions of an Agent in the tree.
type Recent struct {
	Sessions []RecentSession `json:"sessions"` // the last ended first
	// All is how many the Agent has, also the older ones and those the tree does
	// not show.
	All int `json:"all"`
}

// RecentSession is a past session with its place in its Agent's group.
type RecentSession struct {
	PastSession
	// Under is what started it and still stands there: the id of a live session,
	// or of a request thread. None where it ended too.
	Under string `json:"under,omitempty"`
}

// Ended keeps a session that ended at that time. git says where it worked, and
// kalfa may have to say what came of it, so both come a moment later: it does
// not block.
func (o *Overview) Ended(s session.Info, at time.Time) {
	o.src.Past.Add(past.Of(s, at))
	go func() {
		o.src.Past.Placed(s.ID, o.placeOf(s))
		if s.Finished == nil {
			o.SettlePast(context.Background())
		}
	}()
}

// placeOf says where a session works, as far as booster knows it with no run of
// kalfa.
func (o *Overview) placeOf(s session.Info) past.Place {
	var at past.Place
	overview, err := o.src.Projects()
	if err != nil {
		return at
	}
	i, j := project.Locate(s.Dir, overview.Projects)
	if i < 0 {
		return at
	}
	at.Project, at.Branch = overview.Projects[i].Name, overview.Projects[i].Worktrees[j].Branch
	if _, task := o.Tasks(nil, overview.Projects).taskOf(s); task != nil {
		at.Task = task.ID
	}
	return at
}

// Past is the list of the past sessions that a query asks for.
func (o *Overview) Past(ctx context.Context, q PastQuery) (PastList, error) {
	k, err := o.read(ctx, false)
	if err != nil {
		return PastList{}, err
	}
	out := PastList{Sessions: []PastSession{}, Agents: []PastCount{}}
	words := strings.Fields(strings.ToLower(q.Text))
	counts := map[string]int{}
	for _, s := range o.pastOf(k) {
		if !s.says(words) {
			continue
		}
		counts[s.Agent]++
		if q.Agent != "" && s.Agent != strings.TrimPrefix(q.Agent, NoAgent) {
			continue
		}
		if out.Found++; len(out.Sessions) < q.Limit {
			s.clip()
			out.Sessions = append(out.Sessions, s)
		}
	}
	for _, a := range k.agents.agents {
		if n := counts[a.Name]; n > 0 {
			out.Agents = append(out.Agents, PastCount{a.Name, n})
			delete(counts, a.Name)
		}
	}
	unowned := counts[""]
	delete(counts, "")
	var left []PastCount
	for name, n := range counts {
		left = append(left, PastCount{name, n})
	}
	slices.SortFunc(left, func(x, y PastCount) int { return cmp.Compare(x.Agent, y.Agent) })
	out.Agents = append(out.Agents, left...)
	if unowned > 0 {
		out.Agents = append(out.Agents, PastCount{"", unowned})
	}
	return out, nil
}

// PastOne is one past session; session.ErrNoSession where there is none with
// that id.
func (o *Overview) PastOne(ctx context.Context, id string) (PastDetail, error) {
	one, ok := o.src.Past.Find(id)
	if !ok || one.Kind == session.KindShell {
		return PastDetail{}, fmt.Errorf("%w: %q", session.ErrNoSession, id)
	}
	k, err := o.read(ctx, false)
	if err != nil {
		return PastDetail{}, err
	}
	s, i, task := k.past(one)
	out := PastDetail{PastSession: s, Starter: o.actor(k, one.StartedBy), Conversation: one.Agent != ""}
	if _, err := os.Stat(one.Dir); err != nil {
		out.DirGone = true
	}
	if task == nil {
		return out, nil
	}
	out.DoneWhen = task.DoneWhen
	if task.Status != kalfa.StatusClosed || !ownsTask(one.KalfaRole) {
		return out, nil
	}
	var parts []kalfa.Part
	o.side(func() { parts, err = o.src.Kalfa.Closing(ctx, k.projects[i].Dir, task.ID) })
	if err != nil {
		out.Fault = err.Error()
		return out, nil
	}
	closing := Closing{Parts: parts}
	out.Done = closing.Text(kalfa.PartDone)
	out.Verdict, out.Proof = kalfa.Answer(closing.Text(kalfa.PartDoneWhen))
	return out, nil
}

// SettlePast finds what came of the work of the past sessions whose Task was
// closed since: one run of kalfa after the other, each Task once.
func (o *Overview) SettlePast(ctx context.Context) {
	o.settling.Lock() // a second call waits, and then finds less to do
	defer o.settling.Unlock()
	open := slices.DeleteFunc(o.src.Past.All(), func(one past.Session) bool { return one.Verdict != "" || !ownsTask(one.KalfaRole) })
	if len(open) == 0 {
		return
	}
	k, err := o.read(ctx, false)
	if err != nil {
		return
	}
	for _, one := range open {
		i, task := k.pastTask(one)
		if task == nil || task.Status != kalfa.StatusClosed {
			continue
		}
		var parts []kalfa.Part
		o.side(func() { parts, err = o.src.Kalfa.Closing(ctx, k.projects[i].Dir, task.ID) })
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			log.Printf("past: how a Task of %s was closed: %v", k.projects[i].Name, err)
			continue // the next call tries it again
		}
		verdict, proof := kalfa.Answer(Closing{Parts: parts}.Text(kalfa.PartDoneWhen))
		o.src.Past.Settle(one.ID, verdict, oneline.Of(proof, maxResult))
	}
}

// pastOf are the past sessions of agents, the last ended first. A main session
// that ended by itself and runs again is none.
func (o *Overview) pastOf(k known) []PastSession {
	live := map[string]bool{}
	for _, s := range o.src.Sessions() {
		live[s.ID] = true
	}
	all := o.src.Past.All()
	out := make([]PastSession, 0, len(all))
	for _, one := range slices.Backward(all) {
		if one.Kind != session.KindShell && !live[one.ID] {
			s, _, _ := k.past(one)
			out = append(out, s)
		}
	}
	return out
}

// past joins a session that ended with its Agent, its Task, with the place of
// that one's Project, and its thread.
func (k known) past(one past.Session) (PastSession, int, *kalfa.Task) {
	s := PastSession{
		ID: one.ID, Kind: one.Kind, Dir: one.Dir, Role: one.KalfaRole, StartedBy: one.StartedBy, Started: one.Started, Ended: one.Ended,
		Project: one.Project, Branch: one.Branch, Verdict: one.Verdict, Result: one.Result, Agent: one.KalfaAgent,
	}
	i := k.pastProject(one)
	if i >= 0 {
		s.Project = k.projects[i].Name // it may have another name by now
		if a, ok := ownerOf(k.projects[i], k.agents.agents); ok && s.Agent == "" {
			s.Agent = a.Name
		}
	}
	at, task := k.pastTask(one)
	if task != nil {
		s.Task = &PastTask{ID: task.ID, Goal: task.Goal, Status: task.Status, thread: task.Thread}
		s.Branch = cmp.Or(s.Branch, task.Branch)
	}
	if r := k.threadOf(one); r != nil {
		s.Thread = &PastThread{ID: r.ID, Summary: r.Summary, From: r.From.Agent, To: r.To, Status: r.Status}
	}
	switch {
	case one.Name != "":
		s.Label = one.Name
	case task != nil && one.KalfaRole != "":
		s.Label = task.Name()
	case s.Thread != nil:
		s.Label = s.Thread.Summary
	case one.Title != "":
		s.Label = one.Title
	default:
		s.Label = one.Dir[strings.LastIndexByte(one.Dir, '/')+1:]
	}
	return s, at, task
}

// pastProject is the place of the Project that a past session worked in; -1 for
// none. The worktree of a session that says nothing of it may be gone.
func (k known) pastProject(one past.Session) int {
	if i := projectNamed(one.Project, k.projects); one.Project != "" && i >= 0 {
		return i
	}
	if i, _ := project.Locate(one.Dir, k.projects); i >= 0 {
		return i
	}
	i, _ := k.madeWorktree(one.Dir)
	return i
}

// madeWorktree finds the Project of a worktree that kalfa made beside its main
// checkout, by the folder's path alone, and the worktree's name.
func (k known) madeWorktree(dir string) (int, string) {
	for i, p := range k.projects {
		if rest, ok := strings.CutPrefix(dir, p.Dir+worktreesEnd+"/"); ok {
			name, _, _ := strings.Cut(rest, "/")
			return i, name
		}
	}
	return -1, ""
}

// pastTask is the Task of a past session, with the place of its Project: the one
// whose id was kept, else the one that names the session, else a worker's by its
// branch.
func (k known) pastTask(one past.Session) (int, *kalfa.Task) {
	if one.Task != "" {
		return k.lastTask(one, func(t kalfa.Task) bool { return t.ID == one.Task })
	}
	if i, t := k.lastTask(one, func(t kalfa.Task) bool { return is(t.Session, one.ID) }); t != nil {
		return i, t
	}
	if isOwn := k.onBranchOf(one); isOwn != nil {
		return k.lastTask(one, isOwn)
	}
	return -1, nil
}

// onBranchOf tells the Tasks of the branch that a worker had, by its name or by
// the folder that kalfa named after it; nil where the branch says nothing of the
// session's work, as that of the main checkout does not.
func (k known) onBranchOf(one past.Session) func(kalfa.Task) bool {
	if one.KalfaRole != kalfa.RoleWorker {
		return nil
	}
	if i, j := project.Locate(one.Dir, k.projects); i >= 0 && !worksOnBranch(one.KalfaRole, j) {
		return nil
	}
	if one.Branch != "" {
		return func(t kalfa.Task) bool { return t.Branch == one.Branch }
	}
	if _, name := k.madeWorktree(one.Dir); name != "" {
		return func(t kalfa.Task) bool { return t.Branch != "" && strings.ReplaceAll(t.Branch, "/", "-") == name }
	}
	return nil
}

// lastTask is the last Task of a kind that began before a past session ended,
// since the name of a branch or of a Task can come again.
func (k known) lastTask(one past.Session, isOwn func(kalfa.Task) bool) (int, *kalfa.Task) {
	at := k.pastProject(one)
	for i, w := range k.work {
		if at >= 0 && i != at {
			continue
		}
		if a, ok := ownerOf(k.projects[i], k.agents.agents); at < 0 && (!ok || a.Name != one.KalfaAgent) {
			continue // the Task of another Agent may have the same id
		}
		var found *kalfa.Task
		for _, t := range w.all {
			if isOwn(t) && !t.StartedMoment().After(one.Ended) && (found == nil || t.StartedMoment().After(found.StartedMoment())) {
				found = &t
			}
		}
		if found != nil {
			return i, found
		}
	}
	return -1, nil
}

// threadOf is the thread that kalfa started a request session for.
func (k known) threadOf(one past.Session) *kalfa.Request {
	if one.KalfaRole != kalfa.RoleRequest {
		return nil
	}
	for _, r := range slices.Concat(k.agents.threads, k.agents.finished) {
		if is(r.Taker, one.ID) || r.Sessions != nil && (is(r.Sessions.Receiver, one.ID) || is(r.Sessions.Asker, one.ID)) {
			return &r
		}
	}
	return nil
}

// actor names a session that lives or ended.
func (o *Overview) actor(k known, id string) *Actor {
	if id == "" {
		return nil
	}
	for _, s := range o.src.Sessions() {
		if s.ID == id {
			return &Actor{ID: id, Kind: s.Kind, Agent: s.KalfaAgent, Role: s.KalfaRole, Name: s.Label()}
		}
	}
	if one, ok := o.src.Past.Find(id); ok {
		s, _, _ := k.past(one)
		return &Actor{ID: id, Kind: s.Kind, Agent: s.Agent, Role: s.Role, Name: s.Label}
	}
	return nil
}

// says reports whether the session has all the words, which are in lower case.
func (s PastSession) says(words []string) bool {
	if len(words) == 0 {
		return true
	}
	texts := []string{s.Label, s.Agent, s.Role, s.Project, s.Branch, s.Dir, s.Result}
	if s.Task != nil {
		texts = append(texts, s.Task.ID, s.Task.Goal)
	}
	if s.Thread != nil {
		texts = append(texts, s.Thread.Summary, s.Thread.From, s.Thread.To)
	}
	all := strings.ToLower(strings.Join(texts, "\n"))
	return !slices.ContainsFunc(words, func(w string) bool { return !strings.Contains(all, w) })
}

// clip shortens what a list has no room for.
func (s *PastSession) clip() {
	if s.Task != nil {
		s.Task.Goal = oneline.Of(s.Task.Goal, maxPastGoal)
	}
}

// ownsTask says that the Task of a session with that role is its own piece of
// work, so that how it was closed is what came of the session. For another one
// it is the Task of the checkout it ran in, which someone else may have closed.
func ownsTask(role string) bool { return role == kalfa.RoleWorker || role == kalfa.RoleOrchestrator }

// inTree says that the tree shows past sessions of a role: those that did a
// piece of work of their own. The sessions that the Operator talked to, main
// ones and those with no role, are in the list of all.
func inTree(role string) bool {
	return ownsTask(role) || role == kalfa.RoleRequest
}

// recent are the past sessions that the tree shows of each Agent, by its place.
func (o *Overview) recent(p *placer, finished []session.Info) map[int]*Recent {
	hasRow := func(id string) bool {
		return slices.ContainsFunc(finished, func(f session.Info) bool { return f.ID == id })
	}
	out := map[int]*Recent{}
	since := o.now().Add(-recentFor)
	for _, s := range o.pastOf(p.known) {
		i, ok := p.owners.named[s.Agent]
		if !ok {
			continue
		}
		r := out[i]
		if r == nil {
			r = &Recent{Sessions: []RecentSession{}}
			out[i] = r
		}
		r.All++
		if inTree(s.Role) && s.Ended.After(since) && len(r.Sessions) < recentPerAgent && !hasRow(s.ID) {
			s.clip()
			r.Sessions = append(r.Sessions, RecentSession{s, p.under(s, i)})
		}
	}
	return out
}

// under is what a past session of the Agent stands under: its starter, or the
// thread that it worked on, while that has a place in the Agent's group.
func (p *placer) under(s PastSession, agent int) string {
	if s.Thread != nil && p.hasThread(agent, s.Thread.ID) {
		return s.Thread.ID
	}
	if s.Task != nil && p.hasThread(agent, s.Task.thread) {
		return s.Task.thread
	}
	if from, ok := p.agent[s.StartedBy]; ok && from == agent {
		return cmp.Or(p.heads[s.StartedBy], s.StartedBy)
	}
	return ""
}

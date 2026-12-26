package overview

import (
	"context"
	"slices"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// Tree is the Agents tree: kalfa's Agents, each with its sessions by who
// started what, and last the sessions that no Agent owns, in a Project or in
// none. It names a session by its id; the feed has what each one does. A session
// that finished its work keeps its place after it ended, while its row stays (see
// package activity).
// Shells are not in it: they are the Operator's own and do no Agent's work.
type Tree struct {
	Agents  []Group `json:"agents"`  // in the registry's order
	Folders []Node  `json:"folders"` // the first started first, as in every list of nodes
	// Activity is what the sessions that no Agent owns did.
	Activity []Event `json:"activity"`
	Reading
}

// Group is one Agent with its sessions. Each session is in one place only.
type Group struct {
	Name    string   `json:"name"`
	Store   string   `json:"store,omitempty"`
	Systems []string `json:"systems"`
	// Main is the id of the Agent's main session; none when it has none live.
	Main string `json:"main,omitempty"`
	// Workers are the sessions that the main session started, and the workers
	// whose starter is not in this group.
	Workers []Node `json:"workers"`
	// Orchestrators are the Agent's orchestrators, whoever started them.
	Orchestrators []Orchestrator `json:"orchestrators"`
	// Threads are the live request threads the Agent received, as kalfa lists
	// them.
	Threads []Thread `json:"threads"`
	// Yours are the sessions the Operator started themselves.
	Yours        []Node       `json:"yours"`
	Repositories []Repository `json:"repositories"` // the Store first
	// Activity is what its sessions did, the newest first.
	Activity []Event `json:"activity"`
	// Past are its last past sessions, when they were asked for; nil when it has
	// none.
	Past *Recent `json:"past,omitempty"`
}

// Node is one session and the sessions it started.
type Node struct {
	ID   string `json:"id"`
	Role string `json:"role,omitempty"`
	// Task is the Task that names the session, else the one of the branch in its
	// checkout: an open one, and for a worker also the one it closed.
	Task *kalfa.Task `json:"task,omitempty"`
	// Thread is the thread of a request session that works for the asking
	// side, since a thread shows only under the Agent that received it.
	Thread  string `json:"thread,omitempty"`
	Started []Node `json:"started"`
}

// Orchestrator is an orchestrator session with the parts of its work: the
// workers it started, and the live request threads it sent, by their ids. Each
// thread stands under the Agent that received it.
type Orchestrator struct {
	Node
	Sent []string `json:"sent"`
}

// Thread is a request thread with the sessions that work on it.
type Thread struct {
	kalfa.Request
	// Session is the id of the live session on the thread: its request
	// session, or the one that took it.
	Session string `json:"session,omitempty"`
	Workers []Node `json:"workers"`
}

// Repository is one repository of an Agent.
type Repository struct {
	Key string `json:"key"`
	// Project and Dir are its Project and main checkout in booster; none for
	// a repository that booster does not have.
	Project string `json:"project,omitempty"`
	Dir     string `json:"dir,omitempty"`
}

// Tree is the Agents tree now; force reads kalfa again, as for View, and recent
// asks for the last past sessions of each Agent too.
func (o *Overview) Tree(ctx context.Context, force, recent bool) (Tree, error) {
	k, err := o.read(ctx, force)
	if err != nil {
		return Tree{}, err
	}
	return o.treeOf(k, recent), nil
}

// KnownTree is the Agents tree with the sessions as they are now and all else as
// kalfa said it last, however long ago. It waits for no kalfa, so a window that
// starts has a tree at once; there is none before the first answer.
func (o *Overview) KnownTree(recent bool) *Tree {
	o.mu.Lock()
	k := o.last
	o.mu.Unlock()
	if k == nil {
		return nil
	}
	t := o.treeOf(*k, recent)
	return &t
}

func (o *Overview) treeOf(k known, recent bool) Tree {
	live := o.src.Sessions()
	var finished []session.Info
	for _, r := range o.src.Activity.Finished(live) {
		finished = append(finished, r.Info)
	}
	p := placed(k, live, finished)
	t := p.tree(newHistorian(p, live, o.src.Activity).events(o.now()))
	if recent {
		past := o.recent(p, finished)
		for i := range t.Agents {
			t.Agents[i].Past = past[i]
		}
	}
	return t
}

// spot is a list of the tree: one of an Agent's, the Folders, or the sessions
// that another one started.
type spot struct {
	agent int // noAgent for the Folders and for a session's own list
	list  listName
	id    string // the thread's, or the starter's
}

type listName int

const (
	workers listName = iota
	orchestrators
	onThread
	yours
	folders
	startedBy
)

const noAgent = -1

// placed has all the live sessions and the finished ones in their places. A
// finished one has only its own: it is no Agent's main session, and on no
// thread.
func placed(k known, all, finished []session.Info) *placer {
	p := newPlacer(k, all)
	for _, s := range byStart(slices.Concat(p.sessions, finished)) {
		p.place(s)
	}
	return p
}

// tree is the tree of the placed sessions, with what each Agent's did.
func (p *placer) tree(did map[int][]Event) Tree {
	k := p.known
	t := Tree{Agents: make([]Group, 0, len(k.agents.agents)), Folders: p.nodes(spot{noAgent, folders, ""}), Activity: list(did[noAgent]), Reading: k.agents.Reading.lists()}
	// Each read has an age of its own, and the tree is as old as the oldest.
	for _, w := range k.work {
		if w.ReadAt.Before(t.ReadAt) {
			t.ReadAt = w.ReadAt
		}
	}
	for i, a := range k.agents.agents {
		g := Group{
			Name: a.Name, Store: a.Store, Systems: list(a.Systems), Main: p.main[i],
			Workers: p.nodes(spot{i, workers, ""}), Orchestrators: []Orchestrator{}, Threads: []Thread{}, Yours: p.nodes(spot{i, yours, ""}), Repositories: []Repository{}, Activity: list(did[i]),
		}
		for _, n := range p.nodes(spot{i, orchestrators, ""}) {
			g.Orchestrators = append(g.Orchestrators, Orchestrator{Node: n, Sent: list(p.sent[n.ID])})
		}
		for _, r := range p.received[i] {
			g.Threads = append(g.Threads, Thread{Request: r, Session: p.onThread[r.ID], Workers: p.nodes(spot{i, onThread, r.ID})})
		}
		for _, key := range a.Repositories {
			r := Repository{Key: key}
			if at, ok := project.WithKey(key, k.projects); ok {
				r.Project, r.Dir = at.Name, at.Worktrees[0].Dir
			}
			g.Repositories = append(g.Repositories, r)
		}
		t.Agents = append(t.Agents, g)
	}
	return t
}

// placer puts each session in one list of the tree.
type placer struct {
	known
	owners   owners
	sessions []session.Info          // the live ones that are no shells, the first started first
	live     map[string]session.Info // the same by id
	main     map[int]string          // each Agent's main session
	received map[int][]kalfa.Request // each Agent's threads
	sent     map[string][]string     // the threads that each live session sent
	onThread map[string]string       // the session on each thread
	heads    map[string]string       // the thread of each request session that is one
	agent    map[string]int          // the Agent of each session placed so far
	lists    map[spot][]Node         // with no Started yet
}

func newPlacer(k known, all []session.Info) *placer {
	p := &placer{
		known: k, owners: ownersOf(k.agents.agents), live: map[string]session.Info{}, main: map[int]string{},
		received: map[int][]kalfa.Request{}, sent: map[string][]string{}, onThread: map[string]string{}, heads: map[string]string{}, agent: map[string]int{}, lists: map[spot][]Node{},
	}
	for _, s := range byStart(all) {
		if s.Kind == session.KindShell {
			continue
		}
		p.sessions = append(p.sessions, s)
		p.live[s.ID] = s
		if i, ok := p.owners.agentOf(s, k.projects); ok && s.KalfaRole == kalfa.RoleMain && p.main[i] == "" {
			p.main[i] = s.ID
		}
	}
	for _, r := range k.agents.threads {
		i, ok := p.owners.named[r.To]
		if !ok {
			continue
		}
		p.received[i] = append(p.received[i], r)
		if from := r.From.Session; p.isLive(from) {
			p.sent[from.ID] = append(p.sent[from.ID], r.ID)
		}
		// As kalfa finds the session to nudge: the one that took the thread,
		// else the request session it started.
		refs := []*kalfa.HostSession{r.Taker}
		if r.Sessions != nil {
			refs = append(refs, r.Sessions.Receiver)
		}
		for _, ref := range refs {
			if p.isLive(ref) && p.onThread[r.ID] == "" {
				p.onThread[r.ID] = ref.ID
				if p.live[ref.ID].KalfaRole == kalfa.RoleRequest {
					p.heads[ref.ID] = r.ID
				}
			}
		}
	}
	return p
}

func (p *placer) isLive(ref *kalfa.HostSession) bool {
	if ref == nil || ref.Host != kalfa.HostBooster {
		return false
	}
	_, ok := p.live[ref.ID]
	return ok
}

// place puts s in its list. The sessions come in the order they started, so
// the one that started s has its place already.
func (p *placer) place(s session.Info) {
	i, ok := p.owners.agentOf(s, p.projects)
	if !ok {
		i = noAgent
	}
	n := Node{ID: s.ID, Role: s.KalfaRole}
	_, n.Task = p.taskOf(s)
	if s.Finished != nil {
		n.Task = p.finishedTask(s.Finished.Task, i)
	}
	if i == noAgent || p.main[i] != s.ID && p.heads[s.ID] == "" {
		at := p.spotOf(s, i, &n)
		p.lists[at] = append(p.lists[at], n)
	}
	p.agent[s.ID] = i
}

func (p *placer) spotOf(s session.Info, agent int, n *Node) spot {
	if s.KalfaRole == kalfa.RoleOrchestrator && agent != noAgent {
		return spot{agent, orchestrators, ""}
	}
	starter := starterOf(s, n.Task)
	// The Task says it also where the thread's session was replaced, or is
	// the main session, which starts workers for the Operator too.
	if s.KalfaRole == kalfa.RoleWorker && n.Task != nil && p.hasThread(agent, n.Task.Thread) {
		return spot{agent, onThread, n.Task.Thread}
	}
	if s.KalfaRole == kalfa.RoleRequest && agent != noAgent {
		for _, r := range p.agents.threads {
			switch {
			case r.Sessions == nil:
			case r.To == s.KalfaAgent && is(r.Sessions.Receiver, s.ID):
				return spot{agent, onThread, r.ID}
			case r.From.Agent == s.KalfaAgent && is(r.Sessions.Asker, s.ID):
				n.Thread = r.ID
			}
		}
	}
	_, live := p.live[starter]
	from, placed := p.agent[starter]
	switch {
	case placed && from == agent && agent != noAgent && p.main[agent] == starter:
		return spot{agent, workers, ""}
	case placed && from == agent && p.heads[starter] != "":
		return spot{agent, onThread, p.heads[starter]}
	case placed && from == agent:
		return spot{noAgent, startedBy, starter}
	case agent == noAgent:
		return spot{noAgent, folders, ""}
	case s.KalfaRole == kalfa.RoleMain, s.KalfaRole == "" && !live:
		// A second main session, or one that no live agent started: the
		// starter may be a shell of the Operator's.
		return spot{agent, yours, ""}
	}
	return spot{agent, workers, ""}
}

// starterOf is the session that started s; a worker's Task says it for one that
// an older core started.
func starterOf(s session.Info, t *kalfa.Task) string {
	if s.StartedBy == "" && s.KalfaRole == kalfa.RoleWorker && t != nil && t.Starter != nil && t.Starter.Host == kalfa.HostBooster {
		return t.Starter.ID
	}
	return s.StartedBy
}

func is(ref *kalfa.HostSession, id string) bool {
	return ref != nil && ref.Host == kalfa.HostBooster && ref.ID == id
}

func (p *placer) hasThread(agent int, id string) bool {
	for _, r := range p.received[agent] {
		if r.ID == id {
			return true
		}
	}
	return false
}

// taskOf is the Task of a session, with the place of its Project: the one that
// names the session, else the one of the branch in its checkout, where that says
// something of its work. The Tasks come open first, the last written first.
func (k known) taskOf(s session.Info) (int, *kalfa.Task) {
	return k.taskAmong(s, func(w work) []kalfa.Task { return w.tasks })
}

// oldTaskOf is taskOf among the Tasks that the Overview shows no more.
func (k known) oldTaskOf(s session.Info) (int, *kalfa.Task) {
	return k.taskAmong(s, func(w work) []kalfa.Task { return w.old })
}

func (k known) taskAmong(s session.Info, among func(work) []kalfa.Task) (int, *kalfa.Task) {
	i, j := project.Locate(s.Dir, k.projects)
	if i < 0 {
		return i, nil
	}
	tasks := among(k.work[i])
	at := slices.IndexFunc(tasks, func(t kalfa.Task) bool { return is(t.Session, s.ID) })
	if at < 0 {
		at = slices.IndexFunc(tasks, func(t kalfa.Task) bool { return movedFrom(t, s) })
	}
	if branch := k.projects[i].Worktrees[j].Branch; at < 0 && branch != "" && worksOnBranch(s.KalfaRole, j) {
		at = slices.IndexFunc(tasks, func(t kalfa.Task) bool {
			return t.Branch == branch && (t.Status == kalfa.StatusOpen || s.KalfaRole == kalfa.RoleWorker)
		})
	}
	if at < 0 {
		return i, nil
	}
	t := tasks[at]
	return i, &t
}

// movedFrom says that s had the Task before it went on on another machine. It still shows
// the Task, and does not work on it any more.
func movedFrom(t kalfa.Task, s session.Info) bool {
	return t.Moved != nil && is(&t.Moved.Session, s.ID)
}

// worksOnBranch says that a session with a role may work on the branch of its
// checkout, which is the one at a place in its Project's list, the main one
// first. An orchestrator does not, nor does a worker in the main checkout: one
// with a branch has a worktree of its own, and any number with none share the
// main checkout, so only the Task that names such a session is its own.
func worksOnBranch(role string, worktree int) bool {
	return role != kalfa.RoleOrchestrator && (role != kalfa.RoleWorker || worktree > 0)
}

// finishedTask is the Task that a session of the Agent finished, by its id: the
// session's worktree may be gone by now.
func (p *placer) finishedTask(id string, agent int) *kalfa.Task {
	for i, d := range p.projects {
		if len(d.Worktrees) == 0 {
			continue
		}
		if owner, ok := p.owners.repos[d.Worktrees[0].Key]; !ok || owner != agent {
			continue
		}
		for _, t := range p.work[i].tasks {
			if t.ID == id {
				return &t
			}
		}
	}
	return nil
}

// nodes are the sessions of a list, each with the ones it started.
func (p *placer) nodes(at spot) []Node {
	out := list(p.lists[at])
	for i := range out {
		out[i].Started = p.nodes(spot{noAgent, startedBy, out[i].ID})
	}
	return out
}

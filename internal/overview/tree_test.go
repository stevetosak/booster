package overview

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

func (w *world) tree(t *testing.T) Tree {
	t.Helper()
	v, err := w.Tree(ctx, false, false)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

// outline writes a list of nodes as "a(b c(d)) e", each session once.
func outline(nodes []Node) string {
	var out []string
	for _, n := range nodes {
		s := n.ID
		if len(n.Started) > 0 {
			s += "(" + outline(n.Started) + ")"
		}
		out = append(out, s)
	}
	return strings.Join(out, " ")
}

// outlines are the lists of a group that hold sessions.
func outlines(g Group) map[string]string {
	out := map[string]string{}
	add := func(name, s string) {
		if s != "" {
			out[name] = s
		}
	}
	add("main", g.Main)
	add("workers", outline(g.Workers))
	add("yours", outline(g.Yours))
	for _, o := range g.Orchestrators {
		add(o.ID, strings.TrimSpace(outline(o.Started)+" → "+strings.Join(o.Sent, " ")))
	}
	for _, t := range g.Threads {
		add(t.ID, strings.TrimSpace(t.Session+": "+outline(t.Workers)))
	}
	return out
}

func booster(id string) *kalfa.HostSession {
	return &kalfa.HostSession{Host: kalfa.HostBooster, ID: id}
}

func thread(id, from, to string, taker, asker, receiver *kalfa.HostSession) kalfa.Request {
	r := kalfa.Request{ID: id, To: to, Status: "open", Taker: taker}
	r.From.Agent = from
	if asker != nil || receiver != nil {
		r.Sessions = &struct {
			Asker    *kalfa.HostSession `json:"asker,omitempty"`
			Receiver *kalfa.HostSession `json:"receiver,omitempty"`
		}{asker, receiver}
	}
	return r
}

// by makes s the session that sent r.
func by(s *kalfa.HostSession, r kalfa.Request) kalfa.Request {
	r.From.Session = s
	return r
}

// treeWorld has the Agent kalfa with two repositories and the Agent infra.
func treeWorld(sessions ...session.Info) *world {
	w := newWorld(
		detail("kalfa", project.Worktree{Dir: "/src/kalfa", Branch: "main", Key: "o/kalfa"}, project.Worktree{Dir: "/src/kalfa-fix", Branch: "fix", Key: "o/kalfa"}),
		detail("booster", project.Worktree{Dir: "/src/booster", Branch: "main", Key: "o/booster"}, project.Worktree{Dir: "/src/booster-feat", Branch: "feat", Key: "o/booster"}),
		detail("infra", project.Worktree{Dir: "/src/infra", Branch: "main", Key: "o/infra"}),
	)
	w.kalfa.agents = []kalfa.Agent{
		{Name: "infra", Store: "o/infra", Repositories: []string{"o/infra"}, Systems: []string{"dns"}},
		{Name: "kalfa", Store: "o/kalfa", Repositories: []string{"o/kalfa", "o/booster", "o/elsewhere"}},
	}
	for i := range sessions {
		if sessions[i].Kind == "" {
			sessions[i].Kind = session.KindClaude
		}
		sessions[i].Started = noon.Add(time.Duration(i) * time.Minute)
	}
	slices.Reverse(sessions) // the tree sorts them itself
	w.sessions = sessions
	return w
}

// of is a session of the Agent kalfa in its store.
func of(id, role, startedBy string) session.Info {
	return session.Info{ID: id, Dir: "/src/kalfa", KalfaAgent: "kalfa", KalfaRole: role, StartedBy: startedBy}
}

func in(s session.Info, dir string) session.Info {
	s.Dir = dir
	return s
}

func TestTheTreeShowsWhoStartedWhat(t *testing.T) {
	const worker, request, main, orchestrator = kalfa.RoleWorker, kalfa.RoleRequest, kalfa.RoleMain, kalfa.RoleOrchestrator
	for _, c := range []struct {
		name     string
		sessions []session.Info
		threads  []kalfa.Request
		tasks    []kalfa.Task // of booster
		want     map[string]string
		folders  string
	}{
		{
			name:     "a worker stands under the main session that started it",
			sessions: []session.Info{of("m", main, ""), of("w", worker, "m"), of("w2", worker, "m")},
			want:     map[string]string{"main": "m", "workers": "w w2"},
		},
		{
			name:     "a worker of a worker stands under it",
			sessions: []session.Info{of("m", main, ""), of("w", worker, "m"), of("deep", worker, "w"), of("deeper", "", "deep")},
			want:     map[string]string{"main": "m", "workers": "w(deep(deeper))"},
		},
		{
			name:     "a worker whose starter is gone stays a worker",
			sessions: []session.Info{of("m", main, ""), of("w", worker, "gone"), of("w2", worker, "")},
			want:     map[string]string{"main": "m", "workers": "w w2"},
		},
		{
			name:     "the sessions with no role are the Operator's, and what those started stands under them",
			sessions: []session.Info{of("m", main, ""), {ID: "y", Dir: "/src/booster"}, {ID: "sub", Dir: "/src/booster", StartedBy: "y"}, {ID: "by-main", Dir: "/src/kalfa", StartedBy: "m"}},
			want:     map[string]string{"main": "m", "workers": "by-main", "yours": "y(sub)"},
		},
		{
			name:     "a session from a shell is the Operator's, and the shell is not shown",
			sessions: []session.Info{{ID: "sh", Kind: session.KindShell, Dir: "/src/kalfa"}, {ID: "y", Dir: "/src/kalfa", StartedBy: "sh"}},
			want:     map[string]string{"yours": "y"},
		},
		{
			name:     "only the first main session is the header",
			sessions: []session.Info{of("m", main, ""), of("m2", main, ""), of("w", worker, "m2")},
			want:     map[string]string{"main": "m", "yours": "m2(w)"},
		},
		{
			name:     "a request session is its thread's, and its workers stand there",
			sessions: []session.Info{of("m", main, ""), of("q", request, ""), of("w", worker, "q")},
			threads:  []kalfa.Request{thread("r-1", "infra", "kalfa", nil, nil, booster("q"))},
			want:     map[string]string{"main": "m", "r-1": "q: w"},
		},
		{
			name:     "a thread that the main session took has no head of its own",
			sessions: []session.Info{of("m", main, ""), of("w", worker, "m"), in(of("for-it", worker, "m"), "/src/booster-feat")},
			threads:  []kalfa.Request{thread("r-1", "infra", "kalfa", booster("m"), nil, nil)},
			tasks:    []kalfa.Task{{ID: "t", Branch: "feat", Status: kalfa.StatusOpen, Thread: "r-1"}},
			want:     map[string]string{"main": "m", "workers": "w", "r-1": "m: for-it"},
		},
		{
			name:     "a thread with no live session keeps its workers",
			sessions: []session.Info{in(of("w", worker, "gone"), "/src/booster-feat")},
			threads:  []kalfa.Request{thread("r-1", "infra", "kalfa", booster("gone"), nil, nil)},
			tasks:    []kalfa.Task{{ID: "t", Branch: "feat", Status: kalfa.StatusOpen, Thread: "r-1"}},
			want:     map[string]string{"r-1": ": w"},
		},
		{
			name:     "a request session that another took the thread from stands under the thread",
			sessions: []session.Info{of("q", request, ""), of("q2", request, "")},
			threads:  []kalfa.Request{thread("r-1", "infra", "kalfa", booster("q2"), nil, booster("q"))},
			want:     map[string]string{"r-1": "q2: q"},
		},
		{
			name:     "a request session of the asking side is a worker that names the thread",
			sessions: []session.Info{of("m", main, ""), of("q", request, "")},
			threads:  []kalfa.Request{thread("r-1", "kalfa", "infra", nil, booster("q"), nil)},
			want:     map[string]string{"main": "m", "workers": "q"},
		},
		{
			name:     "a request session whose thread is over stays",
			sessions: []session.Info{of("q", request, "")},
			want:     map[string]string{"workers": "q"},
		},
		{
			name:     "another host's session with the same id is another session",
			sessions: []session.Info{of("q", request, "")},
			threads:  []kalfa.Request{thread("r-1", "infra", "kalfa", &kalfa.HostSession{Host: "herdr", ID: "q"}, nil, nil)},
			want:     map[string]string{"workers": "q", "r-1": ":"},
		},
		{
			name:     "the Task names the starter that an older core did not keep",
			sessions: []session.Info{of("m", main, ""), {ID: "y", Dir: "/src/kalfa"}, in(of("w", worker, ""), "/src/booster-feat")},
			tasks:    []kalfa.Task{{ID: "t", Branch: "feat", Status: kalfa.StatusClosed, Closed: "2026-12-01", Starter: booster("y")}},
			want:     map[string]string{"main": "m", "yours": "y(w)"},
		},
		{
			name:     "a session that another Agent's started is a worker here",
			sessions: []session.Info{{ID: "i", Dir: "/src/infra", KalfaAgent: "infra", KalfaRole: main}, of("w", worker, "i")},
			want:     map[string]string{"workers": "w"},
		},
		{
			name:     "an orchestrator is a branch of its own, whoever started it, over its workers",
			sessions: []session.Info{of("m", main, ""), of("o", orchestrator, "m"), of("w", worker, "o"), of("deep", "", "w"), of("w2", worker, "m"), of("o2", orchestrator, ""), of("o3", orchestrator, "w2"), of("o4", orchestrator, "o")},
			want:     map[string]string{"main": "m", "workers": "w2", "o": "w(deep) →", "o2": "→", "o3": "→", "o4": "→"},
		},
		{
			name:     "a worker whose orchestrator ended stays a worker",
			sessions: []session.Info{of("m", main, ""), of("w", worker, "o")},
			want:     map[string]string{"main": "m", "workers": "w"},
		},
		{
			name:     "a thread that an orchestrator sent itself stands under both",
			sessions: []session.Info{of("o", orchestrator, ""), of("q", request, "")},
			threads:  []kalfa.Request{by(booster("o"), thread("r-1", "kalfa", "kalfa", nil, nil, booster("q")))},
			want:     map[string]string{"o": "→ r-1", "r-1": "q:"},
		},
		{
			name:     "an orchestrator of an Agent that is gone is no Agent's",
			sessions: []session.Info{{ID: "o", Dir: "/src/kalfa", KalfaAgent: "retired", KalfaRole: orchestrator}, {ID: "w", Dir: "/src/kalfa", KalfaAgent: "retired", KalfaRole: worker, StartedBy: "o"}},
			want:     map[string]string{},
			folders:  "o(w)",
		},
		{
			name:     "no Agent owns it",
			sessions: []session.Info{{ID: "tmp", Dir: "/tmp"}, {ID: "sub", Dir: "/tmp", StartedBy: "tmp"}, of("gone", main, ""), {ID: "retired", Dir: "/src/kalfa", KalfaAgent: "retired", KalfaRole: main}},
			want:     map[string]string{"main": "gone"},
			folders:  "tmp(sub) retired",
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			w := treeWorld(c.sessions...)
			w.kalfa.requests = c.threads
			w.kalfa.tasks = map[string][]kalfa.Task{"/src/booster": c.tasks}
			got := w.tree(t)
			if o := outlines(got.Agents[1]); !reflect.DeepEqual(o, c.want) {
				t.Errorf("\n got %v\nwant %v", o, c.want)
			}
			if o := outline(got.Folders); o != c.folders {
				t.Errorf("Folders %q, want %q", o, c.folders)
			}
		})
	}
}

func TestANodeNamesItsWork(t *testing.T) {
	w := treeWorld(
		in(of("w", kalfa.RoleWorker, ""), "/src/booster-feat/internal"),
		session.Info{ID: "y", Dir: "/src/booster-feat"},
		of("q", kalfa.RoleRequest, ""),
	)
	w.kalfa.requests = []kalfa.Request{thread("r-1", "kalfa", "infra", nil, booster("q"), nil)}
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/booster": {{ID: "t", Goal: "builds", Branch: "feat", Status: kalfa.StatusOpen}}}
	node := func(nodes []Node, id string) Node {
		t.Helper()
		i := slices.IndexFunc(nodes, func(n Node) bool { return n.ID == id })
		if i < 0 {
			t.Fatalf("no %s in %s", id, outline(nodes))
		}
		return nodes[i]
	}
	g := w.tree(t).Agents[1]
	if n := node(g.Workers, "w"); n.Role != kalfa.RoleWorker || n.Task == nil || n.Task.Goal != "builds" {
		t.Errorf("the worker: %+v", n)
	}
	if n := node(g.Yours, "y"); n.Role != "" || n.Task == nil {
		t.Errorf("the Operator's: %+v", n)
	}
	if n := node(g.Workers, "q"); n.Thread != "r-1" || n.Task != nil {
		t.Errorf("the request session: %+v", n)
	}

	// A worker that closed its Task still shows it; a session of the Operator
	// that comes later has nothing to do with it.
	w.kalfa.tasks["/src/booster"][0].Status, w.kalfa.tasks["/src/booster"][0].Closed = kalfa.StatusClosed, "2026-12-01"
	w.now = w.now.Add(time.Hour)
	g = w.tree(t).Agents[1]
	if n := node(g.Workers, "w"); n.Task == nil || n.Task.Status != kalfa.StatusClosed {
		t.Errorf("the worker that is done: %+v", n)
	}
	if n := node(g.Yours, "y"); n.Task != nil {
		t.Errorf("the Operator's after the close: %+v", n)
	}
}

// TestAnOrchestratorNamesTheThreadsItSent: a thread has a line under the
// orchestrator that sent it, and stays under the Agent that received it.
func TestAnOrchestratorNamesTheThreadsItSent(t *testing.T) {
	w := treeWorld(
		of("m", kalfa.RoleMain, ""), of("o", kalfa.RoleOrchestrator, "m"), of("o2", kalfa.RoleOrchestrator, "m"), of("w", kalfa.RoleWorker, "o"),
		session.Info{ID: "i", Dir: "/src/infra", KalfaAgent: "infra", KalfaRole: kalfa.RoleMain},
		session.Info{ID: "q", Dir: "/src/infra", KalfaAgent: "infra", KalfaRole: kalfa.RoleRequest},
	)
	done := by(booster("o"), thread("done", "kalfa", "infra", nil, nil, nil))
	done.Status = "done"
	w.kalfa.requests = []kalfa.Request{
		by(booster("o"), thread("first", "kalfa", "infra", nil, nil, booster("q"))),
		by(booster("o2"), thread("other", "kalfa", "infra", nil, nil, nil)),
		by(booster("o"), thread("second", "kalfa", "infra", booster("i"), nil, nil)),
		done,
		by(booster("o"), thread("lost", "kalfa", "retired", nil, nil, nil)), // no Agent has it
		by(&kalfa.HostSession{Host: "herdr", ID: "o"}, thread("elsewhere", "kalfa", "infra", nil, nil, nil)),
		by(booster("m"), thread("main's", "kalfa", "infra", nil, nil, nil)), // only an orchestrator gets lines
		by(booster("w"), thread("worker's", "kalfa", "infra", nil, nil, nil)),
		thread("no session", "kalfa", "infra", nil, nil, nil),
	}
	got := w.tree(t)
	if o, want := outlines(got.Agents[1]), map[string]string{"main": "m", "o": "w → first second", "o2": "→ other"}; !reflect.DeepEqual(o, want) {
		t.Errorf("the Agent that asks:\n got %v\nwant %v", o, want)
	}
	want := map[string]string{"main": "i", "first": "q:", "second": "i:", "other": ":", "elsewhere": ":", "main's": ":", "worker's": ":", "no session": ":"}
	if o := outlines(got.Agents[0]); !reflect.DeepEqual(o, want) {
		t.Errorf("the Agent that is asked:\n got %v\nwant %v", o, want)
	}
}

// TestAnOrchestratorsTaskNamesItsSession: the branch of its checkout, the main
// one, says nothing of its Task.
func TestAnOrchestratorsTaskNamesItsSession(t *testing.T) {
	onMain := kalfa.Task{ID: "on-main", Branch: "main", Status: kalfa.StatusOpen}
	named := func(id, status string, s *kalfa.HostSession) kalfa.Task {
		return kalfa.Task{ID: id, Status: status, Closed: "2026-12-01", Starter: booster("m"), Session: s}
	}
	for _, c := range []struct {
		name  string
		tasks []kalfa.Task
		want  string
	}{
		{"its Task, and not the one of the branch", []kalfa.Task{onMain, named("other", kalfa.StatusOpen, booster("o2")), named("own", kalfa.StatusOpen, booster("o"))}, "own"},
		{"also once it is closed", []kalfa.Task{onMain, named("own", kalfa.StatusClosed, booster("o"))}, "own"},
		{"none from an older kalfa", []kalfa.Task{onMain, named("own", kalfa.StatusOpen, nil)}, ""},
		{"none of another host's session", []kalfa.Task{named("own", kalfa.StatusOpen, &kalfa.HostSession{Host: "herdr", ID: "o"})}, ""},
	} {
		w := treeWorld(of("m", kalfa.RoleMain, ""), of("o", kalfa.RoleOrchestrator, "m"))
		w.kalfa.tasks = map[string][]kalfa.Task{"/src/kalfa": c.tasks}
		g, got := w.tree(t).Agents[1], ""
		if o := g.Orchestrators[0]; o.Task != nil {
			got = o.Task.ID
		}
		if got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

// TestSessionsThatShareACheckoutHaveEachTheirOwnTask: the branch of the main
// checkout says nothing of an orchestrator there, nor of a worker, which is one
// that has no branch; a worker in a worktree has the Task of its branch.
func TestSessionsThatShareACheckoutHaveEachTheirOwnTask(t *testing.T) {
	named := func(id, status string, s *kalfa.HostSession) kalfa.Task {
		return kalfa.Task{ID: id, Status: status, Closed: "2026-12-01", Session: s}
	}
	onMain := kalfa.Task{ID: "on-main", Branch: "main", Status: kalfa.StatusOpen}
	onFix := kalfa.Task{ID: "on-fix", Branch: "fix", Status: kalfa.StatusOpen}
	closedOnMain := kalfa.Task{ID: "old-on-main", Branch: "main", Status: kalfa.StatusClosed, Closed: "2026-12-01"}
	for _, c := range []struct {
		name  string
		tasks []kalfa.Task
		want  string
	}{
		{
			"each the one that names it",
			[]kalfa.Task{onMain, onFix, named("whole", kalfa.StatusOpen, booster("o")), named("look", kalfa.StatusOpen, booster("w1")), named("measure", kalfa.StatusOpen, booster("w2"))},
			"o:whole w1:look w2:measure w3:on-fix y:on-main",
		},
		{
			"also once it is closed",
			[]kalfa.Task{onMain, named("look", kalfa.StatusClosed, booster("w1")), named("measure", kalfa.StatusOpen, booster("w2"))},
			"o: w1:look w2:measure w3: y:on-main",
		},
		{
			"none before kalfa names it, and none of another host's session",
			[]kalfa.Task{onMain, closedOnMain, named("look", kalfa.StatusOpen, nil), named("measure", kalfa.StatusOpen, &kalfa.HostSession{Host: "herdr", ID: "w2"})},
			"o: w1: w2: w3: y:on-main",
		},
	} {
		w := treeWorld(
			of("m", kalfa.RoleMain, ""), of("o", kalfa.RoleOrchestrator, "m"), of("w1", kalfa.RoleWorker, "m"), of("w2", kalfa.RoleWorker, "m"),
			in(of("w3", kalfa.RoleWorker, "m"), "/src/kalfa-fix"), of("y", "", ""),
		)
		w.kalfa.tasks = map[string][]kalfa.Task{"/src/kalfa": c.tasks}
		g := w.tree(t).Agents[1]
		var got []string
		for _, n := range slices.Concat([]Node{g.Orchestrators[0].Node}, g.Workers, g.Yours) {
			task := ""
			if n.Task != nil {
				task = n.Task.ID
			}
			got = append(got, n.ID+":"+task)
		}
		if s := strings.Join(got, " "); s != c.want {
			t.Errorf("%s:\n got %s\nwant %s", c.name, s, c.want)
		}
	}
}

func TestAnAgentNamesItsRepositories(t *testing.T) {
	w := treeWorld()
	w.kalfa.problems = map[string][]string{"agents /home/op": {"agents.yaml: x"}}
	got := w.tree(t)
	want := []Repository{{Key: "o/kalfa", Project: "kalfa", Dir: "/src/kalfa"}, {Key: "o/booster", Project: "booster", Dir: "/src/booster"}, {Key: "o/elsewhere"}}
	if g := got.Agents[1]; g.Name != "kalfa" || g.Store != "o/kalfa" || !reflect.DeepEqual(g.Repositories, want) {
		t.Errorf("%+v", g)
	}
	if g := got.Agents[0]; !slices.Equal(g.Systems, []string{"dns"}) {
		t.Errorf("%+v", g)
	}
	if !slices.Equal(got.Problems, []string{"agents.yaml: x"}) || !got.ReadAt.Equal(noon) {
		t.Errorf("what kalfa said: %+v", got.Reading)
	}
}

// TestAnAgentWithOnlyItsStoreIsShownAsOneWithRepositories: kalfa's Agent list
// with the key `repositories` and without it, each as its own command line
// prints it, gives the same owners and the same tree.
func TestAnAgentWithOnlyItsStoreIsShownAsOneWithRepositories(t *testing.T) {
	read := func(list string) (Tree, Agents) {
		w := treeWorld(
			of("m", kalfa.RoleMain, ""), in(of("w", kalfa.RoleWorker, "m"), "/src/kalfa-fix"),
			session.Info{ID: "in-kalfa", Dir: "/src/kalfa-fix"}, session.Info{ID: "in-infra", Dir: "/src/infra"}, session.Info{ID: "in-booster", Dir: "/src/booster"},
		)
		w.kalfa.agents = printed(t, list)
		return w.tree(t), w.view(t, false).Agents
	}
	tree, agents := read(`{"schema":1,"agents":[
{"name":"infra","store":"o/infra","repositories":["o/infra"],"systems":["dns"]},
{"name":"kalfa","store":"o/kalfa","repositories":["o/kalfa"],"systems":[]},
{"name":"far","store":"o/elsewhere","repositories":["o/elsewhere"],"systems":[]},
{"name":"new","repositories":[],"systems":[]}]}`)
	storeTree, storeAgents := read(`{"schema":2,"agents":[
{"name":"infra","store":"o/infra","systems":["dns"]},
{"name":"kalfa","store":"o/kalfa","systems":[]},
{"name":"far","store":"o/elsewhere","systems":[]},
{"name":"new","systems":[]}]}`)
	if !reflect.DeepEqual(storeTree, tree) {
		t.Errorf("the tree without the key:\n got %+v\nwant %+v", storeTree, tree)
	}
	if !reflect.DeepEqual(storeAgents, agents) {
		t.Errorf("the owners without the key:\n got %+v\nwant %+v", storeAgents, agents)
	}

	repositories, owned := map[string][]Repository{}, map[string][]string{}
	for _, g := range storeTree.Agents {
		repositories[g.Name] = g.Repositories
	}
	for _, a := range storeAgents.Agents {
		for _, s := range a.Sessions {
			owned[a.Name] = append(owned[a.Name], s.ID)
		}
	}
	if want := (map[string][]Repository{
		"infra": {{Key: "o/infra", Project: "infra", Dir: "/src/infra"}},
		"kalfa": {{Key: "o/kalfa", Project: "kalfa", Dir: "/src/kalfa"}},
		"far":   {{Key: "o/elsewhere"}},
		"new":   {},
	}); !reflect.DeepEqual(repositories, want) {
		t.Errorf("the repositories:\n got %+v\nwant %+v", repositories, want)
	}
	if want := (map[string][]string{"infra": {"in-infra"}, "kalfa": {"m", "w", "in-kalfa"}}); !reflect.DeepEqual(owned, want) {
		t.Errorf("the owners: got %v, want %v", owned, want)
	}
	if got := outline(storeTree.Folders); got != "in-booster" {
		t.Errorf("the sessions no Agent owns: %q", got)
	}
}

// printed are the Agents that booster reads when kalfa prints list.
func printed(t *testing.T, list string) []kalfa.Agent {
	t.Helper()
	path := filepath.Join(t.TempDir(), "kalfa")
	if err := os.WriteFile(path, []byte("#!/bin/sh\ncat <<'DOC'\n"+list+"\nDOC\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	agents, _, err := (&kalfa.Client{Command: path}).Agents(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return agents
}

// TestTheTreeAndTheOverviewShareTheReads: a window with both runs kalfa once.
func TestTheTreeAndTheOverviewShareTheReads(t *testing.T) {
	w := treeWorld()
	w.view(t, false)
	runs := w.kalfa.runs.Load()
	w.tree(t)
	if n := w.kalfa.runs.Load(); n != runs {
		t.Errorf("the tree ran kalfa %d times after the Overview", n-runs)
	}
	if _, err := w.Tree(ctx, true, false); err != nil || w.kalfa.runs.Load() != 2*runs {
		t.Errorf("Read again: %d runs, %v, want %d", w.kalfa.runs.Load(), err, 2*runs)
	}
}

// TestTheKnownTreeWaitsForNoKalfa: a window that starts hours later has the
// Agents of the last read, with the sessions that live now.
func TestTheKnownTreeWaitsForNoKalfa(t *testing.T) {
	w := treeWorld(of("w", kalfa.RoleWorker, ""))
	if got := w.KnownTree(false); got != nil {
		t.Errorf("before the first read: %+v", got)
	}
	then := w.tree(t)
	runs := w.kalfa.runs.Load()
	w.now = noon.Add(9 * time.Hour)
	later := of("later", kalfa.RoleWorker, "")
	later.Kind, later.Started = session.KindClaude, w.now
	w.sessions = append(w.sessions, later)
	got := w.KnownTree(false)
	if got == nil || len(got.Agents) != len(then.Agents) || !got.ReadAt.Equal(then.ReadAt) {
		t.Fatalf("%+v, want the Agents of %+v", got, then)
	}
	workers := func(tree Tree) (out []string) {
		for _, g := range tree.Agents {
			if s := outline(g.Workers); s != "" {
				out = append(out, s)
			}
		}
		return out
	}
	if before, now := workers(then), workers(*got); !reflect.DeepEqual(before, []string{"w"}) || !reflect.DeepEqual(now, []string{"w later"}) {
		t.Errorf("the workers were %q and are %q", before, now)
	}
	if n := w.kalfa.runs.Load(); n != runs {
		t.Errorf("it ran kalfa %d times", n-runs)
	}
}

func TestTheTreeIsAsOldAsItsOldestRead(t *testing.T) {
	w := treeWorld()
	w.tree(t)
	late := noon.Add(MaxAge / 2)
	w.now = late
	w.projects = append(w.projects, detail("new"))
	if got := w.tree(t); !got.ReadAt.Equal(noon) {
		t.Errorf("read at %v with a Project read later, want %v", got.ReadAt, noon)
	}
	w.now = noon.Add(MaxAge + time.Second) // all but the new Project are read again
	if got := w.tree(t); !got.ReadAt.Equal(late) {
		t.Errorf("read at %v with a Project read earlier, want %v", got.ReadAt, late)
	}
}

func TestAnEmptyTreeHasNoNullInJSON(t *testing.T) {
	for _, w := range []*world{newWorld(), treeWorld(of("w", kalfa.RoleWorker, ""))} {
		b, err := json.Marshal(w.tree(t))
		if err != nil || strings.Contains(string(b), "null") {
			t.Errorf("%s, %v", b, err)
		}
	}
}

// TestEachSessionIsInTheTreeOnce over every mix of role, starter and place.
func TestEachSessionIsInTheTreeOnce(t *testing.T) {
	sessions := []session.Info{{ID: "sh", Kind: session.KindShell, Dir: "/src/kalfa"}}
	for _, agent := range []string{"", "kalfa", "infra", "retired"} {
		for _, role := range []string{"", kalfa.RoleMain, kalfa.RoleOrchestrator, kalfa.RoleRequest, kalfa.RoleWorker} {
			for i, dir := range []string{"/src/kalfa", "/src/booster-feat", "/tmp"} {
				by := sessions[i*(len(sessions)-1)/2].ID // the shell, one in the middle, the last one
				sessions = append(sessions, session.Info{ID: fmt.Sprintf("s%d", len(sessions)), Dir: dir, KalfaAgent: agent, KalfaRole: role, StartedBy: by})
			}
		}
	}
	w := treeWorld(sessions...)
	var count func(nodes []Node, seen map[string]int)
	count = func(nodes []Node, seen map[string]int) {
		for _, n := range nodes {
			seen[n.ID]++
			count(n.Started, seen)
		}
	}
	got, seen := w.tree(t), map[string]int{}
	count(got.Folders, seen)
	for _, g := range got.Agents {
		if g.Main != "" {
			seen[g.Main]++
		}
		count(g.Workers, seen)
		for _, o := range g.Orchestrators {
			count([]Node{o.Node}, seen)
		}
		count(g.Yours, seen)
	}
	for _, s := range sessions {
		want := 1
		if s.Kind == session.KindShell {
			want = 0
		}
		if seen[s.ID] != want {
			t.Errorf("%+v is in the tree %d times, want %d", s, seen[s.ID], want)
		}
	}
}

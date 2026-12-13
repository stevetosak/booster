package keeper

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// world is a fake registry, Project list and session host.
type world struct {
	mu       sync.Mutex
	agents   []kalfa.Agent
	fault    error // the registry cannot be read
	reads    int   // of the registry
	sessions []session.Info
	due      []session.Info
	starts   []session.Spec
	failDir  string // Start fails in this folder
}

var projects = project.Overview{Projects: []project.Detail{
	{Project: project.Project{Name: "infra"}, Worktrees: []project.Worktree{
		{Dir: "/p/infra", Key: "github.com/o/infra"},
		{Dir: "/p/infra.worktrees/x", Key: "github.com/o/infra"},
	}},
	{Project: project.Project{Name: "kalfa"}, Worktrees: []project.Worktree{{Dir: "/p/kalfa", Key: "github.com/o/kalfa"}}},
}}

func newWorld() *world {
	return &world{agents: []kalfa.Agent{
		{Name: "infra", Store: "github.com/o/infra"},
		{Name: "kalfa", Store: "github.com/o/kalfa"},
		{Name: "work"}, // no store yet
		{Name: "lost", Store: "github.com/o/lost"},
	}}
}

func (w *world) sources() Sources {
	return Sources{
		Agents: func(context.Context) ([]kalfa.Agent, error) {
			w.mu.Lock()
			defer w.mu.Unlock()
			w.reads++
			return w.agents, w.fault
		},
		Projects: func() (project.Overview, error) { return projects, nil },
		Sessions: func() []session.Info {
			w.mu.Lock()
			defer w.mu.Unlock()
			return slices.Clone(w.sessions)
		},
		Due: func() []session.Info {
			w.mu.Lock()
			defer w.mu.Unlock()
			return slices.Clone(w.due)
		},
		Drop: func(agent string) {
			w.mu.Lock()
			defer w.mu.Unlock()
			w.drop(agent)
		},
		Start: func(spec session.Spec) (session.Info, error) {
			w.mu.Lock()
			defer w.mu.Unlock()
			w.starts = append(w.starts, spec)
			if spec.Dir == w.failDir {
				return session.Info{}, errors.New("no such folder")
			}
			info := session.Info{ID: fmt.Sprintf("s%d", len(w.starts)), Kind: spec.Kind, Dir: spec.Dir, Size: spec.Size, KalfaAgent: spec.KalfaAgent, KalfaRole: spec.KalfaRole}
			w.sessions = append(w.sessions, info)
			w.drop(spec.KalfaAgent)
			return info, nil
		},
	}
}

func (w *world) drop(agent string) {
	w.due = slices.DeleteFunc(w.due, func(s session.Info) bool { return s.KalfaAgent == agent })
}

// end takes the session off the list, as the host does before OnEnd; one the
// Operator did not close is due then.
func (w *world) end(k *Keeper, id string, closed bool) {
	w.mu.Lock()
	i := slices.IndexFunc(w.sessions, func(s session.Info) bool { return s.ID == id })
	s := w.sessions[i]
	w.sessions = slices.Delete(w.sessions, i, i+1)
	if !closed {
		w.due = append(w.due, s)
	}
	w.mu.Unlock()
	k.Ended(s, closed)
}

// clocked is a keeper whose time moves only when the test says so.
func clocked(w *world) (*Keeper, *time.Time) {
	k := New(w.sources(), Options{})
	now := time.Date(2026, 12, 11, 12, 0, 0, 0, time.UTC)
	k.now = func() time.Time { return now }
	return k, &now
}

var (
	ctx  = context.Background()
	size = session.Size{Cols: 100, Rows: 30}
)

func open(t *testing.T, k *Keeper, agent string) session.Info {
	t.Helper()
	info, err := k.Open(ctx, agent, size)
	if err != nil {
		t.Fatalf("Open %s: %v", agent, err)
	}
	return info
}

func check(t *testing.T, what string, got []session.Info, want ...string) {
	t.Helper()
	var g []string
	for _, s := range got {
		g = append(g, s.KalfaAgent+"@"+s.Dir)
	}
	if !reflect.DeepEqual(g, want) {
		t.Fatalf("%s: started %q, want %q", what, g, want)
	}
}

func TestAnAgentThatNobodyOpenedHasNoMainSession(t *testing.T) {
	w := newWorld()
	k, now := clocked(w)
	for range 3 {
		check(t, "a round", k.Keep(ctx))
		*now = now.Add(5 * time.Minute)
	}
	if w.reads != 0 {
		t.Errorf("rounds with nothing to start read the registry %d times", w.reads)
	}
}

func TestAnOpenedAgentStartsOneInItsStoresMainCheckout(t *testing.T) {
	w := newWorld()
	k, _ := clocked(w)
	first := open(t, k, "infra")
	want := session.Spec{Kind: session.KindClaude, Dir: "/p/infra", Size: size, KalfaAgent: "infra", KalfaRole: kalfa.RoleMain}
	if !reflect.DeepEqual(w.starts, []session.Spec{want}) {
		t.Fatalf("started %+v, want %+v", w.starts, want)
	}
	if again := open(t, k, "infra"); again.ID != first.ID || len(w.starts) != 1 {
		t.Errorf("opened again: %s after %s, %d starts", again.ID, first.ID, len(w.starts))
	}
	check(t, "a round after it", k.Keep(ctx))
}

// TestOnlyAMainSessionCounts: a worker or an orchestrator of the Agent, or
// another Agent's main session, is not what the Operator opened.
func TestOnlyAMainSessionCounts(t *testing.T) {
	w := newWorld()
	w.sessions = []session.Info{
		{ID: "w", KalfaAgent: "infra", KalfaRole: kalfa.RoleWorker},
		{ID: "o", KalfaAgent: "infra", KalfaRole: kalfa.RoleOrchestrator},
		{ID: "m", KalfaAgent: "kalfa", KalfaRole: kalfa.RoleMain},
	}
	k, _ := clocked(w)
	if got := open(t, k, "kalfa"); got.ID != "m" || len(w.starts) != 0 {
		t.Errorf("opened %+v with %d starts, want the one that lives", got, len(w.starts))
	}
	if got := open(t, k, "infra"); got.ID != "s1" {
		t.Errorf("opened %+v, want a new one", got)
	}
}

// TestOpenedAtOnceStartsOne: two quick clicks, or two windows.
func TestOpenedAtOnceStartsOne(t *testing.T) {
	w := newWorld()
	src := w.sources()
	// Both have looked for a live one, and found none, before either goes on.
	var looked sync.WaitGroup
	looked.Add(2)
	agents := src.Agents
	src.Agents = func(ctx context.Context) ([]kalfa.Agent, error) {
		looked.Done()
		looked.Wait()
		return agents(ctx)
	}
	k := New(src, Options{})
	ids := make([]string, 2)
	var done sync.WaitGroup
	for i := range ids {
		done.Go(func() { ids[i] = open(t, k, "infra").ID })
	}
	done.Wait()
	if len(w.starts) != 1 || ids[0] != ids[1] {
		t.Fatalf("%d starts, sessions %q", len(w.starts), ids)
	}
}

func TestOpenSaysWhyNoneStarts(t *testing.T) {
	for _, c := range []struct {
		name, agent, want string
		change            func(*world)
	}{
		{"no such Agent", "gone", "kalfa's registry has no Agent gone", nil},
		{"no store", "work", "the main session of work cannot start: it has no store", nil},
		{"no checkout of the store", "lost", "Project list has no checkout of its store github.com/o/lost", nil},
		{"no registry", "infra", "kalfa is not installed", func(w *world) { w.fault = kalfa.ErrNotInstalled }},
		{"no start", "infra", "the main session of infra cannot start: no such folder", func(w *world) { w.failDir = "/p/infra" }},
	} {
		w := newWorld()
		if c.change != nil {
			c.change(w)
		}
		k, _ := clocked(w)
		if info, err := k.Open(ctx, c.agent, size); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %+v, %v, want %q", c.name, info, err, c.want)
		}
	}
}

func TestEndedByItselfStartsAgain(t *testing.T) {
	w := newWorld()
	k, now := clocked(w)
	open(t, k, "infra")
	w.sessions[0].Kind = session.KindPi // as `booster new -kind pi -role main` starts one
	*now = now.Add(2 * time.Minute)
	w.end(k, "s1", false)
	check(t, "after infra's ended", k.Keep(ctx), "infra@/p/infra")
	if s := w.starts[1]; s.Size != size || s.Kind != session.KindPi {
		t.Errorf("started %+v, want the program and the size of the one before", s)
	}
	check(t, "the next round", k.Keep(ctx))
}

// TestEndedSoonAfterItsStartWaits: a main session that ends at once is not
// started again and again, unless the Operator opens its Agent.
func TestEndedSoonAfterItsStartWaits(t *testing.T) {
	w := newWorld()
	k, now := clocked(w)
	open(t, k, "infra")
	*now = now.Add(10 * time.Second)
	w.end(k, "s1", false)
	check(t, "10 s after its start", k.Keep(ctx))
	*now = now.Add(time.Minute)
	check(t, "a minute later", k.Keep(ctx), "infra@/p/infra")

	w.end(k, "s2", false)
	check(t, "ended at once again", k.Keep(ctx))
	if got := open(t, k, "infra"); got.ID != "s3" {
		t.Errorf("the Operator opened %+v, want a new one", got)
	}
}

func TestClosedByTheOperatorStaysClosedUntilOpened(t *testing.T) {
	w := newWorld()
	k, now := clocked(w)
	open(t, k, "infra")
	*now = now.Add(time.Hour)
	w.end(k, "s1", true)
	for range 2 {
		check(t, "after the Operator closed infra's", k.Keep(ctx))
		*now = now.Add(time.Hour)
	}
	open(t, k, "infra")
	*now = now.Add(time.Hour)
	w.end(k, "s2", false)
	check(t, "once opened again, after it ended by itself", k.Keep(ctx), "infra@/p/infra")
}

// TestADueOneThatCannotStartIsTriedAgain: a start that fails, a registry that
// cannot be read and a Project that is away lose no main session.
func TestADueOneThatCannotStartIsTriedAgain(t *testing.T) {
	w := newWorld()
	w.due = []session.Info{{ID: "i", KalfaAgent: "infra"}, {ID: "l", KalfaAgent: "lost"}, {ID: "k", KalfaAgent: "kalfa"}}
	w.failDir = "/p/infra"
	k, now := clocked(w)
	agents := w.agents
	w.fault = kalfa.ErrNotInstalled
	check(t, "with no kalfa", k.Keep(ctx))
	w.fault, w.agents = nil, nil
	check(t, "with no registry file", k.Keep(ctx))
	w.agents = agents
	check(t, "where infra's start fails", k.Keep(ctx), "kalfa@/p/kalfa")
	*now = now.Add(2 * time.Minute)
	w.failDir = ""
	check(t, "once infra's start works", k.Keep(ctx), "infra@/p/infra")
	if len(w.due) != 1 || w.due[0].ID != "l" {
		t.Errorf("due after it: %+v, want the one whose Project is away", w.due)
	}
}

// TestAnAgentThatLeftTheRegistryIsGivenUp: nothing would start its main
// session, and nothing in the window could close it.
func TestAnAgentThatLeftTheRegistryIsGivenUp(t *testing.T) {
	w := newWorld()
	w.due = []session.Info{{ID: "g", KalfaAgent: "gone"}, {ID: "n", KalfaAgent: "work"}, {ID: "k", KalfaAgent: "kalfa"}}
	k, _ := clocked(w)
	check(t, "the others", k.Keep(ctx), "kalfa@/p/kalfa")
	if len(w.due) != 0 {
		t.Errorf("still due: %+v", w.due)
	}
}

// TestClosedWhileARoundReads: the Operator opens and closes the Agent while a
// round reads the registry for its due main session.
func TestClosedWhileARoundReads(t *testing.T) {
	w := newWorld()
	w.due = []session.Info{{ID: "k", KalfaAgent: "kalfa"}}
	src := w.sources()
	var k *Keeper
	overview := src.Projects
	during := func() {
		info := open(t, k, "kalfa")
		w.end(k, info.ID, true)
	}
	src.Projects = func() (project.Overview, error) {
		if f := during; f != nil {
			during = nil
			f()
		}
		return overview()
	}
	k = New(src, Options{Retry: time.Nanosecond})
	check(t, "the round", k.Keep(ctx))
}

func TestOtherSessionsAreNotKept(t *testing.T) {
	k := New(newWorld().sources(), Options{})
	k.Ended(session.Info{ID: "x", KalfaAgent: "infra", KalfaRole: kalfa.RoleWorker}, false)
	k.Ended(session.Info{ID: "o", KalfaAgent: "infra", KalfaRole: kalfa.RoleOrchestrator}, false)
	k.Ended(session.Info{ID: "y"}, false)
	if len(k.wake) != 0 {
		t.Error("a worker, an orchestrator or a plain session that ended woke the keeper")
	}
}

// TestRunStartsAgainAtOnceAndAfterAnEnd drives Run with real time.
func TestRunStartsAgainAtOnceAndAfterAnEnd(t *testing.T) {
	w := newWorld()
	w.due = []session.Info{{ID: "d", KalfaAgent: "infra"}}
	k := New(w.sources(), Options{Every: time.Hour, Retry: time.Millisecond})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { k.Run(ctx); close(done) }()
	defer func() { cancel(); <-done }()
	starts := func() int {
		w.mu.Lock()
		defer w.mu.Unlock()
		return len(w.starts)
	}
	waitFor(t, "the first round", func() bool { return starts() == 1 })
	time.Sleep(5 * time.Millisecond)
	w.end(k, "s1", false)
	waitFor(t, "a round after the end", func() bool { return starts() == 2 })
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatalf("not within 10 s: %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

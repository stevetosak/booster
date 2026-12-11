package keeper

import (
	"context"
	"errors"
	"fmt"
	"reflect"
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
	sessions []session.Info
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
	}}
}

func (w *world) sources() Sources {
	return Sources{
		Agents: func(context.Context) ([]kalfa.Agent, error) {
			w.mu.Lock()
			defer w.mu.Unlock()
			return w.agents, nil
		},
		Projects: func() (project.Overview, error) { return projects, nil },
		Sessions: func() []session.Info {
			w.mu.Lock()
			defer w.mu.Unlock()
			return append([]session.Info(nil), w.sessions...)
		},
		Start: func(spec session.Spec) (session.Info, error) {
			w.mu.Lock()
			defer w.mu.Unlock()
			w.starts = append(w.starts, spec)
			if spec.Dir == w.failDir {
				return session.Info{}, errors.New("no such folder")
			}
			info := session.Info{ID: fmt.Sprintf("s%d", len(w.starts)), Kind: spec.Kind, Dir: spec.Dir, KalfaAgent: spec.KalfaAgent, KalfaRole: spec.KalfaRole}
			w.sessions = append(w.sessions, info)
			return info, nil
		},
	}
}

// end takes the session off the list, as the host does before OnEnd.
func (w *world) end(id string) session.Info {
	w.mu.Lock()
	defer w.mu.Unlock()
	for i, s := range w.sessions {
		if s.ID == id {
			w.sessions = append(w.sessions[:i], w.sessions[i+1:]...)
			return s
		}
	}
	panic("no session " + id)
}

// clock is a keeper whose time moves only when the test says so.
func clocked(w *world) (*Keeper, *time.Time) {
	k := New(w.sources(), Options{})
	now := time.Date(2026, 12, 11, 12, 0, 0, 0, time.UTC)
	k.now = func() time.Time { return now }
	return k, &now
}

func agentsOf(infos []session.Info) []string {
	var out []string
	for _, s := range infos {
		out = append(out, s.KalfaAgent+"@"+s.Dir)
	}
	return out
}

func check(t *testing.T, what string, got []session.Info, want ...string) {
	t.Helper()
	if g := agentsOf(got); !reflect.DeepEqual(g, want) {
		t.Fatalf("%s: started %q, want %q", what, g, want)
	}
}

var ctx = context.Background()

func TestStartsOneMainSessionPerStoreInItsMainCheckout(t *testing.T) {
	w := newWorld()
	k, _ := clocked(w)
	check(t, "the first round", k.Keep(ctx), "infra@/p/infra", "kalfa@/p/kalfa")
	if s := w.starts[0]; s.Kind != session.KindClaude || s.KalfaRole != kalfa.RoleMain {
		t.Errorf("the spec: %+v", s)
	}
	check(t, "a round while both live", k.Keep(ctx))
}

// TestResumedMainSessionsCount: after a core restart the resumed main
// sessions are live, so nothing starts.
func TestResumedMainSessionsCount(t *testing.T) {
	w := newWorld()
	w.sessions = []session.Info{
		{ID: "r1", KalfaAgent: "infra", KalfaRole: kalfa.RoleMain},
		{ID: "r2", KalfaAgent: "kalfa", KalfaRole: kalfa.RoleWorker}, // a worker is no main session
		{ID: "r3"},
	}
	k, _ := clocked(w)
	check(t, "with infra's resumed", k.Keep(ctx), "kalfa@/p/kalfa")
}

func TestEndedByItselfStartsAgain(t *testing.T) {
	w := newWorld()
	k, now := clocked(w)
	k.Keep(ctx)
	*now = now.Add(2 * time.Minute)
	k.Ended(w.end("s1"), false)
	check(t, "after infra's ended", k.Keep(ctx), "infra@/p/infra")
}

// TestEndedSoonAfterItsStartWaits: a main session that ends at once is not
// started again and again.
func TestEndedSoonAfterItsStartWaits(t *testing.T) {
	w := newWorld()
	k, now := clocked(w)
	k.Keep(ctx)
	*now = now.Add(10 * time.Second)
	k.Ended(w.end("s1"), false)
	check(t, "10 s after its start", k.Keep(ctx))
	*now = now.Add(time.Minute)
	check(t, "a minute later", k.Keep(ctx), "infra@/p/infra")
}

func TestClosedByTheOperatorStaysClosed(t *testing.T) {
	w := newWorld()
	k, now := clocked(w)
	k.Keep(ctx)
	*now = now.Add(time.Hour)
	k.Ended(w.end("s1"), true)
	check(t, "after the Operator closed infra's", k.Keep(ctx))
	*now = now.Add(time.Hour)
	check(t, "an hour later", k.Keep(ctx))

	// kalfa starts one for a new request; when that one ends by itself, the
	// keeper starts it again.
	w.mu.Lock()
	w.sessions = append(w.sessions, session.Info{ID: "n1", KalfaAgent: "infra", KalfaRole: kalfa.RoleMain})
	w.mu.Unlock()
	check(t, "while kalfa's lives", k.Keep(ctx))
	*now = now.Add(time.Hour)
	k.Ended(w.end("n1"), false)
	check(t, "after kalfa's ended", k.Keep(ctx), "infra@/p/infra")
}

// TestANewKeeperStartsEvenAClosedOne: the close lasts until the next core
// start, whose keeper is new.
func TestANewKeeperStartsEvenAClosedOne(t *testing.T) {
	w := newWorld()
	k, _ := clocked(w)
	k.Keep(ctx)
	k.Ended(w.end("s1"), true)
	next, _ := clocked(w)
	check(t, "the next core", next.Keep(ctx), "infra@/p/infra")
}

func TestOtherSessionsAreNotKept(t *testing.T) {
	w := newWorld()
	k, now := clocked(w)
	k.Keep(ctx)
	*now = now.Add(time.Hour)
	k.Ended(session.Info{ID: "x", KalfaAgent: "infra", KalfaRole: kalfa.RoleWorker}, false)
	k.Ended(session.Info{ID: "y"}, false)
	check(t, "after a worker and a plain session ended", k.Keep(ctx))
}

func TestStoreWithoutAProjectIsSkipped(t *testing.T) {
	w := newWorld()
	w.agents = append(w.agents, kalfa.Agent{Name: "lost", Store: "github.com/o/lost"})
	w.failDir = "/p/kalfa"
	k, now := clocked(w)
	check(t, "with a store no Project has and a failing start", k.Keep(ctx), "infra@/p/infra")
	*now = now.Add(2 * time.Minute)
	w.failDir = ""
	check(t, "once kalfa's start works", k.Keep(ctx), "kalfa@/p/kalfa")
}

func TestRegistryFaultStartsNothing(t *testing.T) {
	src := newWorld().sources()
	src.Agents = func(context.Context) ([]kalfa.Agent, error) { return nil, kalfa.ErrNotInstalled }
	if got := New(src, Options{}).Keep(ctx); len(got) != 0 {
		t.Fatalf("started %+v", got)
	}
}

// TestRunKeepsAtOnceAndAfterAnEnd drives Run with real time.
func TestRunKeepsAtOnceAndAfterAnEnd(t *testing.T) {
	w := newWorld()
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
	waitFor(t, "the first round", func() bool { return starts() == 2 })
	time.Sleep(5 * time.Millisecond)
	k.Ended(w.end("s1"), false)
	waitFor(t, "a round after the end", func() bool { return starts() == 3 })
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatalf("no %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

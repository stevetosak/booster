package overview

import (
	"errors"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

func TestAnAgentHasItsSessionsMainFirst(t *testing.T) {
	w := newWorld(
		detail("kalfa", project.Worktree{Dir: "/src/kalfa", Branch: "main", Key: "github.com/o/kalfa"}),
		detail("booster", project.Worktree{Dir: "/src/booster", Branch: "main", Key: "github.com/o/booster"}, project.Worktree{Dir: "/src/booster-feat", Branch: "feat/x", Key: "github.com/o/booster"}),
		detail("infra", project.Worktree{Dir: "/src/infra", Branch: "master", Key: "github.com/o/infra"}),
	)
	w.kalfa.agents = []kalfa.Agent{
		{Name: "infra", Store: "github.com/o/infra", Repositories: []string{"github.com/o/infra"}},
		{Name: "kalfa", Store: "github.com/o/kalfa", Repositories: []string{"github.com/o/kalfa", "github.com/o/booster"}},
		{Name: "work", Repositories: []string{"github.com/o/app"}},
	}
	at := func(min int) time.Time { return noon.Add(time.Duration(min) * time.Minute) }
	w.sessions = []session.Info{
		{ID: "plain", Kind: session.KindClaude, Dir: "/src/booster-feat/internal", Started: at(1)},
		{ID: "worker", Kind: session.KindClaude, Dir: "/src/booster-feat", Started: at(2), KalfaAgent: "kalfa", KalfaRole: kalfa.RoleWorker},
		{ID: "main", Kind: session.KindClaude, Dir: "/src/kalfa", Started: at(3), KalfaAgent: "kalfa", KalfaRole: kalfa.RoleMain},
		{ID: "request", Kind: session.KindClaude, Dir: "/src/kalfa", Started: at(4), KalfaAgent: "kalfa", KalfaRole: kalfa.RoleRequest},
		{ID: "pi", Kind: session.KindPi, Dir: "/src/kalfa", Started: at(0)},
		{ID: "shell", Kind: session.KindShell, Dir: "/src/kalfa", Started: at(0)},
		{ID: "named", Kind: session.KindClaude, Dir: "/tmp/elsewhere", Started: at(0), KalfaAgent: "infra"},
		{ID: "gone", Kind: session.KindClaude, Dir: "/src/infra", Started: at(0), KalfaAgent: "retired", KalfaRole: kalfa.RoleMain},
		{ID: "folder", Kind: session.KindClaude, Dir: "/tmp/elsewhere", Started: at(0)},
	}
	got := map[string][]AgentSession{}
	var order []string
	for _, a := range w.view(t, false).Agents.Agents {
		got[a.Name] = a.Sessions
		order = append(order, a.Name)
	}
	want := map[string][]AgentSession{
		"infra": {{ID: "named"}},
		"kalfa": {{ID: "main", Role: kalfa.RoleMain}, {ID: "request", Role: kalfa.RoleRequest}, {ID: "worker", Role: kalfa.RoleWorker}, {ID: "pi"}, {ID: "plain"}},
		"work":  {},
	}
	if !reflect.DeepEqual(got, want) || !slices.Equal(order, []string{"infra", "kalfa", "work"}) {
		t.Errorf("the Agents' sessions, in the registry's order %v:\n got %+v\nwant %+v", order, got, want)
	}
}

func TestTheAgentsAreReadWithTheOverview(t *testing.T) {
	w := newWorld()
	w.kalfa.agents = []kalfa.Agent{{Name: "infra"}}
	w.kalfa.requests = []kalfa.Request{{ID: "r-1", To: "infra", Status: "open"}}
	w.kalfa.problems = map[string][]string{"agents /home/op": {"agents.yaml: x"}, "requests /home/op": {"r-2.yaml: y"}}
	got := w.view(t, false).Agents
	if len(got.Agents) != 1 || !reflect.DeepEqual(got.Threads, w.kalfa.requests) || !slices.Equal(got.Problems, []string{"agents.yaml: x", "r-2.yaml: y"}) || !got.ReadAt.Equal(noon) {
		t.Fatalf("Agents: %+v", got)
	}
	w.kalfa.requests = nil
	w.view(t, false)
	if n := w.kalfa.runsOf("requests"); n != 1 {
		t.Errorf("%d reads of the threads within MaxAge, want 1", n)
	}
	if got := w.view(t, true).Agents.Threads; len(got) != 0 {
		t.Errorf("Read again kept the old threads: %+v", got)
	}
}

func TestOnlyACoreThatAsksForItNudges(t *testing.T) {
	w := newWorld()
	w.view(t, true)
	if n := w.kalfa.runsOf("nudge"); n != 0 {
		t.Fatalf("%d nudges without Sources.Nudge", n)
	}

	w = newWorld()
	w.Overview.src.Nudge = true
	w.view(t, false)
	w.view(t, false)
	if n := w.kalfa.runsOf("nudge"); n != 1 {
		t.Errorf("%d nudges for two views within MaxAge, want 1", n)
	}
	if i := slices.Index(w.kalfa.ran, "nudge"); i < 0 || i > slices.Index(w.kalfa.ran, "requests") {
		t.Errorf("the nudge ran after the threads were listed: %v", w.kalfa.ran)
	}
	w.view(t, true)
	if n := w.kalfa.runsOf("nudge"); n != 2 {
		t.Errorf("%d nudges after Read again, want 2", n)
	}
}

func TestAFailedNudgeStillListsTheThreads(t *testing.T) {
	w := newWorld()
	w.Overview.src.Nudge = true
	w.kalfa.requests = []kalfa.Request{{ID: "r-1"}}
	w.kalfa.errs = map[string]error{"nudge /home/op": errors.New("kalfa request nudge: booster did not answer")}
	got := w.view(t, false).Agents
	if len(got.Threads) != 1 || !slices.Equal(got.Errors, []string{"kalfa request nudge: booster did not answer"}) {
		t.Errorf("Agents: %+v", got)
	}
}

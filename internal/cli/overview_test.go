package cli

import (
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/session"
)

var now = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

// thread is a request from work to infra, moved last five minutes ago.
func thread(id, status, waits, by, verb string) kalfa.Request {
	t := kalfa.Request{ID: id, Summary: "Summary of " + id, To: "infra", Status: status, Hops: 1, Waits: waits}
	if waits != "" {
		t.Hops, t.Release = 4, "kalfa request release "+id
	}
	t.From.Agent = "work"
	t.Last.By, t.Last.Verb, t.Last.At = by, verb, now.Add(-5*time.Minute)
	return t
}

func TestPrintOverview(t *testing.T) {
	open := func(id, branch, next string) kalfa.Task {
		return kalfa.Task{ID: id, Goal: "Goal of " + id, Status: kalfa.StatusOpen, Branch: branch, Next: next}
	}
	v := overview.View{
		Projects: []overview.Project{
			{Name: "app", Dir: "/src/app",
				Tasks: []overview.Task{
					{Task: open("main-task", "main", "the next step"), Worktree: "/src/app", Sessions: []string{"a1", "b2"}},
					{Task: open("side", "feat/side", ""), Worktree: "/src/app-side"},
					{Task: open("plain", "", strings.Repeat("x", 200))},
					{Task: kalfa.Task{ID: "done", Status: kalfa.StatusClosed, Closed: "2026-11-30"}},
					{Task: kalfa.Task{ID: "older", Status: kalfa.StatusClosed, Closed: "2026-11-20"}},
				},
				Plans: []kalfa.Plan{
					{Title: "The plan", Status: "active", Path: "docs/plan.md", Progress: kalfa.Progress{Done: 1, Total: 3}, Next: &kalfa.Step{Label: "Monitor", SubItem: &kalfa.Step{Label: "dashboards"}}},
					{Title: "All done", Status: "proposed", Path: "docs/b.md", Progress: kalfa.Progress{Done: 2, Total: 2}},
				},
				Deferred: []kalfa.Deferred{{ID: "later", Created: "2026-11-12", Summary: "Do it later"}},
				Sessions: []overview.Session{
					{ID: "a1", Kind: session.KindClaude, Shown: &agentstate.Shown{State: agentstate.Waiting, Since: now.Add(-3 * time.Minute), Detail: "Bash"}},
					{ID: "b2", Kind: session.KindClaude, Shown: &agentstate.Shown{State: agentstate.Working, Since: now.Add(-2 * time.Hour), Background: 2}},
					{ID: "c3", Kind: session.KindShell},
					{ID: "c4", Kind: session.KindClaude, Shown: &agentstate.Shown{State: agentstate.Waiting, Since: now.Add(-time.Minute), Question: "Merge it?", Background: 1}},
				},
				Reading: overview.Reading{Errors: []string{"kalfa task list: no"}, Problems: []string{"p.md: not valid:\nstatus"}},
			},
			{Name: "quiet", Dir: "/src/quiet"},
			{Name: "broken", Dir: "/src/broken", Reading: overview.Reading{Errors: []string{"git failed"}}},
			{Name: "silent", Dir: "/src/silent"},
		},
		Folders:  []overview.Session{{ID: "d4", Kind: session.KindPi, Shown: &agentstate.Shown{State: agentstate.Waiting, Since: now.Add(-30 * time.Second), Detail: "Tea?"}}},
		Personal: overview.Personal{Deferred: []kalfa.Deferred{{ID: "quiz", Created: "2026-11-12", Summary: "Quiz"}}},
		Agents: overview.Agents{
			Agents: []overview.Agent{
				{Agent: kalfa.Agent{Name: "infra", Store: "github.com/o/infra"}, Sessions: []overview.AgentSession{{ID: "m1", Role: kalfa.RoleMain}, {ID: "a1"}}},
				{Agent: kalfa.Agent{Name: "work"}, Sessions: []overview.AgentSession{}},
			},
			Threads: []kalfa.Request{thread("r-1", "taken", "", "infra", "take"), thread("r-2", "open", kalfa.WaitsOperator, "work", "request")},
			Reading: overview.Reading{Errors: []string{"kalfa request nudge: no booster"}},
		},
	}
	want := `waiting for you
  app  a1 claude waiting 3m: Bash
  app  c4 claude waiting 1m, asks: Merge it?, 1 background task
  folders  d4 pi waiting 30s: Tea?
  thread  r-2 work → infra (hop 4): kalfa request release r-2

agents
  agent     infra (store github.com/o/infra): m1 main, a1
  agent     work (no store)
  thread    r-2 work → infra waits for you (hop 4, kalfa request release r-2): Summary of r-2
  thread    r-1 work → infra taken, infra take 5m ago: Summary of r-1
  error     kalfa request nudge: no booster

app
  session   a1 claude waiting 3m: Bash
  session   b2 claude working 2h, 2 background tasks
  session   c3 shell
  session   c4 claude waiting 1m, asks: Merge it?, 1 background task
  task      main-task (main, sessions a1 b2): Goal of main-task
            next: the next step
  task      side (feat/side, in app-side): Goal of side
  task      plain: Goal of plain
            next: ` + strings.Repeat("x", 109) + `…
  plan      The plan (active, 1 of 3 steps; docs/plan.md)
            next: Monitor → dashboards
  plan      All done (proposed, 2 of 2 steps; docs/b.md)
  deferred  later (2026-11-12): Do it later
  closed    done (2026-11-30), older (2026-11-20)
  error     kalfa task list: no
  problem   p.md: not valid: status

broken
  error     git failed

folders
  session   d4 pi waiting 30s: Tea?

personal
  deferred  quiz (2026-11-12): Quiz

Nothing open in quiet, silent.
`
	var b strings.Builder
	printOverview(&b, v, now)
	if b.String() != want {
		t.Errorf("got:\n%s\nwant:\n%s", b.String(), want)
	}
}

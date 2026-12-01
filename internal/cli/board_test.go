package cli

import (
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/board"
	"github.com/stevetosak/booster/internal/kalfa"
)

func TestPrintBoard(t *testing.T) {
	open := func(id, branch, next string) kalfa.Task {
		return kalfa.Task{ID: id, Goal: "Goal of " + id, Status: kalfa.StatusOpen, Branch: branch, Next: next}
	}
	v := board.View{
		Projects: []board.Project{
			{Name: "app", Dir: "/src/app",
				Tasks: []board.Task{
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
				Reading:  board.Reading{Errors: []string{"kalfa task list: no"}, Problems: []string{"p.md: not valid:\nstatus"}},
			},
			{Name: "quiet", Dir: "/src/quiet"},
			{Name: "broken", Dir: "/src/broken", Reading: board.Reading{Errors: []string{"git failed"}}},
			{Name: "silent", Dir: "/src/silent"},
		},
		Personal: board.Personal{Deferred: []kalfa.Deferred{{ID: "quiz", Created: "2026-11-12", Summary: "Quiz"}}},
	}
	want := `app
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

personal
  deferred  quiz (2026-11-12): Quiz

Nothing open in quiet, silent.
`
	var b strings.Builder
	printBoard(&b, v)
	if b.String() != want {
		t.Errorf("got:\n%s\nwant:\n%s", b.String(), want)
	}
}

package overview

import (
	"errors"
	"testing"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

func page(path, title string, parts ...kalfa.PlanPart) kalfa.Plan {
	p := kalfa.Plan{Path: path, Title: title, Status: kalfa.PlanActive, Parts: parts}
	for _, part := range parts {
		p.Progress.Done += part.Progress.Done
		p.Progress.Total += part.Progress.Total
	}
	return p
}

func planPart(heading string, done, total int) kalfa.PlanPart {
	return kalfa.PlanPart{Group: heading, Progress: kalfa.Progress{Done: done, Total: total}}
}

// TestHowFarThePlanOfACardIs follows one from its first step to the close, over
// the checkouts that have its page.
func TestHowFarThePlanOfACardIs(t *testing.T) {
	w, read := tasksWorld(t)
	w.projects[0].Worktrees = append(w.projects[0].Worktrees, project.Worktree{Dir: "/src/app-steps", Branch: "feat/steps", Key: "o/app"})
	whole := kalfa.Task{ID: "whole", Status: "open", Session: booster("o1"), Plan: "docs/plan.md", Updated: noon}
	w.kalfa.tasks["/src/app"] = []kalfa.Task{whole,
		{ID: "feat-gate", Status: "open", Branch: "feat/gate", Updated: noon},
		{ID: "feat-steps", Status: "open", Branch: "feat/steps", Starter: booster("o1"), Updated: noon},
	}
	cards := map[string]string{}
	w.src.Plans = func(project string) map[string]string {
		if project != "app" {
			return nil
		}
		return cards
	}
	plan := func(id string) *CardPlan {
		t.Helper()
		w.changed(t, "app", read)
		got, err := w.joined().Find("app", id)
		if err != nil {
			t.Fatal(err)
		}
		return got.Plan
	}
	same := func(when string, got *CardPlan, want CardPlan) {
		t.Helper()
		if got == nil || *got != want {
			t.Errorf("%s: %+v, want %+v", when, got, want)
		}
	}
	other := planPart("1. Doors", 4, 5)
	w.kalfa.plans = map[string][]kalfa.Plan{"/src/app": {page("docs/plan.md", "The app", other)}}
	if got := plan("whole"); got != nil || w.kalfa.runsOf("plans") != 0 {
		t.Errorf("of a card that is no Plan: %+v, %d reads", got, w.kalfa.runsOf("plans"))
	}

	cards["whole"] = "The  gates"
	same("before its part is written", plan("whole"), CardPlan{Path: "docs/plan.md", Title: "The app", Done: 4, Total: 5})
	w.kalfa.plans["/src/app-steps"] = []kalfa.Plan{page("docs/plan.md", "The app", other, planPart("2. The Gates", 0, 3))}
	same("written by its worker", plan("whole"), CardPlan{Path: "docs/plan.md", Title: "The app", Part: "2. The Gates", Total: 3})
	w.kalfa.plans["/src/app-steps"][0].Parts[1].Progress.Done = 2
	same("two steps on", plan("whole"), CardPlan{Path: "docs/plan.md", Title: "The app", Part: "2. The Gates", Done: 2, Total: 3})

	// The worker's checkout goes, and the main one is behind what was merged.
	w.projects[0].Worktrees = w.projects[0].Worktrees[:2]
	w.kalfa.plans["/src/app"] = []kalfa.Plan{page("docs/plan.md", "The app", planPart("The gates", 1, 3))}
	same("with a main checkout that is behind", plan("whole"), CardPlan{Path: "docs/plan.md", Title: "The app", Part: "2. The Gates", Done: 2, Total: 3})
	w.kalfa.plans["/src/app"][0].Parts[0].Progress.Done = 3
	done := CardPlan{Path: "docs/plan.md", Title: "The app", Part: "The gates", Done: 3, Total: 3}
	same("once it is not", plan("whole"), done)

	whole.Status, whole.Closed = kalfa.StatusClosed, "2026-12-01"
	w.kalfa.tasks["/src/app"][0] = whole
	reads := w.kalfa.runsOf("plans")
	same("closed", plan("whole"), done)
	if n := w.kalfa.runsOf("plans"); n != reads {
		t.Errorf("a closed Task's Plan was read again")
	}

	// A worker's Task names no page, so the part is looked for in all.
	cards = map[string]string{"feat-gate": "Locks"}
	if got := plan("feat-gate"); got != nil {
		t.Errorf("with no page that has it: %+v", got)
	}
	w.kalfa.plans["/src/app-gate"] = []kalfa.Plan{page("docs/plan.md", "The app", other), page("docs/locks.md", "Locks", planPart("All", 1, 2))}
	same("a page of its own", plan("feat-gate"), CardPlan{Path: "docs/locks.md", Title: "Locks", Done: 1, Total: 2})
	cards["feat-gate"] = "Doors"
	same("under another title", plan("feat-gate"), CardPlan{Path: "docs/plan.md", Title: "The app", Part: "1. Doors", Done: 4, Total: 5})
	w.kalfa.errs["plans /src/app-gate"], w.kalfa.plans["/src/app-gate"] = errors.New("kalfa does not answer"), nil
	same("while kalfa does not answer", plan("feat-gate"), CardPlan{Path: "docs/plan.md", Title: "The app", Part: "1. Doors", Done: 4, Total: 5})
}

func TestSameHeading(t *testing.T) {
	for heading, want := range map[string]bool{"The gates": true, "3. the gates": true, "Part 12:  The  gates ": true, "The gates of 3. x": false, "": false, "3. ": false} {
		if got := sameHeading(heading, "The gates"); got != want {
			t.Errorf("%q: %v", heading, got)
		}
	}
	if sameHeading("", "") {
		t.Error("a card with no title has a part")
	}
}

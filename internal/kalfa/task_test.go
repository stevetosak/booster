package kalfa

import (
	"testing"
	"time"
)

func TestAnswerToTheFinishLine(t *testing.T) {
	for text, want := range map[string]struct {
		verdict Verdict
		proof   string
	}{
		"holds — PR #4, green\nand live":  {Holds, "PR #4, green\nand live"},
		"Not met: the gate is shut":       {NotMet, "the gate is shut"},
		"holds - by hand":                 {Holds, "by hand"},
		"the gate opens":                  {NotAnswered, "the gate opens"},
		"holds the gate open with a hand": {NotAnswered, "holds the gate open with a hand"},
		"":                                {NotAnswered, ""},
	} {
		if verdict, proof := Answer(text); verdict != want.verdict || proof != want.proof {
			t.Errorf("%q: %q, %q, want %+v", text, verdict, proof, want)
		}
	}
}

// TestNameOfATask has the cases of taskName in frontend/src/board.test.ts: the
// page and the core name a Task alike.
func TestNameOfATask(t *testing.T) {
	for id, want := range map[string]string{
		"feat-board-overview": "Board overview",
		"docs-worker-start":   "Worker start, docs",
		"fix-ci-of-the-api":   "CI of the API",
		"docs":                "Docs",
	} {
		if got := (Task{ID: id, Goal: "g"}).Name(); got != want {
			t.Errorf("%s: %q, want %q", id, got, want)
		}
	}
	for goal, want := range map[string]string{
		"Read the report of the month, then write what is new": "Read the report of the month",
		"Short": "Short",
	} {
		if got := (Task{ID: "main", Goal: goal}).Name(); got != want {
			t.Errorf("main, %q: %q, want %q", goal, got, want)
		}
	}
}

func TestTheMomentsOfAnOlderKalfaAreDays(t *testing.T) {
	at := time.Date(2026, 12, 12, 9, 30, 0, 0, time.UTC)
	old := Task{Started: "2026-12-11", Closed: "2026-12-12"}
	if got := old.StartedMoment(); !got.Equal(time.Date(2026, 12, 11, 0, 0, 0, 0, time.Local)) {
		t.Errorf("started: %v", got)
	}
	if got := old.ClosedMoment(); !got.Equal(time.Date(2026, 12, 12, 0, 0, 0, 0, time.Local)) {
		t.Errorf("closed: %v", got)
	}
	old.ClosedAt = &at
	if got := old.ClosedMoment(); !got.Equal(at) {
		t.Errorf("closed at: %v", got)
	}
	if got := (Task{}).ClosedMoment(); !got.IsZero() {
		t.Errorf("an open Task: %v", got)
	}
}

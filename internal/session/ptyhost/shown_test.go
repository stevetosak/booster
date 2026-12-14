package ptyhost

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// What the Operator is shown of an idle agent, that it asks in its last text or
// that a background task still runs, must change nothing for the prompts and
// the closes: they go by what its program does.

const mergeIt = "Shall I merge it?"

func shownOf(t *testing.T, h *Host, id string) agentstate.Shown {
	t.Helper()
	s := infoOf(t, h, id)
	if s.Shown == nil {
		t.Fatalf("nothing is shown of session %s: %+v", id, s)
	}
	return *s.Shown
}

// shows checks what the Operator is shown of the agent beside what its program
// does.
func shows(t *testing.T, h *Host, id string, shown, does agentstate.State, question string) {
	t.Helper()
	if got := shownOf(t, h, id); got.State != shown || got.Question != question || stateOf(t, h, id) != does {
		t.Fatalf("shown %+v of an agent that is %s, want %s (%q) of one that is %s", got, stateOf(t, h, id), shown, question, does)
	}
}

// restsWith ends a turn with a question, or with a background task that runs.
var restsWith = map[string]agentstate.Report{
	"a question":        {Event: agentstate.Finished, Text: "It is done.\n\n" + mergeIt},
	"a background task": {Event: agentstate.Finished, Background: 1, Programs: 1},
}

// TestAPromptReachesAnAgentThatOnlyShowsMore: a prompt of kalfa's, one that is
// typed now or never, and a card, which goes as a prompt with a key.
func TestAPromptReachesAnAgentThatOnlyShowsMore(t *testing.T) {
	for what, end := range restsWith {
		t.Run(what, func(t *testing.T) {
			d := newDesk(t, kindBoxed)
			for _, prompt := range []session.Prompt{
				{Text: "kalfa worker result", Submit: true, WhenIdle: true},
				{Text: "now or never", Submit: true, IfReady: true},
				{Text: "kalfa card", Submit: true, WhenIdle: true, Key: "card"},
			} {
				d.report(agentstate.Prompted)
				report(t, d.h, d.id, end)
				if got := shownOf(t, d.h, d.id).State; got == agentstate.Idle {
					t.Fatalf("an agent with %s is shown %s", what, got)
				}
				time.Sleep(2 * fastTiming.quiet)
				got, err := d.h.Prompt(d.id, prompt)
				if err != nil || got.NotReady != "" || got.Queued && prompt.Key == "" {
					t.Fatalf("%q: %+v, %v; want it typed at once", prompt.Text, got, err)
				}
				d.shows("sent: " + prompt.Text + "\n")
			}
		})
	}
}

func TestACloseGoesByTheProgram(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	report(t, h, id, restsWith["a question"])
	shows(t, h, id, agentstate.Waiting, agentstate.Idle, mergeIt)
	time.Sleep(2 * fastTiming.quiet)
	if closeWhenIdle(t, h, id).Queued || !ends(t, h, id) {
		t.Fatal("a question in the last text holds the close")
	}

	h, id, _ = deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	report(t, h, id, restsWith["a background task"])
	time.Sleep(2 * fastTiming.quiet)
	if !closeWhenIdle(t, h, id).Queued || !runsOn(t, h, id) {
		t.Fatal("a background task does not hold the close")
	}
}

// TestOnlyTheOperatorAnswers: a question stays through the turn of a prompt
// that the core typed, and goes with the Operator's.
func TestOnlyTheOperatorAnswers(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.report(agentstate.Prompted)
	report(t, d.h, d.id, restsWith["a question"])
	shows(t, d.h, d.id, agentstate.Waiting, agentstate.Idle, mergeIt)
	time.Sleep(2 * fastTiming.quiet)

	send(t, d.h, d.id, "a result")
	d.shows("sent: a result\n")
	d.report(agentstate.Prompted)
	shows(t, d.h, d.id, agentstate.Waiting, agentstate.Working, mergeIt)
	report(t, d.h, d.id, agentstate.Report{Event: agentstate.Finished, Text: "Noted."})
	shows(t, d.h, d.id, agentstate.Waiting, agentstate.Idle, mergeIt)

	d.keys("yes")
	d.shows("❯ yes")
	shows(t, d.h, d.id, agentstate.Waiting, agentstate.Idle, mergeIt)
	d.keys("\r")
	d.shows("sent: yes\n")
	d.report(agentstate.Prompted)
	shows(t, d.h, d.id, agentstate.Working, agentstate.Working, "")
}

func TestAQuestionThatNeedsNoAnswer(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	if err := h.DropQuestion(id); !errors.Is(err, session.ErrNoQuestion) {
		t.Errorf("an agent that asks nothing: %v, want %v", err, session.ErrNoQuestion)
	}
	report(t, h, id, restsWith["a question"])
	if err := h.DropQuestion(id); err != nil {
		t.Fatal(err)
	}
	shows(t, h, id, agentstate.Idle, agentstate.Idle, "")
	if err := h.DropQuestion("none"); !errors.Is(err, session.ErrNoSession) {
		t.Errorf("no session: %v, want %v", err, session.ErrNoSession)
	}
	shell := create(t, h, kindShell, t.TempDir())
	if err := h.DropQuestion(shell.ID); !errors.Is(err, session.ErrNoQuestion) || shell.Shown != nil {
		t.Errorf("a shell: %v, shown %+v", err, shell.Shown)
	}
}

// TestNoQuestionWhileACloseWaits: a worker that closed its Task ends with its
// turn, so nobody can answer it; a prompt that keeps it open makes the question
// count again.
func TestNoQuestionWhileACloseWaits(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	closeWhenIdle(t, h, id)
	report(t, h, id, agentstate.Report{Event: agentstate.Finished, Text: mergeIt, Background: 1})
	shows(t, h, id, agentstate.Working, agentstate.Idle, "")
	if _, err := h.Prompt(id, session.Prompt{Text: "stay", KeepOpen: true}); err != nil {
		t.Fatal(err)
	}
	shows(t, h, id, agentstate.Waiting, agentstate.Idle, mergeIt)
}

func TestAQuestionOutlivesTheCore(t *testing.T) {
	o := restoreOptions(t)
	first := New(o)
	id := create(t, first, kindAgent, t.TempDir()).ID
	answered := create(t, first, kindAgent, t.TempDir()).ID
	for _, id := range []string{id, answered} {
		report(t, first, id, agentstate.Report{Event: agentstate.Started})
		report(t, first, id, restsWith["a question"])
	}
	report(t, first, answered, agentstate.Report{Event: agentstate.Prompted})
	asked := shownOf(t, first, id).Since
	first.Shutdown()

	next := New(o)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	shows(t, next, id, agentstate.Waiting, agentstate.Starting, mergeIt)
	if got := shownOf(t, next, id).Since; !got.Equal(asked) {
		t.Errorf("the question is shown since %s, want %s", got, asked)
	}
	report(t, next, id, agentstate.Report{Event: agentstate.Started})
	shows(t, next, id, agentstate.Waiting, agentstate.Idle, mergeIt)
	shows(t, next, answered, agentstate.Starting, agentstate.Starting, "")
}

// TestASavedListHasNoOtherTextOfTheAgent: its last text may be long and is
// nobody's business; the question alone is kept.
func TestASavedListHasNoOtherTextOfTheAgent(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Finished, Text: "The key is under the mat.\n\n" + mergeIt})
	saved := readFile(t, h.opts.StateFile)
	if !strings.Contains(saved, mergeIt) || strings.Contains(saved, "under the mat") {
		t.Errorf("the saved list:\n%s", saved)
	}
}

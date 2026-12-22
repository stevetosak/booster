package ptyhost

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// fastTiming makes the tests quick; a long grace keeps a prompt that is not
// taken from being followed by the next one.
var fastTiming = deliveryTiming{poll: 5 * time.Millisecond, quiet: 50 * time.Millisecond, grace: time.Minute, mainBack: time.Minute}

// deliveryHost starts a host whose test agent echoes what is typed into it,
// and returns the agent's session with an attachment to its output.
func deliveryHost(t *testing.T, timing deliveryTiming) (*Host, string, session.Attachment) {
	t.Helper()
	o := restoreOptions(t)
	o.timing = timing
	h := New(o)
	t.Cleanup(h.Shutdown)
	id := create(t, h, kindAgent, t.TempDir()).ID
	a := waitSnapshot(t, h, id, "args:")
	t.Cleanup(a.Detach)
	return h, id, a
}

func send(t *testing.T, h *Host, id, text string) session.Delivery {
	t.Helper()
	d, err := h.Prompt(id, session.Prompt{Text: text, Submit: true, WhenIdle: true})
	if err != nil {
		t.Fatal(err)
	}
	return d
}

// notTyped checks that text does not reach the program within a while.
func notTyped(t *testing.T, a session.Attachment, text string, why string) {
	t.Helper()
	timeout := time.After(300 * time.Millisecond)
	var got strings.Builder
	for {
		select {
		case chunk := <-a.Output():
			got.Write(chunk)
			if strings.Contains(got.String(), text) {
				t.Fatalf("%q was typed %s", text, why)
			}
		case <-timeout:
			return
		}
	}
}

func TestPromptToAnIdleAgentIsTypedAtOnce(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Started})
	time.Sleep(2 * fastTiming.quiet)
	if d := send(t, h, id, "hello"); d.Queued {
		t.Fatal("a prompt to a quiet idle agent was queued")
	}
	readUntil(t, a, "hello")
}

func TestPromptWaitsForTheTurnToEnd(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	if d := send(t, h, id, "next"); !d.Queued {
		t.Fatal("a prompt to a working agent was not queued")
	}
	notTyped(t, a, "next", "while the agent works")
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	readUntil(t, a, "next")
}

// TestPromptNeverAnswersAQuestion: typed into a permission question, a prompt's
// Enter would answer it.
func TestPromptNeverAnswersAQuestion(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	report(t, h, id, agentstate.Report{Event: agentstate.Asked, Detail: "Bash"})
	send(t, h, id, "later")
	notTyped(t, a, "later", "while the agent asks")
	report(t, h, id, agentstate.Report{Event: agentstate.Answered})
	notTyped(t, a, "later", "while the turn goes on")
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	readUntil(t, a, "later")
}

// TestPromptWaitsForQuiet: an agent that just became idle may be about to ask,
// or a new one may not read its input yet.
func TestPromptWaitsForQuiet(t *testing.T) {
	slow := fastTiming
	slow.quiet = 400 * time.Millisecond
	h, id, a := deliveryHost(t, slow)
	report(t, h, id, agentstate.Report{Event: agentstate.Started})
	if d := send(t, h, id, "soon"); !d.Queued {
		t.Fatal("a prompt to an agent that just started was not queued")
	}
	notTyped(t, a, "soon", "before the agent was quiet")
	readUntil(t, a, "soon")
}

// TestOnePromptPerTurn: the second waiting prompt follows only once the agent
// took the first, also where the state stays idle, as after /clear.
func TestOnePromptPerTurn(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	send(t, h, id, "first")
	send(t, h, id, "second")
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	readUntil(t, a, "first")
	notTyped(t, a, "second", "before the agent took the first")
	report(t, h, id, agentstate.Report{Event: agentstate.Started}) // /clear: idle before and after
	readUntil(t, a, "second")
}

func TestUntakenPromptIsFollowedAfterTheGrace(t *testing.T) {
	short := fastTiming
	short.grace = 300 * time.Millisecond
	h, id, a := deliveryHost(t, short)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	send(t, h, id, "first")
	send(t, h, id, "second")
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	readUntil(t, a, "first")
	readUntil(t, a, "second")
}

func TestPromptNowIsTypedWhileTheAgentWorks(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	d, err := h.Prompt(id, session.Prompt{Text: "steer", Submit: true})
	if err != nil || d.Queued {
		t.Fatalf("a prompt for now: %+v, %v", d, err)
	}
	readUntil(t, a, "steer")
}

func TestPromptToAShellIsTypedAtOnce(t *testing.T) {
	o := restoreOptions(t)
	o.timing = fastTiming
	h := New(o)
	defer h.Shutdown()
	id := create(t, h, kindShell, t.TempDir()).ID
	a := waitSnapshot(t, h, id, "shell")
	defer a.Detach()
	if d := send(t, h, id, "ls"); d.Queued {
		t.Fatal("a prompt to a shell was queued")
	}
	readUntil(t, a, "ls")
}

func TestQueueIsBounded(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	for range maxWaiting {
		send(t, h, id, "x")
	}
	if _, err := h.Prompt(id, session.Prompt{Text: "x", Submit: true, WhenIdle: true}); !errors.Is(err, session.ErrQueueFull) {
		t.Fatalf("prompt %d: %v, want %v", maxWaiting+1, err, session.ErrQueueFull)
	}
}

// TestWaitingPromptsEndWithTheProgram: OnEnd gets the prompts that the agent
// never got, so that the Operator can be told.
func TestWaitingPromptsEndWithTheProgram(t *testing.T) {
	o := restoreOptions(t)
	o.timing = fastTiming
	ended := make(chan session.Info, 1)
	o.OnEnd = func(i session.Info, _ bool) { ended <- i }
	h := New(o)
	t.Cleanup(h.Shutdown)
	id := create(t, h, kindAgent, t.TempDir()).ID
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	send(t, h, id, "an orphan\nof two lines")
	send(t, h, id, "another")
	if err := h.Close(id); err != nil {
		t.Fatal(err)
	}
	select {
	case i := <-ended:
		if w := i.Waiting; w == nil || w.Count != 2 || w.First != "an orphan of two lines" {
			t.Errorf("not delivered: %+v", w)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no OnEnd")
	}
}

func closeWhenIdle(t *testing.T, h *Host, id string) session.Delivery {
	t.Helper()
	d, err := h.CloseWhenIdle(id, nil)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

// endsWithin reports whether the session's program ends within d.
func endsWithin(t *testing.T, h *Host, id string, d time.Duration) bool {
	t.Helper()
	s, err := h.get(id)
	if err != nil {
		return true
	}
	select {
	case <-s.done:
		return true
	case <-time.After(d):
		return false
	}
}

// runsOn checks that the program does not end within a while; ends that it
// ends soon.
func runsOn(t *testing.T, h *Host, id string) bool {
	t.Helper()
	return !endsWithin(t, h, id, 300*time.Millisecond)
}

func ends(t *testing.T, h *Host, id string) bool {
	t.Helper()
	return endsWithin(t, h, id, 5*time.Second)
}

func TestCloseWhenIdleEndsAQuietAgentAtOnce(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Started})
	time.Sleep(2 * fastTiming.quiet)
	if d := closeWhenIdle(t, h, id); d.Queued {
		t.Fatal("the close of a quiet idle agent was queued")
	}
	if !ends(t, h, id) {
		t.Fatal("the program runs on after the close")
	}
}

// TestCloseWhenIdleWaitsForTheTurnToEnd: a session that closes itself from
// inside its turn ends only once the turn has ended.
func TestCloseWhenIdleWaitsForTheTurnToEnd(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	if d := closeWhenIdle(t, h, id); !d.Queued {
		t.Fatal("the close of a working agent was not queued")
	}
	if !runsOn(t, h, id) {
		t.Fatal("the program ended while its agent worked")
	}
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	if !ends(t, h, id) {
		t.Fatal("the program runs on after the turn ended")
	}
}

func TestCloseWhenIdleWaitsForBackgroundTasks(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	closeWhenIdle(t, h, id)
	report(t, h, id, agentstate.Report{Event: agentstate.Finished, Background: 1})
	if !runsOn(t, h, id) {
		t.Fatal("the program ended while a background task ran")
	}
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	if !ends(t, h, id) {
		t.Fatal("the program runs on after the background task ended")
	}
}

// TestCloseWhenIdleFollowsTheWaitingPrompts: a prompt that waits before the
// close is typed first, and the close waits for its turn to end.
func TestCloseWhenIdleFollowsTheWaitingPrompts(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	send(t, h, id, "last words")
	closeWhenIdle(t, h, id)
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	readUntil(t, a, "last words")
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	if !runsOn(t, h, id) {
		t.Fatal("the program ended in the turn of the prompt before the close")
	}
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	if !ends(t, h, id) {
		t.Fatal("the program runs on after the last turn ended")
	}
}

// TestAPromptCanTakeBackTheCloseThatWaits: one that keeps the session open is
// typed in place of the close; one after the close would end with the session.
func TestAPromptCanTakeBackTheCloseThatWaits(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	send(t, h, id, "first words")
	closeWhenIdle(t, h, id)
	if d, err := h.Prompt(id, session.Prompt{Text: "more to do", Submit: true, WhenIdle: true, KeepOpen: true}); err != nil || !d.Queued {
		t.Fatalf("the prompt: %+v, %v", d, err)
	}
	for _, words := range []string{"first words", "more to do"} {
		report(t, h, id, agentstate.Report{Event: agentstate.Finished})
		readUntil(t, a, words)
		report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	}
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	if !runsOn(t, h, id) {
		t.Fatal("the program ended by the close that was taken back")
	}
}

func TestCloseWhenIdleOfAShellIsAtOnce(t *testing.T) {
	o := restoreOptions(t)
	o.timing = fastTiming
	h := New(o)
	t.Cleanup(h.Shutdown)
	id := create(t, h, kindShell, t.TempDir()).ID
	waitSnapshot(t, h, id, "shell").Detach()
	if d := closeWhenIdle(t, h, id); d.Queued {
		t.Fatal("the close of a shell was queued")
	}
	if !ends(t, h, id) {
		t.Fatal("the shell runs on after the close")
	}
}

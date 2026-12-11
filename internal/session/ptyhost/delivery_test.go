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
var fastTiming = deliveryTiming{poll: 5 * time.Millisecond, quiet: 50 * time.Millisecond, grace: time.Minute}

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

// TestWaitingPromptsEndWithTheProgram: the delivery stops with the program and
// types nothing into a closed terminal.
func TestWaitingPromptsEndWithTheProgram(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	send(t, h, id, "orphan")
	s, err := h.get(id)
	if err != nil {
		t.Fatal(err)
	}
	if err := h.Close(id); err != nil {
		t.Fatal(err)
	}
	<-s.done
	deadline := time.Now().Add(time.Second)
	for {
		s.delivery.mu.Lock()
		left, polling := len(s.delivery.waiting), s.delivery.polling
		s.delivery.mu.Unlock()
		if left == 0 && !polling {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("%d prompt(s) still wait, polling %v", left, polling)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

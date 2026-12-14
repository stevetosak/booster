package ptyhost

import (
	"errors"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// work is what the agents of these tests finish.
var work = session.Finish{Task: "feat-cart", Text: "merged"}

// TestOnlyItsCloseFinishesASession: a session has finished its work when the
// close that says so ends it, and not when it ends another way, also while such
// a close waits.
func TestOnlyItsCloseFinishesASession(t *testing.T) {
	turn := func(t *testing.T, h *Host, id string, event agentstate.Event) {
		t.Helper()
		report(t, h, id, agentstate.Report{Event: event})
	}
	finish := func(t *testing.T, h *Host, id string, queued bool) {
		t.Helper()
		d, err := h.CloseWhenIdle(id, &session.Finish{Task: work.Task, Text: " merged\n"})
		if err != nil || d.Queued != queued {
			t.Fatalf("the close: %+v, %v", d, err)
		}
	}
	for _, c := range []struct {
		name string
		end  func(t *testing.T, h *Host, id string)
		want *session.Finish
	}{
		{"its close, at once", func(t *testing.T, h *Host, id string) {
			turn(t, h, id, agentstate.Started)
			time.Sleep(2 * fastTiming.quiet)
			finish(t, h, id, false)
		}, &work},
		{"its close, after the turn", func(t *testing.T, h *Host, id string) {
			turn(t, h, id, agentstate.Prompted)
			finish(t, h, id, true)
			turn(t, h, id, agentstate.Finished)
		}, &work},
		{"a close that says nothing", func(t *testing.T, h *Host, id string) {
			turn(t, h, id, agentstate.Prompted)
			closeWhenIdle(t, h, id)
			turn(t, h, id, agentstate.Finished)
		}, nil},
		{"the Operator, while its close waits", func(t *testing.T, h *Host, id string) {
			turn(t, h, id, agentstate.Prompted)
			finish(t, h, id, true)
			if err := h.Close(id); err != nil {
				t.Fatal(err)
			}
		}, nil},
		{"its program, while its close waits", func(t *testing.T, h *Host, id string) {
			turn(t, h, id, agentstate.Prompted)
			finish(t, h, id, true)
			if err := h.Write(id, []byte("\x04")); err != nil { // Ctrl-D ends cat
				t.Fatal(err)
			}
		}, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			ended := make(chan session.Info, 1)
			o := restoreOptions(t)
			o.timing = fastTiming
			o.OnEnd = func(info session.Info, _ bool) { ended <- info }
			h := New(o)
			t.Cleanup(h.Shutdown)
			id := create(t, h, kindAgent, t.TempDir()).ID
			waitSnapshot(t, h, id, "args:").Detach()
			c.end(t, h, id)
			select {
			case info := <-ended:
				if got := info.Finished; (got == nil) != (c.want == nil) || got != nil && *got != *c.want {
					t.Errorf("finished: %+v, want %+v", got, c.want)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("no OnEnd")
			}
		})
	}
}

// TestTheNextCoreHasNoFinishThatWaited: the agent's turn was cut off, so the
// session starts again and is like the others.
func TestTheNextCoreHasNoFinishThatWaited(t *testing.T) {
	o := restoreOptions(t)
	o.timing = fastTiming
	h := New(o)
	id := create(t, h, kindAgent, t.TempDir()).ID
	waitSnapshot(t, h, id, "args:").Detach()
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	if _, err := h.CloseWhenIdle(id, &work); err != nil {
		t.Fatal(err)
	}
	h.Shutdown()
	ended := make(chan session.Info, 1)
	o.OnEnd = func(info session.Info, _ bool) { ended <- info }
	next := New(o)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); len(errs) > 0 {
		t.Fatal(errs)
	}
	waitSnapshot(t, next, id, "args:").Detach()
	report(t, next, id, agentstate.Report{Event: agentstate.Started})
	if !runsOn(t, next, id) {
		t.Fatal("the next core closed the session")
	}
	closeWhenIdle(t, next, id)
	select {
	case info := <-ended:
		if info.Finished != nil {
			t.Errorf("finished: %+v", info.Finished)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no OnEnd")
	}
}

func TestABadFinishClosesNothing(t *testing.T) {
	h, id, _ := deliveryHost(t, fastTiming)
	shell := create(t, h, kindShell, t.TempDir()).ID
	for _, c := range []struct {
		id string
		f  session.Finish
	}{{id, session.Finish{Task: "t"}}, {id, session.Finish{Text: "x"}}, {shell, work}} {
		if _, err := h.CloseWhenIdle(c.id, &c.f); !errors.Is(err, session.ErrBadFinish) {
			t.Errorf("%+v: %v", c.f, err)
		}
	}
	if len(h.List()) != 2 {
		t.Errorf("the sessions that live: %+v", h.List())
	}
}

// TestAnEndedSessionKeepsItsNames: an agent takes its title away when it ends.
// What is kept of the session has the last title that said something, and the
// agent's own id, which names its transcript.
func TestAnEndedSessionKeepsItsNames(t *testing.T) {
	ended := make(chan session.Info, 1)
	o := restoreOptions(t)
	o.Programs["titled"] = Program{Argv: []string{"bash", "-c", `printf '\033]0;✳ The cart\007'; read -r; printf '\033]0;✳ \007\033]0;\007'`, "titled"}, Start: []string{idArg}, Source: agentstate.Titles}
	o.OnEnd = func(info session.Info, _ bool) { ended <- info }
	h := New(o)
	t.Cleanup(h.Shutdown)
	s := create(t, h, "titled", t.TempDir())
	if s.Agent == "" {
		t.Fatal("the agent has no id of its own")
	}
	if err := h.Write(s.ID, []byte("\r")); err != nil {
		t.Fatal(err)
	}
	select {
	case info := <-ended:
		if info.Title != "The cart" || info.Agent != s.Agent {
			t.Errorf("title %q, agent %q; want %q and %q", info.Title, info.Agent, "The cart", s.Agent)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the session did not end")
	}
}

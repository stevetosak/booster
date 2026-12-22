package ptyhost

import (
	"sync"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

const ctrlC = "\x03"

func (r *rig) worksAs(role string) session.Info {
	r.t.Helper()
	spec := session.Spec{Kind: kindAgent, Dir: r.t.TempDir(), Size: testSize, KalfaRole: role, StartedBy: "starter"}
	if role != "" {
		spec.KalfaAgent = "harbour"
	}
	info, err := r.h.Create(spec)
	if err != nil {
		r.t.Fatal(err)
	}
	r.shows(info.ID, "args:start "+info.Agent)
	return info
}

func (r *rig) talksAs(role string) session.Info {
	r.t.Helper()
	info := r.worksAs(role)
	r.says(info, agentstate.Started, agentstate.Prompted, agentstate.Finished)
	return info
}

func (r *rig) types(id, keys string) {
	r.t.Helper()
	if err := r.h.Write(id, []byte(keys)); err != nil {
		r.t.Fatal(err)
	}
}

func (r *rig) stops(id string) session.Info {
	r.t.Helper()
	eventually(r.t, id+" ended and keeps its place", func() bool { return infoOf(r.t, r.h, id).Stopped != nil })
	return infoOf(r.t, r.h, id)
}

func (r *rig) leaves(id string) session.Info {
	r.t.Helper()
	select {
	case info := <-r.ended:
		if info.ID != id {
			r.t.Fatalf("%s left, want %s", info.ID, id)
		}
		return info
	case <-time.After(5 * time.Second):
		r.t.Fatalf("%s did not leave", id)
		return session.Info{}
	}
}

func TestWhichSessionsKeepTheirPlace(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		role   string
		silent bool
		closed bool
		keys   string
		stays  bool
	}{
		"a worker by Ctrl+C":                        {role: kalfa.RoleWorker, keys: ctrlC, stays: true},
		"a worker by /exit":                         {role: kalfa.RoleWorker, keys: "/exit\r", stays: true},
		"a worker by /exit, its Task closed":        {role: kalfa.RoleWorker, closed: true, keys: "/exit\r"},
		"a worker by Ctrl+C, its Task closed":       {role: kalfa.RoleWorker, closed: true, keys: ctrlC, stays: true},
		"a worker with no prompt yet":               {role: kalfa.RoleWorker, silent: true, keys: ctrlC},
		"an orchestrator that crashed":              {role: kalfa.RoleOrchestrator, keys: "crash\r", stays: true},
		"the Operator's own by Ctrl+C":              {keys: ctrlC, stays: true},
		"the Operator's own by /exit":               {keys: "/exit\r"},
		"the Operator's own that crashed":           {keys: "crash\r", stays: true},
		"a main session that ran only for a moment": {role: kalfa.RoleMain, keys: "/exit\r", stays: true},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			r := newRig(t)
			r.h.opts.TaskClosed = func(session.Info) bool { return c.closed }
			info := r.worksAs(c.role)
			if !c.silent {
				r.says(info, agentstate.Started, agentstate.Prompted, agentstate.Finished)
			}
			r.types(info.ID, c.keys)
			if !c.stays {
				r.leaves(info.ID)
				return
			}
			got := r.stops(info.ID)
			if got.Status.State != agentstate.Waiting || got.Stopped.Why != "" || time.Since(got.Stopped.At) > time.Minute {
				t.Errorf("after its end: %+v, %+v", got.Status, got.Stopped)
			}
			if saved := savedIDs(t, r.opts.StateFile); len(saved) != 1 || len(r.ended) != 0 {
				t.Errorf("saved %v, told of %d ends", saved, len(r.ended))
			}
		})
	}
}

func TestEnterBringsASessionBackInItsConversation(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	was := r.talksAs(kalfa.RoleWorker)
	r.types(was.ID, ctrlC)
	r.stops(was.ID)
	if _, err := r.h.Prompt(was.ID, session.Prompt{Text: "the next one", Submit: true, WhenIdle: true}); err != nil {
		t.Fatal(err)
	}
	r.types(was.ID, "\r")
	r.resumedOn(was, "1.0")
	r.says(was, agentstate.Started, agentstate.Finished)
	r.shows(was.ID, "got:the next one")
	got := infoOf(t, r.h, was.ID)
	if got.Stopped != nil || got.Agent != was.Agent || got.KalfaAgent != "harbour" || got.KalfaRole != kalfa.RoleWorker || got.StartedBy != "starter" || !got.Started.Equal(was.Started) {
		t.Errorf("it came back as %+v, it was %+v", got, was)
	}
}

func TestTheNextCoreBringsAnEndedSessionBack(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	was := r.talksAs(kalfa.RoleWorker)
	r.types(was.ID, ctrlC)
	r.stops(was.ID)
	r.h.Shutdown()
	r.h = New(r.opts)
	t.Cleanup(r.h.Shutdown)
	if _, errs := r.h.Restore(); len(errs) > 0 {
		t.Fatal(errs)
	}
	r.resumedOn(was, "1.0")
	if got := infoOf(t, r.h, was.ID); got.Stopped != nil {
		t.Errorf("after the restart: %+v", got.Stopped)
	}
}

func TestTheLastChangeComesAfterTheEndIsKept(t *testing.T) {
	t.Parallel()
	for name, ends := range map[string]func(*rig, string){
		"while it runs":           func(*rig, string) {},
		"after its program ended": func(r *rig, id string) { r.types(id, ctrlC); r.stops(id) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			var mu sync.Mutex
			var told []string
			tell := func(what string) {
				mu.Lock()
				defer mu.Unlock()
				told = append(told, what)
			}
			r := newRig(t)
			r.h.Shutdown()
			end := r.opts.OnEnd
			r.opts.OnEnd = func(info session.Info, closed bool) { tell("end"); end(info, closed) }
			r.opts.OnChange = func() { tell("change") }
			r.h = New(r.opts)
			t.Cleanup(r.h.Shutdown)
			was := r.talksAs(kalfa.RoleWorker)
			ends(r, was.ID)
			if err := r.h.Close(was.ID); err != nil {
				t.Fatal(err)
			}
			r.leaves(was.ID)
			for until := time.Now().Add(5 * time.Second); ; time.Sleep(time.Millisecond) {
				mu.Lock()
				last := told[len(told)-1]
				mu.Unlock()
				if last == "change" {
					return
				}
				if time.Now().After(until) {
					t.Fatalf("the last word is %q of %v", last, told)
				}
			}
		})
	}
}

func TestAnEndedSessionIsClosed(t *testing.T) {
	t.Parallel()
	work := &session.Finish{Task: "cart", Text: "cart merged"}
	for name, c := range map[string]struct {
		end      func(*Host, string) error
		finished bool
	}{
		"by the Operator": {(*Host).Close, false},
		"as finished work": {func(h *Host, id string) error {
			d, err := h.CloseWhenIdle(id, work)
			if d.Queued {
				t.Error("the close waits")
			}
			return err
		}, true},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			r := newRig(t)
			was := r.talksAs(kalfa.RoleWorker)
			r.types(was.ID, ctrlC)
			at := r.stops(was.ID).Stopped.At
			if err := c.end(r.h, was.ID); err != nil {
				t.Fatal(err)
			}
			if got := r.leaves(was.ID); got.Stopped == nil || !got.Stopped.At.Equal(at) || (got.Finished != nil) != c.finished {
				t.Errorf("it left as %+v", got)
			}
			if saved := savedIDs(t, r.opts.StateFile); len(saved) != 0 {
				t.Errorf("saved %v", saved)
			}
		})
	}
}

func TestASessionWithACloseThatWaitsKeepsNoPlace(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	was := r.talksAs(kalfa.RoleWorker)
	r.says(was, agentstate.Prompted)
	if d, err := r.h.CloseWhenIdle(was.ID, &session.Finish{Task: "cart", Text: "cart merged"}); err != nil || !d.Queued {
		t.Fatalf("the close: %+v, %v", d, err)
	}
	r.types(was.ID, ctrlC)
	if got := r.leaves(was.ID); got.Stopped != nil || got.Finished != nil {
		t.Errorf("it left as %+v", got)
	}
}

func TestAMainSessionComesBackByItself(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	r.h.opts.timing.mainBack = 0
	was := r.talksAs(kalfa.RoleMain)
	r.types(was.ID, ctrlC)
	r.resumedOn(was, "1.0")
	if got := infoOf(t, r.h, was.ID); got.Stopped != nil || len(r.h.DueMains()) != 0 || len(r.ended) != 0 {
		t.Errorf("after its end: %+v", got)
	}
}

func TestASessionThatLeftComesBack(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	was := r.talksAs(kalfa.RoleWorker)
	if err := r.h.Close(was.ID); err != nil {
		t.Fatal(err)
	}
	left := r.leaves(was.ID)
	left.Size = session.Size{}
	var both sync.WaitGroup
	for range 2 {
		both.Go(func() {
			if info, err := r.h.BringBack(left); err != nil || info.ID != was.ID {
				t.Errorf("it came back as %+v, %v", info, err)
			}
		})
	}
	both.Wait()
	r.resumedOn(was, "1.0")
	if got := infoOf(t, r.h, was.ID); len(r.h.List()) != 1 || got.Agent != was.Agent || got.KalfaRole != kalfa.RoleWorker || got.StartedBy != "starter" || got.Size != defaultSize {
		t.Errorf("it came back as %+v", got)
	}
	if err := r.h.Close(was.ID); err != nil {
		t.Fatal(err)
	}
	r.leaves(was.ID)

	r.install("forgets")
	if _, err := r.h.BringBack(left); err != nil {
		t.Fatal(err)
	}
	if got := r.stops(was.ID); got.Stopped.Why != "exit status 5" {
		t.Errorf("with its conversation gone: %+v", got.Stopped)
	}
	if _, err := r.h.BringBack(session.Info{ID: "old", Kind: kindAgent, Dir: t.TempDir()}); err == nil {
		t.Error("one with no conversation came back")
	}
}

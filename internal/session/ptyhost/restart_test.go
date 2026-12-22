package ptyhost

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

const (
	harnessScript = `
version=$(cat "$HARNESS_VERSION")
[ "$version" = broken ] && { echo "cannot run"; exit 4; }
[ "$version" = forgets ] && [ "$1" = resume ] && { echo "no conversation"; exit 5; }
trap 'sleep 0.3; exit 0' HUP
trap 'exit 0' INT
printf 'args:%s on %s\n' "$*" "$version"
while :; do IFS= read -r line && printf 'got:%s\n' "$line"; [ "$line" = /exit ] && exit 0; [ "$line" = crash ] && exit 3; done`
	kindOther = session.Kind("other")
	kindThird = session.Kind("third")
)

type rig struct {
	t       *testing.T
	h       *Host
	opts    Options
	version string
	ended   chan session.Info
}

func newRig(t *testing.T) *rig {
	t.Helper()
	r := &rig{t: t, version: filepath.Join(t.TempDir(), "version"), ended: make(chan session.Info, 8)}
	r.install("1.0")
	o := restoreOptions(t)
	o.timing = fastTiming
	harness := Program{Argv: []string{"bash", "-c", harnessScript, "harness"}, Start: []string{"start", idArg}, Resume: []string{"resume", idArg}, Env: []string{"HARNESS_VERSION=" + r.version}}
	o.Programs[kindAgent], o.Programs[kindOther], o.Programs[kindThird] = harness, harness, harness
	o.OnEnd = func(info session.Info, _ bool) { r.ended <- info }
	r.opts, r.h = o, New(o)
	t.Cleanup(r.h.Shutdown)
	return r
}

func (r *rig) install(version string) {
	r.t.Helper()
	if err := os.WriteFile(r.version, []byte(version), 0o600); err != nil {
		r.t.Fatal(err)
	}
}

func (r *rig) agent(kind session.Kind) session.Info {
	r.t.Helper()
	info := create(r.t, r.h, kind, r.t.TempDir())
	r.shows(info.ID, "args:start "+info.Agent+" on 1.0")
	return info
}

func (r *rig) talked(kind session.Kind) session.Info {
	r.t.Helper()
	info := r.agent(kind)
	r.says(info, agentstate.Started, agentstate.Prompted, agentstate.Finished)
	return info
}

func (r *rig) says(info session.Info, events ...agentstate.Event) {
	r.t.Helper()
	for _, e := range events {
		report(r.t, r.h, info.ID, agentstate.Report{Event: e, Agent: info.Agent})
	}
}

func (r *rig) shows(id, want string) {
	r.t.Helper()
	eventually(r.t, id+" shows "+want, func() bool {
		a, err := r.h.Attach(id)
		if err != nil {
			return false
		}
		defer a.Detach()
		return strings.Contains(string(a.Snapshot()), want)
	})
}

func (r *rig) resumedOn(info session.Info, version string) {
	r.t.Helper()
	r.shows(info.ID, "args:resume "+info.Agent+" on "+version)
}

func (r *rig) holds(info session.Info, want session.WaitReason) {
	r.t.Helper()
	eventually(r.t, "the restart waits: "+string(want), func() bool { return infoOf(r.t, r.h, info.ID).Restart == want })
}

func (r *rig) staysOn(info session.Info, want string) {
	r.t.Helper()
	time.Sleep(200 * time.Millisecond)
	r.shows(info.ID, want)
}

func TestARestartKeepsTheSessionAndTakesTheNewHarness(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	a, b, shell := r.talked(kindAgent), r.talked(kindAgent), create(t, r.h, kindShell, t.TempDir())
	if err := r.h.Rename(a.ID, "cart"); err != nil {
		t.Fatal(err)
	}
	r.install("2.0")
	r.h.RestartAgents(false)
	eventually(t, "one of them restarts first", func() bool {
		return infoOf(t, r.h, a.ID).Restart == "" || infoOf(t, r.h, b.ID).Restart == ""
	})
	first, second := a, b
	if infoOf(t, r.h, a.ID).Restart != "" {
		first, second = b, a
	}
	r.resumedOn(first, "2.0")
	r.holds(second, session.WaitTrial)
	r.staysOn(second, "on 1.0")
	r.says(first, agentstate.Started)
	r.resumedOn(second, "2.0")
	if got := infoOf(t, r.h, a.ID); got.Name != "cart" || got.Agent != a.Agent || !got.Started.Equal(a.Started) || got.Dir != a.Dir {
		t.Errorf("after the restart %+v, before it %+v", got, a)
	}
	if snap := screenText(t, r.h, shell.ID); strings.Contains(snap, "started again") {
		t.Errorf("the shell started again: %q", snap)
	}
	if len(r.ended) > 0 {
		t.Errorf("told that %+v ended", <-r.ended)
	}
	if got := savedIDs(t, r.opts.StateFile); len(got) != 3 {
		t.Errorf("saved %v", got)
	}
}

func TestARestartWaitsForWhatItWouldEnd(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		does  []agentstate.Report
		holds session.WaitReason
		then  []agentstate.Report
	}{
		"a turn":       {[]agentstate.Report{{Event: agentstate.Prompted}}, session.WaitTurn, []agentstate.Report{{Event: agentstate.Finished}}},
		"a question":   {[]agentstate.Report{{Event: agentstate.Prompted}, {Event: agentstate.Asked}}, session.WaitQuestion, []agentstate.Report{{Event: agentstate.Answered}, {Event: agentstate.Finished}}},
		"a background": {[]agentstate.Report{{Event: agentstate.Prompted}, {Event: agentstate.Finished, Background: 1}}, session.WaitBackground, []agentstate.Report{{Event: agentstate.Prompted, Woken: true}, {Event: agentstate.Finished}}},
		"a wakeup":     {[]agentstate.Report{{Event: agentstate.Prompted}, {Event: agentstate.Finished, Wakeups: 1}}, session.WaitWakeup, []agentstate.Report{{Event: agentstate.Prompted, Untyped: true}, {Event: agentstate.Finished}}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			r := newRig(t)
			waits, forced := r.talked(kindAgent), r.talked(kindOther)
			for _, e := range c.does {
				report(t, r.h, waits.ID, e)
				report(t, r.h, forced.ID, e)
			}
			r.install("2.0")
			r.h.RestartAgents(false)
			r.holds(waits, c.holds)
			r.staysOn(waits, "on 1.0")
			for _, e := range c.then {
				report(t, r.h, waits.ID, e)
			}
			r.resumedOn(waits, "2.0")
			r.holds(forced, c.holds)
			r.h.RestartAgents(true)
			r.resumedOn(forced, "2.0")
			r.staysOn(waits, "on 2.0")
		})
	}
}

func TestARestartWaitsForUnsentText(t *testing.T) {
	t.Parallel()
	d := newDesk(t, kindBoxed)
	d.keys("half a thought")
	d.shows("half a thought")
	d.h.RestartAgents(false)
	eventually(t, "the draft holds the restart", func() bool { return infoOf(t, d.h, d.id).Restart == session.WaitDraft })
	time.Sleep(200 * time.Millisecond)
	d.shows("half a thought")
	d.h.KeepAgents()
	if got := infoOf(t, d.h, d.id).Restart; got != "" {
		t.Errorf("after KeepAgents the restart waits: %q", got)
	}
}

func TestPromptsOutliveARestart(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	a := r.talked(kindAgent)
	r.says(a, agentstate.Prompted)
	send(t, r.h, a.ID, "before")
	r.install("2.0")
	r.h.RestartAgents(true)
	eventually(t, "the restart began", func() bool { return infoOf(t, r.h, a.ID).Restart == "" })
	send(t, r.h, a.ID, "after")
	if d := closeWhenIdle(t, r.h, a.ID); !d.Queued {
		t.Error("the close did not wait")
	}
	r.resumedOn(a, "2.0")
	if got := infoOf(t, r.h, a.ID).Waiting; got == nil || got.Count != 2 || got.First != "before" {
		t.Fatalf("waiting after the restart: %+v", got)
	}
	r.says(a, agentstate.Started)
	r.shows(a.ID, "got:before")
	r.says(a, agentstate.Prompted, agentstate.Finished)
	r.shows(a.ID, "got:after")
	if len(r.ended) > 0 {
		t.Fatal("it ended before its prompts were done")
	}
	r.says(a, agentstate.Prompted, agentstate.Finished)
	eventually(t, "the close that waited ends it", func() bool { _, err := r.h.get(a.ID); return errors.Is(err, session.ErrNoSession) })
}

func TestABrokenHarnessStopsAtTheFirstSession(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	all := []session.Info{r.talked(kindAgent), r.talked(kindAgent), r.talked(kindAgent)}
	r.install("broken")
	r.h.RestartAgents(false)
	var down session.Info
	eventually(t, "one is down and no restart is due", func() bool {
		n := 0
		for _, s := range all {
			got := infoOf(t, r.h, s.ID)
			if got.Restart != "" {
				return false
			}
			if got.Status.State == agentstate.Waiting {
				down = got
				n++
			}
		}
		return n == 1
	})
	if !strings.Contains(down.Status.Detail, "2 other sessions was called off") {
		t.Errorf("it says %q", down.Status.Detail)
	}
	r.shows(down.ID, "cannot run")
	r.shows(down.ID, "did not start again (exit status 4)")
	for _, s := range all {
		if s.ID != down.ID {
			r.staysOn(s, "on 1.0")
		}
	}
	if d := send(t, r.h, down.ID, "go on"); !d.Queued {
		t.Error("a prompt to a session that is down did not wait")
	}
	if _, err := r.h.Prompt(down.ID, session.Prompt{Text: "now", Submit: true}); !errors.Is(err, session.ErrNoInput) {
		t.Errorf("a prompt now to a session that is down: %v", err)
	}
	if err := r.h.Resize(down.ID, session.Size{Cols: 90, Rows: 12}); err != nil {
		t.Errorf("resize: %v", err)
	}
	r.install("2.0")
	write(t, r.h, down.ID, "x")
	r.staysOn(down, "did not start again")
	write(t, r.h, down.ID, "\r")
	r.resumedOn(down, "2.0")
	r.says(down, agentstate.Started)
	r.shows(down.ID, "got:go on")
	if len(r.ended) > 0 {
		t.Errorf("told that %+v ended", <-r.ended)
	}
}

func TestOnlyASessionWithNoConversationStartsNew(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	talked, fresh, cleared := r.talked(kindAgent), r.agent(kindOther), r.talked(kindThird)
	r.says(fresh, agentstate.Started)
	const next = "11111111-2222-4333-8444-555555555555"
	report(t, r.h, cleared.ID, agentstate.Report{Event: agentstate.Started, Agent: next})
	r.install("forgets")
	r.h.RestartAgents(false)
	r.shows(talked.ID, "no conversation")
	eventually(t, "the one that talked is down", func() bool { return infoOf(t, r.h, talked.ID).Status.State == agentstate.Waiting })
	r.shows(fresh.ID, "args:start "+fresh.Agent+" on forgets")
	r.shows(cleared.ID, "args:start "+next+" on forgets")
}

func TestASessionThatIsDownCanBeClosedOrGoToTheNextCore(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	closed, kept := r.talked(kindAgent), r.talked(kindOther)
	r.install("broken")
	r.h.RestartAgents(false)
	for _, s := range []session.Info{closed, kept} {
		r.shows(s.ID, "did not start again")
	}
	if err := r.h.Close(closed.ID); err != nil {
		t.Fatal(err)
	}
	if info := <-r.ended; info.ID != closed.ID {
		t.Errorf("told that %s ended, want %s", info.ID, closed.ID)
	}
	r.h.Shutdown()
	if got := savedIDs(t, r.opts.StateFile); len(got) != 1 || got[0] != kept.ID {
		t.Fatalf("saved %v, want only %s", got, kept.ID)
	}
	r.install("2.0")
	r.h = New(r.opts)
	t.Cleanup(r.h.Shutdown)
	if _, errs := r.h.Restore(); len(errs) > 0 {
		t.Fatal(errs)
	}
	r.resumedOn(kept, "2.0")
}

func TestAMissingHarnessEndsNothing(t *testing.T) {
	t.Parallel()
	r := newRig(t)
	a := r.talked(kindAgent)
	gone := r.opts.Programs[kindAgent]
	gone.Argv = append([]string{filepath.Join(t.TempDir(), "gone")}, gone.Argv[1:]...)
	r.h.opts.Programs[kindAgent] = gone
	r.h.RestartAgents(true)
	r.holds(a, session.WaitProgram)
	r.staysOn(a, "on 1.0")
}

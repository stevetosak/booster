package ptyhost

import (
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/session"
)

func stateOf(t *testing.T, h *Host, id string) agentstate.State {
	t.Helper()
	for _, s := range h.List() {
		if s.ID == id && s.Status != nil {
			return s.Status.State
		}
	}
	return ""
}

func report(t *testing.T, h *Host, id string, r agentstate.Report) {
	t.Helper()
	if err := h.Report(id, r); err != nil {
		t.Fatal(err)
	}
}

func TestReports(t *testing.T) {
	o := restoreOptions(t)
	h := New(o)
	defer h.Shutdown()
	agent := create(t, h, kindAgent, t.TempDir())
	shell := create(t, h, kindShell, t.TempDir())
	if agent.Status == nil || agent.Status.State != agentstate.Starting || shell.Status != nil {
		t.Fatalf("at the start: agent %+v, shell %+v", agent.Status, shell.Status)
	}
	report(t, h, agent.ID, agentstate.Report{Event: agentstate.Prompted})
	if got := stateOf(t, h, agent.ID); got != agentstate.Working {
		t.Errorf("after a prompt: %s", got)
	}
	for id, r := range map[string]agentstate.Report{
		"none":   {Event: agentstate.Prompted},
		shell.ID: {Event: agentstate.Prompted},
		agent.ID: {Event: agentstate.Started, Agent: "--bad"},
	} {
		want := session.ErrBadReport
		if id == "none" {
			want = session.ErrNoSession
		}
		if err := h.Report(id, r); !errors.Is(err, want) {
			t.Errorf("Report(%s, %+v): %v, want %v", id, r, err, want)
		}
	}
	if got := stateOf(t, h, agent.ID); got != agentstate.Working {
		t.Errorf("a refused report changed the state to %s", got)
	}
}

// TestOnPrompt: a prompt that began a turn is told, once the state has it; the
// end of a background task, a new conversation and a refused report are not.
func TestOnPrompt(t *testing.T) {
	var told []string
	o := restoreOptions(t)
	var h *Host
	o.OnPrompt = func(id string) { told = append(told, id+" "+string(stateOf(t, h, id))) }
	h = New(o)
	defer h.Shutdown()
	agent := create(t, h, kindAgent, t.TempDir())
	shell := create(t, h, kindShell, t.TempDir())
	for _, r := range []agentstate.Report{
		{Event: agentstate.Started, Agent: agent.Agent}, {Event: agentstate.Prompted, Woken: true},
		{Event: agentstate.Asked}, {Event: agentstate.Answered}, {Event: agentstate.Finished},
	} {
		report(t, h, agent.ID, r)
	}
	if err := h.Report(shell.ID, agentstate.Report{Event: agentstate.Prompted}); err == nil {
		t.Error("a shell took a prompt")
	}
	if len(told) != 0 {
		t.Errorf("told %q with no prompt", told)
	}
	report(t, h, agent.ID, agentstate.Report{Event: agentstate.Prompted})
	if want := agent.ID + " " + string(agentstate.Working); len(told) != 1 || told[0] != want {
		t.Errorf("told %q, want %q", told, want)
	}
}

// TestNewAgentIDIsResumed: after /clear the agent has another session id; the
// next core resumes that one.
func TestNewAgentIDIsResumed(t *testing.T) {
	o := restoreOptions(t)
	h := New(o)
	agent := create(t, h, kindAgent, t.TempDir())
	const cleared = "11111111-2222-4333-8444-555555555555"
	report(t, h, agent.ID, agentstate.Report{Event: agentstate.Started, Agent: agent.Agent})
	report(t, h, agent.ID, agentstate.Report{Event: agentstate.Started, Agent: cleared})
	if err := h.Report(agent.ID, agentstate.Report{Event: agentstate.Started, Agent: "--bad"}); err == nil {
		t.Error("a bad id is let through")
	}
	report(t, h, agent.ID, agentstate.Report{Event: agentstate.Prompted}) // names no id
	var f stateFile
	if _, err := jsonfile.Read(o.StateFile, &f); err != nil || len(f.Sessions) != 1 || f.Sessions[0].Agent != cleared {
		t.Fatalf("the saved list: %+v, %v", f, err)
	}
	h.Shutdown()

	h = New(o)
	defer h.Shutdown()
	started, errs := h.Restore()
	if len(errs) > 0 || len(started) != 1 || started[0].Agent != cleared {
		t.Fatalf("Restore: %+v, %v", started, errs)
	}
	eventually(t, "the resumed agent shows the new id", func() bool { return strings.Contains(screenText(t, h, agent.ID), "args:resume "+cleared) })
	if got := stateOf(t, h, agent.ID); got != agentstate.Starting {
		t.Errorf("the state after a restart: %s", got)
	}
}

// TestTitlesAndEsc: a program whose titles count, as Claude Code's.
func TestTitlesAndEsc(t *testing.T) {
	const titled = session.Kind("titled")
	o := restoreOptions(t)
	o.Programs[titled] = Program{
		Argv:   []string{"bash", "-c", `stty -echo -icanon; printf '\033]0;✳ x\007'; while IFS= read -r -n1 c; do case "$c" in w) printf '\033]0;◐ x\007';; s) printf '\033]0;✳ x\007';; esac; done`, "titled"},
		Start:  []string{idArg},
		Source: agentstate.Titles,
	}
	h := New(o)
	defer h.Shutdown()
	id := create(t, h, titled, t.TempDir()).ID
	plain := create(t, h, kindAgent, t.TempDir()).ID // its titles and Esc do not count
	in := func(id, s string) {
		t.Helper()
		if err := h.Write(id, []byte(s)); err != nil {
			t.Fatal(err)
		}
	}
	wait := func(what string, want agentstate.State) {
		t.Helper()
		eventually(t, what, func() bool { return stateOf(t, h, id) == want })
	}
	wait("idle at the still title", agentstate.Idle)
	in(id, "w")
	wait("working at the spinner", agentstate.Working)
	in(id, "s")
	wait("idle again", agentstate.Idle)
	report(t, h, id, agentstate.Report{Event: agentstate.Asked, Detail: "Bash"})
	wait("waiting", agentstate.Waiting)
	if _, err := h.Prompt(id, session.Prompt{Text: "\x1b"}); err != nil { // an Action is not the Operator's key
		t.Fatal(err)
	}
	if got := stateOf(t, h, id); got != agentstate.Waiting {
		t.Errorf("after an Action's text: %s", got)
	}
	in(id, "\x1b")
	if got := stateOf(t, h, id); got != agentstate.Idle {
		t.Errorf("after Esc: %s", got)
	}
	report(t, h, plain, agentstate.Report{Event: agentstate.Asked})
	in(plain, "\x1b")
	if got := stateOf(t, h, plain); got != agentstate.Waiting {
		t.Errorf("after Esc in an agent whose Esc does not count: %s", got)
	}
}

// TestProgramStatus: a program that says its state with OSC 7501, as pi does.
func TestProgramStatus(t *testing.T) {
	const status = session.Kind("status")
	o := restoreOptions(t)
	o.Programs[status] = Program{
		Argv:   []string{"bash", "-c", `stty -echo -icanon; echo "<$PI_PROGRAM_STATUS>"; while IFS= read -r -n1 c; do case "$c" in w) printf '\033]7501;state=working:app=pi\033\\';; b) printf '\033]7501;state=blocked:app=pi:msg=VGVhPw==\007';; d) printf '\033]7501;state=done:app=pi\033\\';; esac; echo "$c."; done`, "status"},
		Start:  []string{idArg},
		Env:    []string{"PI_PROGRAM_STATUS=1"},
		Source: agentstate.Programs,
	}
	o.Env = append(o.Env, "PI_PROGRAM_STATUS=0")
	h := New(o)
	defer h.Shutdown()
	id := create(t, h, status, t.TempDir()).ID
	plain := create(t, h, kindAgent, t.TempDir())
	eventually(t, "the program's own variable", func() bool { return strings.Contains(screenText(t, h, id), "<1>") })
	for _, step := range []struct {
		key  string
		want agentstate.State
	}{{"w", agentstate.Working}, {"b", agentstate.Waiting}, {"w", agentstate.Working}, {"d", agentstate.Idle}} {
		if err := h.Write(id, []byte(step.key)); err != nil {
			t.Fatal(err)
		}
		eventually(t, "after "+step.key, func() bool { return stateOf(t, h, id) == step.want })
	}
	eventually(t, "the screen goes on", func() bool { return strings.Contains(screenText(t, h, id), "d.") })
	if s := screenText(t, h, id); strings.Contains(s, "7501") || strings.Contains(s, "state=") {
		t.Errorf("the status reached the screen: %q", s)
	}
	if got := stateOf(t, h, plain.ID); got != agentstate.Starting {
		t.Errorf("another agent: %s", got)
	}
}

func TestSessionEnvironment(t *testing.T) {
	o := restoreOptions(t)
	o.Socket = "/run/booster/core.sock"
	o.Env = append(os.Environ(), "BOOSTER_SESSION_ID=outer", "BOOSTER_SOCKET=/outer", "BOOSTER_INSTANCE=outer")
	o.Programs[kindShell] = Program{Argv: []string{"bash", "-c", `printf '<%s|%s|%s>\n' "$BOOSTER_SESSION_ID" "$BOOSTER_SOCKET" "$BOOSTER_INSTANCE"; cat`}}
	h := New(o)
	defer h.Shutdown()
	id := create(t, h, kindShell, t.TempDir()).ID
	want := "<" + id + "|/run/booster/core.sock|>"
	eventually(t, want, func() bool { return strings.Contains(screenText(t, h, id), want) })
}

// screenText is what a client that attaches sees.
func screenText(t *testing.T, h *Host, id string) string {
	t.Helper()
	a, err := h.Attach(id)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Detach()
	return string(a.Snapshot())
}

// TestOnEndTellsAClose: OnEnd says whether Close ended a session or its
// program ended by itself, and stays quiet during Shutdown.
func TestOnEndTellsAClose(t *testing.T) {
	type end struct {
		id     string
		closed bool
	}
	ends := make(chan end, 8)
	o := restoreOptions(t)
	o.OnEnd = func(info session.Info, closed bool) { ends <- end{info.ID, closed} }
	h := New(o)
	closing := create(t, h, kindAgent, t.TempDir())
	exiting := create(t, h, kindAgent, t.TempDir())
	staying := create(t, h, kindAgent, t.TempDir())
	waitSnapshot(t, h, exiting.ID, "args:").Detach()
	next := func() end {
		t.Helper()
		select {
		case e := <-ends:
			return e
		case <-time.After(5 * time.Second):
			t.Fatal("no OnEnd")
			return end{}
		}
	}
	if err := h.Close(closing.ID); err != nil {
		t.Fatal(err)
	}
	if e := next(); e != (end{closing.ID, true}) {
		t.Errorf("after Close: %+v", e)
	}
	if err := h.Write(exiting.ID, []byte("\x04")); err != nil { // Ctrl-D ends cat
		t.Fatal(err)
	}
	if e := next(); e != (end{exiting.ID, false}) {
		t.Errorf("after the program ended: %+v", e)
	}
	h.Shutdown()
	select {
	case e := <-ends:
		t.Errorf("OnEnd during Shutdown: %+v (%s stayed)", e, staying.ID)
	case <-time.After(300 * time.Millisecond):
	}
}

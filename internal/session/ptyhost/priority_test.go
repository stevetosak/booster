package ptyhost

import (
	"os"
	"regexp"
	"strconv"
	"testing"

	"github.com/stevetosak/booster/internal/priority"
	"github.com/stevetosak/booster/internal/proctest"
	"github.com/stevetosak/booster/internal/session"
)

// TestPriority: an agent's program and what it starts yield the CPU, also after
// a resume; the Operator's shell and what runs in it do not.
func TestPriority(t *testing.T) {
	const script = `sleep 60 & printf 'child %s.' $!; wait`
	opts := Options{
		Programs: map[session.Kind]Program{
			kindAgent: {Argv: []string{"bash", "-c", script}, Start: []string{idArg}},
			kindShell: {Argv: []string{"bash", "-c", script}},
		},
		Env:       os.Environ(),
		StateFile: t.TempDir() + "/sessions.json",
	}
	normal := proctest.Nice(t, os.Getpid())
	lower := proctest.Lowered(normal, priority.Step)
	check := func(h *Host, id string, want int) {
		t.Helper()
		a := waitSnapshot(t, h, id, ".")
		defer a.Detach()
		child, err := strconv.Atoi(regexp.MustCompile(`child (\d+)\.`).FindStringSubmatch(string(a.Snapshot()))[1])
		if err != nil {
			t.Fatal(err)
		}
		s, err := h.get(id)
		if err != nil {
			t.Fatal(err)
		}
		for who, pid := range map[string]int{"program": s.cmd.Process.Pid, "child": child} {
			if got := proctest.Nice(t, pid); got != want {
				t.Errorf("the %s's %s has nice %d, want %d", s.info.Kind, who, got, want)
			}
		}
	}

	first := New(opts)
	agent, shell := create(t, first, kindAgent, t.TempDir()), create(t, first, kindShell, t.TempDir())
	check(first, agent.ID, lower)
	check(first, shell.ID, normal)
	first.Shutdown()

	next := New(opts)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); errs != nil {
		t.Fatal(errs)
	}
	check(next, agent.ID, lower)
}

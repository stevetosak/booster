package cli

import (
	"fmt"
	"os"
	"os/exec"
	"slices"
	"syscall"
	"testing"

	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// TestPrograms: what each agent gets so that the core knows its state.
func TestPrograms(t *testing.T) {
	got := programs(agents.Files{ClaudeSettings: "/s/claude.json", PiExtension: "/s/pi.ts"})
	for kind, want := range map[session.Kind]struct {
		argv, env, prompt []string
		source            agentstate.Source
	}{
		session.KindClaude: {argv: []string{"--settings", "/s/claude.json"}, prompt: []string{"{prompt}"}, source: agentstate.Titles},
		session.KindPi:     {argv: []string{"--extension", "/s/pi.ts"}, env: []string{"PI_PROGRAM_STATUS=1"}, prompt: []string{"--", "{prompt}"}, source: agentstate.Programs},
	} {
		p := got[kind]
		if !slices.Equal(p.Argv[1:], want.argv) || !slices.Equal(p.Env, want.env) || !slices.Equal(p.Prompt, want.prompt) || p.Source != want.source {
			t.Errorf("%s: %+v", kind, p)
		}
	}
	if len(got[session.KindShell].Prompt) != 0 {
		t.Errorf("a shell takes a first prompt: %+v", got[session.KindShell])
	}
}

// TestOutliveTerminal: the core lives through SIGHUP, and its children do not.
func TestOutliveTerminal(t *testing.T) {
	outliveTerminal()
	if err := syscall.Kill(os.Getpid(), syscall.SIGHUP); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command("grep", "SigIgn", "/proc/self/status").Output()
	if err != nil {
		t.Fatal(err)
	}
	var ignored uint64
	if _, err := fmt.Sscanf(string(out), "SigIgn: %x", &ignored); err != nil {
		t.Fatalf("%q: %v", out, err)
	}
	if ignored&(1<<(syscall.SIGHUP-1)) != 0 {
		t.Errorf("a child ignores SIGHUP: %s", out)
	}
}

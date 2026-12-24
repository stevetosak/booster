package headless

import (
	"bytes"
	"context"
	"errors"
	"os"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/priority"
	"github.com/stevetosak/booster/internal/proctest"
)

// TestEnv: a run has the Operator's environment and login, but no key and no
// other provider, so that it never costs more than the subscription.
func TestEnv(t *testing.T) {
	got := Env([]string{
		"HOME=/home/op", "CLAUDECODE=1", "ANTHROPIC_API_KEY=k", "ANTHROPIC_AUTH_TOKEN=t", "ANTHROPIC_BASE_URL=https://x.invalid",
		"CLAUDE_CODE_USE_BEDROCK=1", "CLAUDE_CODE_USE_VERTEX=1", "CLAUDE_CODE_OAUTH_TOKEN=o", "CLAUDE_CONFIG_DIR=/c", "DISABLE_AUTOUPDATER=1",
		"CLAUDE_CODE_EFFORT_LEVEL=max", "MAX_THINKING_TOKENS=9000",
	})
	if want := []string{"HOME=/home/op", "CLAUDE_CODE_OAUTH_TOKEN=o", "CLAUDE_CONFIG_DIR=/c", "DISABLE_AUTOUPDATER=1"}; !slices.Equal(got, want) {
		t.Errorf("Env: %q, want %q", got, want)
	}
}

func TestChoiceOr(t *testing.T) {
	d := Choice{Model: "opus", Effort: "medium"}
	if got := (Choice{Effort: "low"}).Or(d); got != (Choice{Model: "opus", Effort: "low"}) {
		t.Errorf("Or: %+v", got)
	}
}

// TestCommandWithWhatItStarted: the commands that a run started have its lower
// priority, and end with it when it is stopped.
func TestCommandWithWhatItStarted(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	cmd := Command(ctx, "bash", t.TempDir(), os.Environ(), []string{"-c", "sleep 60 & echo $!; wait"})
	out, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer out.Close()
	cmd.Stdout = w
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	_ = w.Close()
	b := make([]byte, 32)
	n, err := out.Read(b)
	if err != nil {
		t.Fatal(err)
	}
	child, err := strconv.Atoi(strings.TrimSpace(string(bytes.TrimSpace(b[:n]))))
	if err != nil {
		t.Fatal(err)
	}
	if got, want := proctest.Nice(t, child), proctest.Lowered(proctest.Nice(t, os.Getpid()), priority.Step); got != want {
		t.Errorf("the command that the run started has nice %d, want %d", got, want)
	}
	cancel()
	if err := cmd.Wait(); err == nil {
		t.Error("a run that was killed ended well")
	}
	for end := time.Now().Add(5 * time.Second); !errors.Is(syscall.Kill(child, 0), syscall.ESRCH); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the command that the run started still lives")
		}
	}
}

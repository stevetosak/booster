package headless

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// askScript runs a shell line in the place of Claude Code.
func askScript(t *testing.T, script string) (Answer, string) {
	t.Helper()
	return Ask(context.Background(), Question{
		Program: "bash", Dir: filepath.Join(t.TempDir(), "new"), Env: os.Environ(),
		Args: []string{"-c", script, "claude"}, Input: []byte("the words"), Timeout: 10 * time.Second,
	})
}

func TestAsk(t *testing.T) {
	a, why := askScript(t, `read -r words; test "$1 $2" = "--output-format json" && printf '{"type":"result","subtype":"success","num_turns":1,"total_cost_usd":0.5,"result":"%s","usage":{"input_tokens":3,"cache_creation_input_tokens":4,"cache_read_input_tokens":5,"output_tokens":6}}' "$words"`)
	if why != "" || a.Text != "the words" || a.Usage != (Usage{Turns: 1, In: 12, Out: 6, Dollars: 0.5}) {
		t.Errorf("%+v, %q", a, why)
	}
	for script, want := range map[string]string{
		`cat >&2; exit 1`: "Claude Code ended before it answered",
		`echo hello`:      OtherForm,
		`echo '{"type":"result","subtype":"success","is_error":true,"api_error_status":429,"result":"the words"}'`: "the limit of your Claude plan is reached",
		`echo '{"type":"result","subtype":"success","is_error":true,"api_error":"the words"}'`:                     "Claude Code failed",
	} {
		if _, why := askScript(t, script); why != want {
			t.Errorf("%s: %q, want %q", script, why, want)
		}
	}
}

// TestTextArgs: a run that only answers has no tool, a reader has those that
// read; both take nothing of the Operator's settings.
func TestTextArgs(t *testing.T) {
	c := Choice{Model: "haiku", Effort: "low"}
	for want, args := range map[string][]string{"": TextArgs(c, "--own"), "Read,Grep,Glob,Bash": Args(c, "--own")} {
		i := slices.Index(args, "--tools")
		if i < 0 || args[i+1] != want || !slices.Contains(args, "--restricted") || !slices.Contains(args, "--strict-mcp-config") || args[len(args)-1] != "--own" || !strings.Contains(strings.Join(args, " "), "--model haiku --effort low") {
			t.Errorf("%q", args)
		}
	}
}

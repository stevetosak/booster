package cli

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/agentwork"
)

// tap runs the status line command in a process of its own, as Claude Code
// does, in front of the Operator's command own ("" for none).
func tap(t *testing.T, own, input, socket string, env ...string) (stdout, stderr string, err error) {
	t.Helper()
	config := t.TempDir()
	if own != "" {
		b, err := json.Marshal(map[string]any{"statusLine": map[string]string{"type": "command", "command": own}})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(config, "settings.json"), b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	cmd := exec.Command(os.Args[0])
	cmd.Env = append(append(os.Environ(), "TEST_RUN_STATUSLINE=1", "CLAUDE_CONFIG_DIR="+config, agents.EnvSocket+"="+socket, agents.EnvSession+"=s1",
		"GORACE=atexit_sleep_ms=0"), env...)
	cmd.Stdin = strings.NewReader(input)
	var out, errs bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errs
	err = cmd.Run()
	return out.String(), errs.String(), err
}

const statusInput = `{"model":{"id":"m","display_name":"Opus 5.5"},"effort":{"level":"high"},"context_window":{"total_input_tokens":7},"workspace":{"project_dir":"/nowhere"}}`

// TestTheTapReportsAndShowsTheOwnLine: the Operator's command gets the same
// input and environment, and its output and status are the tap's.
func TestTheTapReportsAndShowsTheOwnLine(t *testing.T) {
	dir, err := os.MkdirTemp("", "tap") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socket := filepath.Join(dir, "s")
	l, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	reports := make(chan string, 10)
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var rep agentwork.Report
		if err := json.NewDecoder(r.Body).Decode(&rep); err != nil || rep.Usage == nil {
			t.Errorf("%s: %+v, %v", r.URL, rep, err)
			return
		}
		reports <- fmt.Sprintf("%s %+v", r.URL.Path, *rep.Usage)
	})}
	go func() { _ = srv.Serve(l) }()
	t.Cleanup(func() { _ = srv.Close() })

	const own = `printf '%s|' "$COLUMNS"; cat; printf '\033[32mline 2\n'; echo oops >&2; exit 3`
	for _, input := range []string{statusInput, statusInput + strings.Repeat(" ", 1<<20)} { // past any pipe's buffer too
		out, errs, err := tap(t, own, input, socket, "COLUMNS=140")
		if want := "140|" + input + "\x1b[32mline 2\n"; out != want || errs != "oops\n" {
			t.Errorf("the line is %.200q, stderr %q", out, errs)
		}
		if exit, ok := err.(*exec.ExitError); !ok || exit.ExitCode() != 3 {
			t.Errorf("the status: %v, want the own command's", err)
		}
		if got, want := <-reports, "/api/sessions/s1/work {Model:Opus 5.5 ModelID:m Effort:high Context:{Tokens:7 Size:0 Percent:0}}"; got != want {
			t.Errorf("report %q, want %q", got, want)
		}
	}

	for name, run := range map[string]func() (string, string, error){
		"no core":          func() (string, string, error) { return tap(t, "cat", statusInput, filepath.Join(dir, "gone")) },
		"no booster":       func() (string, string, error) { return tap(t, "cat", statusInput, "", agents.EnvSession+"=") },
		"an unknown input": func() (string, string, error) { return tap(t, "cat; printf '"+statusInput+"'", "", socket) },
	} {
		if out, errs, err := run(); out != statusInput || errs != "" || err != nil {
			t.Errorf("%s: the line is %q, stderr %q, %v", name, out, errs, err)
		}
	}
	if out, errs, err := tap(t, "", statusInput, filepath.Join(dir, "gone")); out != "" || errs != "" || err != nil {
		t.Errorf("no own line: %q, stderr %q, %v", out, errs, err)
	}
	if len(reports) != 0 {
		t.Errorf("report %q", <-reports)
	}
}

// TestAHungCoreHoldsTheLineOnlyShortly: the core takes no call.
func TestAHungCoreHoldsTheLineOnlyShortly(t *testing.T) {
	dir, err := os.MkdirTemp("", "tap")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socket := filepath.Join(dir, "s")
	l, err := net.Listen("unix", socket) // never accepts
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = l.Close() })
	start := time.Now()
	out, _, err := tap(t, "cat", statusInput, socket)
	if took := time.Since(start); out != statusInput || err != nil || took > 2*time.Second {
		t.Errorf("the line %q came after %s, %v", out, took, err)
	}
}

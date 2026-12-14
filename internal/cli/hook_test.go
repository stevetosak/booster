package cli

import (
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
	"github.com/stevetosak/booster/internal/agentstate"
)

// TestMain runs booster, or its hook or status line command, in place of the
// tests when a test asks for it, so that its exit status and output are the
// process's own.
func TestMain(m *testing.M) {
	if os.Getenv("TEST_RUN_BOOSTER") != "" {
		os.Exit(Main(os.Args[1:], nil))
	}
	if os.Getenv("TEST_RUN_STATUSLINE") != "" {
		if err := runStatusLine(env{}, []string{"claude"}); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		os.Exit(0)
	}
	if os.Getenv("TEST_RUN_HOOK") != "" {
		if err := runHook(env{}, []string{"claude"}); err != nil {
			os.Exit(1)
		}
		os.Exit(0)
	}
	if os.Getenv("TEST_RUN_STARTER") != "" {
		startCoreAndWait()
	}
	os.Exit(m.Run())
}

const promptInput = `{"hook_event_name":"UserPromptSubmit","session_id":"x","prompt":"hi"}`

// hook runs the hook command in a process of its own. It must end with
// status 0 and print nothing, whatever happens.
func hook(t *testing.T, input, socket string, env ...string) time.Duration {
	t.Helper()
	cmd := exec.Command(os.Args[0])
	cmd.Env = append(append(os.Environ(), "TEST_RUN_HOOK=1", agents.EnvSocket+"="+socket, agents.EnvSession+"=s1",
		"GORACE=atexit_sleep_ms=0"), env...) // the race detector waits 1 s at exit

	cmd.Stdin = strings.NewReader(input)
	start := time.Now()
	if out, err := cmd.CombinedOutput(); err != nil || len(out) > 0 {
		t.Errorf("the hook: %v, output %q; want status 0 and no output", err, out)
	}
	return time.Since(start)
}

func TestHook(t *testing.T) {
	dir, err := os.MkdirTemp("", "hook") // short: a Unix socket path has a 108-byte limit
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
		b := make([]byte, 200)
		n, _ := r.Body.Read(b)
		reports <- r.URL.Path + " " + strings.TrimSpace(string(b[:n]))
	})}
	go func() { _ = srv.Serve(l) }()
	t.Cleanup(func() { _ = srv.Close() })

	hook(t, promptInput, socket)
	for _, want := range []string{`/api/sessions/s1/agent {"event":"` + string(agentstate.Prompted) + `","prompt":"hi"}`, `/api/sessions/s1/work {"tool":{"event":"ended"}}`} {
		if got := <-reports; got != want {
			t.Errorf("report %q, want %q", got, want)
		}
	}
	hook(t, `{"hook_event_name":"SubagentStart","agent_id":"a1","agent_type":"Explore"}`, socket)
	if got, want := <-reports, `/api/sessions/s1/work {"subagent":{"event":"started","id":"a1","type":"Explore"}}`; got != want {
		t.Errorf("report %q, want %q", got, want)
	}
	hook(t, `{"hook_event_name":"Stop","background_tasks":[]}`, socket) // says both
	for _, want := range []string{`/api/sessions/s1/agent {"event":"finished"}`, `/api/sessions/s1/work {"tool":{"event":"ended"},"running":[]}`} {
		if got := <-reports; got != want {
			t.Errorf("report %q, want %q", got, want)
		}
	}
	hook(t, "not json", socket)
	hook(t, `{"hook_event_name":"PostToolUse"}`, socket)
	hook(t, promptInput, "")
	hook(t, promptInput, socket, agents.EnvSession+"=")
	if len(reports) != 0 {
		t.Errorf("report %q for an input that says nothing, or with no session", <-reports)
	}
	// With no core: an agent that outlived it must not notice.
	hook(t, promptInput, filepath.Join(dir, "gone"))
}

// TestHookWithOpenInput: the agent never closes the hook's input.
func TestHookWithOpenInput(t *testing.T) {
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	defer w.Close()
	cmd := exec.Command(os.Args[0])
	cmd.Env = append(os.Environ(), "TEST_RUN_HOOK=1", agents.EnvSocket+"=/nowhere", agents.EnvSession+"=s1", "GORACE=atexit_sleep_ms=0")
	cmd.Stdin = r
	kill := time.AfterFunc(10*time.Second, func() { _ = cmd.Process.Kill() })
	defer kill.Stop()
	start := time.Now()
	out, err := cmd.CombinedOutput()
	if took := time.Since(start); err != nil || len(out) > 0 || took > 2*time.Second {
		t.Errorf("the hook: %v, output %q, took %s", err, out, took)
	}
}

func TestHookWithAHungCore(t *testing.T) {
	dir, err := os.MkdirTemp("", "hook")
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
	if took := hook(t, promptInput, socket); took > 2*time.Second {
		t.Errorf("the hook took %s with a hung core", took)
	}
}

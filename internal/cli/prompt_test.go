package cli

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/instance"
	"github.com/stevetosak/booster/internal/session"
)

// promptCore is a core that answers a prompt with answer, or with 404 when it
// is nil, and gives the body it got.
func promptCore(t *testing.T, answer *session.Delivery) (socket string, bodies <-chan string) {
	t.Helper()
	dir, err := os.MkdirTemp("", "prompt") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socket = filepath.Join(dir, "s")
	l, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	got := make(chan string, 1)
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		sorted, _ := json.Marshal(body)
		got <- r.URL.Path + " " + string(sorted)
		if answer == nil {
			http.Error(w, session.ErrNoSession.Error(), http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(answer)
	})}
	go func() { _ = srv.Serve(l) }()
	t.Cleanup(func() { _ = srv.Close() })
	return socket, got
}

// booster runs a command in a process of its own, in a session of the core on
// socket.
func booster(t *testing.T, socket string, args ...string) (status int, stdout, stderr string) {
	t.Helper()
	return boosterIn(t, "", socket, args...)
}

// boosterIn is booster with the folder the command runs in; "" is the tests'
// own.
func boosterIn(t *testing.T, dir, socket string, args ...string) (status int, stdout, stderr string) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	var out, errs strings.Builder
	cmd := exec.Command(self, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "TEST_RUN_BOOSTER=1", agents.EnvSocket+"="+socket, instance.EnvName+"=",
		"GORACE=atexit_sleep_ms=0") // the race detector waits 1 s at exit
	cmd.Stdout, cmd.Stderr = &out, &errs
	var exit *exec.ExitError
	if err := cmd.Run(); err != nil && !errors.As(err, &exit) {
		t.Fatal(err)
	}
	return cmd.ProcessState.ExitCode(), out.String(), errs.String()
}

// TestPrompt: what each way to send a prompt asks of the core, and what the
// caller learns from the status and the output.
func TestPrompt(t *testing.T) {
	const (
		queued = "queued: the agent gets it as its next turn\n"
		usage  = "booster: usage: booster prompt [-submit=false] [-now | -if-ready] <id> <text | ->\n"
	)
	for name, c := range map[string]struct {
		args   []string
		answer *session.Delivery
		body   string // the JSON the core gets; "" when none may reach it
		status int
		stdout string
		stderr string // a fault (status 1) has the time before it
	}{
		"typed": {[]string{"s1", "x"}, &session.Delivery{},
			`{"submit":true,"text":"x","whenIdle":true}`, 0, "", ""},
		"queued": {[]string{"s1", "x"}, &session.Delivery{Queued: true},
			`{"submit":true,"text":"x","whenIdle":true}`, 0, queued, ""},
		"now": {[]string{"-now", "s1", "x"}, &session.Delivery{},
			`{"submit":true,"text":"x"}`, 0, "", ""},
		"ready": {[]string{"-if-ready", "s1", "x"}, &session.Delivery{},
			`{"ifReady":true,"submit":true,"text":"x","whenIdle":true}`, 0, "", ""},
		"a draft": {[]string{"-if-ready", "s1", "x"}, &session.Delivery{NotReady: session.WaitDraft},
			`{"ifReady":true,"submit":true,"text":"x","whenIdle":true}`, 3, "", "not ready: draft\n"},
		"a queue": {[]string{"-if-ready", "s1", "x"}, &session.Delivery{NotReady: session.WaitQueue},
			`{"ifReady":true,"submit":true,"text":"x","whenIdle":true}`, 3, "", "not ready: queue\n"},
		"an older core": {[]string{"-if-ready", "s1", "x"}, &session.Delivery{Queued: true},
			`{"ifReady":true,"submit":true,"text":"x","whenIdle":true}`, 1, "", "the running core is older than -if-ready and queued the prompt: the agent gets it as its next turn\n"},
		"no such session": {[]string{"-if-ready", "s1", "x"}, nil,
			`{"ifReady":true,"submit":true,"text":"x","whenIdle":true}`, 1, "", "no such session\n"},
		"both ways": {[]string{"-if-ready", "-now", "s1", "x"}, nil,
			"", 2, "", usage},
		"no text": {[]string{"-if-ready", "s1"}, nil,
			"", 2, "", usage},
	} {
		t.Run(name, func(t *testing.T) {
			socket, bodies := promptCore(t, c.answer)
			status, stdout, stderr := booster(t, socket, append([]string{"prompt"}, c.args...)...)
			body := ""
			select {
			case got := <-bodies:
				body = strings.TrimPrefix(got, "/api/sessions/s1/prompt ")
			default:
			}
			if status != c.status || stdout != c.stdout || body != c.body {
				t.Errorf("status %d, stdout %q, the core got %s; want %d, %q, %s", status, stdout, body, c.status, c.stdout, c.body)
			}
			if stderr != c.stderr && (status != 1 || !strings.HasSuffix(stderr, c.stderr)) {
				t.Errorf("stderr %q, want %q", stderr, c.stderr)
			}
		})
	}
}

// TestAnyFolder: a command works in a folder whose path is no URL as it
// stands, such as one with a space.
func TestAnyFolder(t *testing.T) {
	for _, name := range []string{"a b", "100%", "a#b", "a?b"} {
		t.Run(name, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), name)
			if err := os.Mkdir(dir, 0o755); err != nil {
				t.Fatal(err)
			}
			socket, bodies := promptCore(t, &session.Delivery{})
			if status, _, stderr := boosterIn(t, dir, socket, "prompt", "s1", "x"); status != 0 {
				t.Fatalf("status %d, stderr %q", status, stderr)
			}
			<-bodies
		})
	}
}

package cli

import (
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/instance"
	"github.com/stevetosak/booster/internal/session"
)

// fakeCore answers the start of a session on the core's socket in dir and
// gives each Spec it got.
func fakeCore(t *testing.T, socket string) <-chan session.Spec {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(socket), 0o700); err != nil {
		t.Fatal(err)
	}
	l, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	specs := make(chan session.Spec, 10)
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var spec session.Spec
		if err := json.NewDecoder(r.Body).Decode(&spec); err != nil {
			t.Errorf("%s %s: %v", r.Method, r.URL, err)
		}
		specs <- spec
		_ = json.NewEncoder(w).Encode(session.Info{ID: "new"})
	})}
	go func() { _ = srv.Serve(l) }()
	t.Cleanup(func() { _ = srv.Close() })
	return specs
}

// TestNewNamesTheSessionThatRunsIt: a program in one of booster's sessions
// starts a session in the core that runs it, and the new one names its own.
func TestNewNamesTheSessionThatRunsIt(t *testing.T) {
	dir, err := os.MkdirTemp("", "new") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	t.Setenv("XDG_RUNTIME_DIR", dir)
	e := env{inst: instance.Instance{Name: "x"}}
	host := filepath.Join(dir, "host", "core.sock")
	fromHost, fromOwn := fakeCore(t, host), fakeCore(t, e.paths().Socket)

	for _, c := range []struct {
		name                 string
		socket, id, instance string
		core                 <-chan session.Spec
		want                 string
	}{
		{"in a session", host, "s1", "", fromHost, "s1"},
		{"outside booster", "", "", "", fromOwn, ""},
		{"an id with no core", "", "s1", "", fromOwn, ""},
		{"a session of another core", host, "s1", "x", fromOwn, ""},
		{"a session of the named instance", e.paths().Socket, "s1", "x", fromOwn, "s1"},
	} {
		t.Setenv(agents.EnvSocket, c.socket)
		t.Setenv(agents.EnvSession, c.id)
		t.Setenv(instance.EnvName, c.instance)
		if err := runNew(e, []string{"-kind", "claude", "-dir", dir}); err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		select {
		case spec := <-c.core:
			if spec.StartedBy != c.want || spec.Kind != session.KindClaude {
				t.Errorf("%s: %+v, want it started by %q", c.name, spec, c.want)
			}
		default:
			t.Errorf("%s: the start went to the other core", c.name)
		}
	}
}

// TestNewTemporary checks that -temp, and nothing else, asks for a temporary
// session.
func TestNewTemporary(t *testing.T) {
	dir, err := os.MkdirTemp("", "new") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	t.Setenv("XDG_RUNTIME_DIR", dir)
	t.Setenv(agents.EnvSocket, "")
	t.Setenv(agents.EnvSession, "")
	e := env{inst: instance.Instance{Name: "x"}}
	core := fakeCore(t, e.paths().Socket)
	for _, want := range []bool{false, true} {
		args := []string{"-dir", dir}
		if want {
			args = append(args, "-temp")
		}
		if err := runNew(e, args); err != nil {
			t.Fatal(err)
		}
		if spec := <-core; spec.Temporary != want || spec.Kind != session.KindShell {
			t.Errorf("%q asks for %+v, want temporary %v", args, spec, want)
		}
	}
}

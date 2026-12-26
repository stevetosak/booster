package cli

import (
	"cmp"
	"context"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/instance"
	"github.com/stevetosak/booster/internal/realpath"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/shellenv"
)

const noUpdates = "DISABLE_AUTOUPDATER"

func TestChildEnviron(t *testing.T) {
	sh := script(t, filepath.Join(t.TempDir(), "shell"), "export PATH=\"/opt/node/bin:$PATH\" "+noUpdates+"=0\neval \"$4\"\n")
	const path = "/usr/bin:/bin"
	desktop := []string{"SHELL=" + sh, "PATH=" + path, "HOME=/home/op"}
	terminal := append(slices.Clone(desktop), "TERM=xterm-256color", noUpdates+"=0")
	broken := []string{"SHELL=/nowhere/zsh", "PATH=" + path}

	for _, inst := range []instance.Instance{{Name: instance.Main}, {Name: instance.Dev}, {Name: "try"}} {
		t.Run(inst.Name, func(t *testing.T) {
			t.Setenv("PATH", path)
			t.Setenv(noUpdates, "core")
			added, own := []string{noUpdates + "=1"}, "1"
			if inst.Name == instance.Main {
				added, own = nil, "core"
			}
			if got, want := childEnviron(inst, terminal), slices.Concat(terminal, added); !slices.Equal(got, want) || os.Getenv("PATH") != path {
				t.Errorf("from a terminal: %q, the core's PATH %q; want %q and the PATH as it was", got, os.Getenv("PATH"), want)
			}
			if got, want := childEnviron(inst, broken), slices.Concat(broken, added); !slices.Equal(got, want) || os.Getenv("PATH") != path {
				t.Errorf("a shell that fails: %q, the core's PATH %q; want %q and the PATH as it was", got, os.Getenv("PATH"), want)
			}
			got := childEnviron(inst, desktop)
			const want = "/opt/node/bin:" + path
			if shellenv.Get(got, "PATH") != want || os.Getenv("PATH") != want || shellenv.Get(got, "HOME") != "/home/op" {
				t.Errorf("from the desktop: %q, the core's PATH %q; want the login shell's", got, os.Getenv("PATH"))
			}
			updates := "0" // the login shell's
			if len(added) > 0 {
				updates = "1"
			}
			if v := shellenv.Get(got, noUpdates); v != updates {
				t.Errorf("from the desktop: %s=%q, want %q", noUpdates, v, updates)
			}
			if v := os.Getenv(noUpdates); v != own {
				t.Errorf("the core's own %s=%q, want %q", noUpdates, v, own)
			}
		})
	}
}

// TestChildrenOfACore runs a whole core per instance and has it start a
// program in each way it can. Outside the main instance every one has Claude
// Code's updater off, whatever the core's environment and the login shell say;
// in the main instance every one gets what they say.
func TestChildrenOfACore(t *testing.T) {
	for _, c := range []struct {
		name, instance string // the instance "" is the build's own: dev
		set            bool   // whether the core's environment and the login shell set the variable
		children, own  string // what the children get, and those with the core's own environment
	}{
		{"main", instance.Main, false, "unset", "unset"},
		{"main with the Operator's own", instance.Main, true, "login", "core"},
		{"dev", "", true, "1", "1"},
		{"named", "try", false, "1", "1"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			got := childrenOfACore(t, c.instance, c.set)
			for _, name := range []string{"claude", "pi", "shell", "ask", "sort", "gopls", "go", "kalfa"} {
				if v := got[name]; len(v) != 1 || v[0] != c.children {
					t.Errorf("%s started with %s %q, want %q", name, noUpdates, v, c.children)
				}
			}
			for _, name := range []string{"git", "rg"} {
				if v := got[name]; len(v) != 1 || v[0] != c.own {
					t.Errorf("%s started with %s %q, want %q", name, noUpdates, v, c.own)
				}
			}
		})
	}
}

// childrenOfACore starts a core with stand-ins for the programs it runs and
// gives the values of DISABLE_AUTOUPDATER each was started with.
func childrenOfACore(t *testing.T, inst string, set bool) map[string][]string {
	t.Helper()
	git, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	dir, err := os.MkdirTemp("", "core") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	bin, gobin, started := filepath.Join(dir, "bin"), filepath.Join(dir, "gobin"), filepath.Join(dir, "started")
	for _, d := range []string{bin, gobin} {
		if err := os.Mkdir(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	note := `note() { echo "$1 ${` + noUpdates + `-unset}" >> "` + started + `"; }` + "\n"
	script(t, filepath.Join(bin, "claude"), note+"case \" $* \" in *--no-session-persistence*) note sort ;; *' -p '*) note ask ;; *) note claude; exec cat ;; esac\n")
	script(t, filepath.Join(bin, "pi"), note+"note pi\nexec cat\n")
	script(t, filepath.Join(bin, "kalfa"), note+"note kalfa\nexit 1\n")
	script(t, filepath.Join(bin, "rg"), note+"note rg\nexit 1\n") // 1: no match
	script(t, filepath.Join(bin, "git"), note+"note git\nexec "+git+" \"$@\"\n")
	// gopls is not on the PATH, so the core asks go for the folder it is in.
	script(t, filepath.Join(bin, "go"), note+"note go\nprintf '%s\\n\\n' "+gobin+"\n")
	script(t, filepath.Join(gobin, "gopls"), note+"note gopls\nexec cat\n")
	login := "export PATH=\"" + bin + ":$PATH\""
	environ := []string{"HOME=" + dir, "PATH=/usr/bin:/bin", "SHELL=" + filepath.Join(dir, "sh"), "XDG_RUNTIME_DIR=" + dir,
		"DBUS_SESSION_BUS_ADDRESS=unix:path=/nowhere", "DBUS_SYSTEM_BUS_ADDRESS=unix:path=/nowhere", instance.EnvName + "=" + inst, "TEST_RUN_BOOSTER=1", "GORACE=atexit_sleep_ms=0"}
	if set {
		login += " " + noUpdates + "=login"
		environ = append(environ, noUpdates+"=core")
	}
	script(t, filepath.Join(dir, "sh"), note+"if [ \"$2\" = -i ]; then "+login+"; eval \"$4\"; exit; fi\nnote shell\nexec cat\n")

	paths, client := runningCore(t, dir, inst, environ)

	app := filepath.Join(realpath.Or(dir), "app")            // as git, and so the core, names it
	if _, err := client.CreateProject(app, ""); err != nil { // git
		t.Fatal(err)
	}
	for _, kind := range []session.Kind{session.KindClaude, session.KindPi, session.KindShell} {
		if _, err := client.Create(session.Spec{Kind: kind, Dir: app}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := client.Overview(t.Context(), true); err != nil { // kalfa
		t.Fatal(err)
	}
	overSocket := &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return new(net.Dialer).DialContext(ctx, "unix", paths.Socket)
	}}}
	api := "http://core/api/projects/app/"
	ask, err := overSocket.Post(api+"ask?dir="+url.QueryEscape(app), "application/json", strings.NewReader(`{"question":"why?"}`))
	if err != nil {
		t.Fatal(err)
	}
	_ = ask.Body.Close()
	// Only the window writes a card and asks for a sort.
	info, err := core.ReadInfo(paths)
	if err != nil {
		t.Fatal(err)
	}
	for _, call := range [][2]string{{"/api/cards", `{"project":"app","text":"why?"}`}, {"/api/cards/sort", ""}} {
		resp, err := http.Post("http://"+info.Addr+call[0]+"?token="+info.Token, "application/json", strings.NewReader(call[1]))
		if err != nil || resp.StatusCode != http.StatusOK {
			t.Fatalf("%s: %v, %v", call[0], resp, err)
		}
		_ = resp.Body.Close()
	}
	find, err := overSocket.Get(api + "find?text=x&dir=" + url.QueryEscape(app)) // ripgrep
	if err != nil {
		t.Fatal(err)
	}
	_ = find.Body.Close()
	server, _, err := websocket.Dial(t.Context(), api+"lsp?language=go&dir="+url.QueryEscape(app), &websocket.DialOptions{HTTPClient: overSocket})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = server.CloseNow() }()

	var got map[string][]string
	eventually(t, "each program starts", func() bool {
		got = map[string][]string{}
		b, _ := os.ReadFile(started)
		for line := range strings.Lines(string(b)) {
			name, value, _ := strings.Cut(strings.TrimSuffix(line, "\n"), " ")
			if !slices.Contains(got[name], value) {
				got[name] = append(got[name], value)
			}
		}
		return len(got) == 10
	})
	return got
}

// runningCore starts a core of an instance, whose runtime folder is in dir.
func runningCore(t *testing.T, dir, inst string, environ []string, args ...string) (core.Paths, *core.Client) {
	t.Helper()
	var out strings.Builder
	cmd := exec.Command(os.Args[0], append([]string{"core"}, args...)...)
	cmd.Env, cmd.Stdout, cmd.Stderr = environ, &out, &out
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	paths := core.PathsIn(filepath.Join(dir, "booster-"+cmp.Or(inst, instance.Dev)))
	if inst == instance.Main {
		paths = core.PathsIn(filepath.Join(dir, "booster"))
	}
	client := core.NewClient(paths)
	t.Cleanup(func() {
		if client.Shutdown() != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
		if t.Failed() {
			t.Logf("the core said:\n%s", out.String())
		}
	})
	eventually(t, "the core answers", func() bool { return client.Ping() == nil })
	return paths, client
}

// TestOpenWindow: the window, which may start a core, gets what the core's
// other children get.
func TestOpenWindow(t *testing.T) {
	asItWas, set := os.LookupEnv(noUpdates) // set where a test instance of booster runs the tests
	if !set {
		asItWas = "unset"
	}
	for name, want := range map[string]string{instance.Main: asItWas, "try": "1"} {
		out := filepath.Join(t.TempDir(), "out")
		self := script(t, filepath.Join(t.TempDir(), "booster"), `echo "$* ${`+noUpdates+`-unset}" > "`+out+".new\" && mv \""+out+".new\" \""+out+"\"\n")
		openWindow(instance.Instance{Name: name}, self, "s1")
		eventually(t, "the window starts", func() bool { _, err := os.Stat(out); return err == nil })
		if got, _ := os.ReadFile(out); string(got) != "window -session s1 "+want+"\n" {
			t.Errorf("%s: %q, want %s %s", name, got, noUpdates, want)
		}
	}
}

// script writes a program for sh and returns its path.
func script(t *testing.T, path, body string) string {
	t.Helper()
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"+body), 0o755); err != nil {
		t.Fatal(err)
	}
	return path
}

// eventually waits until what is so.
func eventually(t *testing.T, what string, so func() bool) {
	t.Helper()
	for deadline := time.Now().Add(15 * time.Second); !so(); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("not in 15 s: %s", what)
		}
	}
}

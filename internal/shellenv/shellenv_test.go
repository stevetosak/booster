package shellenv

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/proctest"
)

// shell writes a stand-in for a login shell. It gets `-l -i -c <command>`. macOS
// examines a new program at its first start, which can take longer than a test's
// time limit, so it has run once already.
func shell(t *testing.T, script string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "shell")
	if err := os.WriteFile(path, []byte("#!/bin/sh\n[ \"$1\" = examined ] && exit 0\n"+script), 0o755); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command(path, "examined").CombinedOutput(); err != nil {
		t.Fatalf("the stand-in shell: %v: %s", err, out)
	}
	return path
}

func base(shell string) []string {
	return []string{"SHELL=" + shell, "PATH=/usr/bin:/bin", "HOME=/nowhere", "KEPT=as it was"}
}

func TestFromTerminal(t *testing.T) {
	for term, want := range map[string]bool{"TERM=xterm-256color": true, "TERM=dumb": false, "TERM=": false, "OTHER=x": false} {
		if got := FromTerminal([]string{term}); got != want {
			t.Errorf("FromTerminal(%s) = %v, want %v", term, got, want)
		}
	}
}

func TestGetTakesTheLast(t *testing.T) {
	env := []string{"A=first", "AB=other", "A=last", "EMPTY="}
	if a, e, none := Get(env, "A"), Get(env, "EMPTY"), Get(env, "B"); a != "last" || e != "" || none != "" {
		t.Errorf("A=%q EMPTY=%q B=%q; of two values exec takes the last", a, e, none)
	}
}

func TestResolveEndsAHungShellWithItsChildren(t *testing.T) {
	pid := filepath.Join(t.TempDir(), "pid")
	sh := shell(t, "sleep 60 >/dev/null & echo $! > "+pid+"; wait\n")
	if _, err := Resolve(base(sh), 2*time.Second); err == nil {
		t.Fatal("Resolve: no error")
	}
	b, err := os.ReadFile(pid)
	if err != nil {
		t.Fatal(err)
	}
	if child, err := strconv.Atoi(strings.TrimSpace(string(b))); err != nil || !proctest.Gone(t, child, time.Second) {
		t.Error("the hung shell's child still runs")
	}
}

func TestResolveTakesTheShellsEnvironment(t *testing.T) {
	sh := shell(t, `[ "$1 $2 $3" = "-l -i -c" ] || exit 9
echo "Welcome, PATH=/wrong"
export PATH="/opt/node/bin:$PATH" MULTI="two
lines = here" SHLVL=7 PWD=/x OLDPWD=/y
[ -n "$BOOSTER_RESOLVING_ENV" ] && export SAW=resolving
eval "$4"
echo bye
exit 3
`)
	env, err := Resolve(base(sh), Timeout)
	if err != nil {
		t.Fatal(err)
	}
	for _, kv := range []string{"PATH=/opt/node/bin:/usr/bin:/bin", "MULTI=two\nlines = here", "KEPT=as it was", "SAW=resolving", "SHELL=" + sh} {
		if !slices.Contains(env, kv) {
			t.Errorf("no %q in %q", kv, env)
		}
	}
	for _, name := range []string{"_", "SHLVL", "PWD", "OLDPWD", "BOOSTER_RESOLVING_ENV"} {
		if v := Get(env, name); v != "" {
			t.Errorf("%s=%s describes the shell that was run; it must not reach the core", name, v)
		}
	}
}

func TestResolveWithAProcessLeftBehind(t *testing.T) {
	sh := shell(t, "sleep 60 &\neval \"$4\"\n") // it holds stdout, as an ssh-agent may
	start := time.Now()
	env, err := Resolve(base(sh), Timeout)
	if err != nil || Get(env, "KEPT") != "as it was" {
		t.Fatalf("Resolve: %q, %v", env, err)
	}
	if took := time.Since(start); took > 4*time.Second {
		t.Errorf("Resolve waited %s for the process left behind", took)
	}
}

func TestResolveFails(t *testing.T) {
	cases := []struct{ name, shell, want string }{
		{"no shell", "", "names no SHELL"},
		{"missing shell", "/nowhere/zsh", "no such file"},
		{"hangs", shell(t, "sleep 60 & wait\n"), "did not answer within 200ms"},
		{"dies", shell(t, "echo broken >&2; exit 1\n"), "exit status 1"},
		{"half an answer", shell(t, `eval "${4%%;*}"`), "the marks are missing"},
	}
	for _, c := range cases {
		timeout := Timeout
		if c.name == "hangs" {
			timeout = 200 * time.Millisecond
		}
		start := time.Now()
		env, err := Resolve(base(c.shell), timeout)
		if err == nil || env != nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %q, %v, want an error with %q", c.name, env, err, c.want)
		}
		if took := time.Since(start); took > 3*time.Second {
			t.Errorf("%s: took %s", c.name, took)
		}
	}
}

func TestWithoutIdentity(t *testing.T) {
	environ := []string{"PATH=/bin", "CLAUDECODE=1", "CLAUDE_CODE_BRIDGE_SESSION_ID=b", "CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS=5",
		"BOOSTER_SESSION_ID=s1", "BOOSTER_SOCKET=/run/core.sock", "BOOSTER_INSTANCE=dev", "HERDR_PANE_ID=p", "TERM=screen",
		"TERM_SESSION_ID=w0", "ITERM_SESSION_ID=w0", "LC_TERMINAL=iTerm2", "__CFBundleIdentifier=com.apple.Terminal", "LC_ALL=C"}
	got := WithoutIdentity(environ)
	if want := []string{"PATH=/bin", "CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS=5", "LC_ALL=C"}; !slices.Equal(got, want) {
		t.Errorf("WithoutIdentity = %v, want %v", got, want)
	}
	if len(environ) != 14 || environ[1] != "CLAUDECODE=1" {
		t.Errorf("WithoutIdentity changed its argument: %v", environ)
	}
}

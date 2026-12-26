package kalfasetup

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
)

// checkout is a clone of kalfa that the machine runs its kalfa from, whose remote has one
// commit more. Its npm is a stand-in, which builds a kalfa that knows more.
type checkout struct {
	*Setup
	t       *testing.T
	dir     string
	remote  string
	updated int
}

const (
	oldKalfa = "#!/bin/sh\necho \"kalfa setup: there is no command '$2'\" >&2; exit 2\n"
	newKalfa = `#!/bin/sh
case "$2" in
modules) echo '{"schema":2,"modules":[],"unknown":[],"problems":[]}' ;;
doctor) echo '{"schema":2,"harnesses":[{"name":"claude","settings":"/s","installed":true,"changes":["hooks: one more"]}]}' ;;
esac
`
)

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o755); err != nil {
		t.Fatal(err)
	}
}

func newCheckout(t *testing.T) *checkout {
	gittest.Isolate(t)
	at := gittest.Dir(t)
	c := &checkout{t: t, dir: filepath.Join(at, "kalfa"), remote: gittest.Repo(t, filepath.Join(at, "remote"))}
	write(t, filepath.Join(c.remote, ".gitignore"), "dist/\nran\nbroken\n")
	write(t, filepath.Join(c.remote, "src.ts"), "1")
	c.commit(c.remote, "the old kalfa")
	gittest.Run(t, at, "clone", "-q", c.remote, c.dir)
	write(t, filepath.Join(c.remote, "src.ts"), "2")
	c.commit(c.remote, "the new kalfa")
	write(t, filepath.Join(c.dir, "dist", "kalfa.mjs"), oldKalfa)
	write(t, filepath.Join(at, "new"), newKalfa)
	write(t, filepath.Join(at, "bin", "npm"), `#!/bin/sh
echo "$*" >> ran
if [ -e broken ] && [ "$1" = "$(cat broken)" ]; then
	echo "npm warn old lockfile" >&2; echo "npm error code E404" >&2; echo "npm error 404 no such package: zod" >&2; echo "npm error A complete log of this run can be found in: /l" >&2; exit 1
fi
if [ "$1" = run ]; then cp ../new dist/kalfa.mjs; fi
`)
	t.Setenv("PATH", filepath.Join(at, "bin")+":"+os.Getenv("PATH"))
	c.Setup = New(Options{Kalfa: &kalfa.Client{Command: filepath.Join(c.dir, "dist", "kalfa.mjs")}, Updated: func() { c.updated++ }})
	return c
}

func (c *checkout) commit(dir, what string) {
	c.t.Helper()
	gittest.Run(c.t, dir, "add", ".")
	gittest.Run(c.t, dir, "commit", "-q", "-m", what)
}

func (c *checkout) head(dir string) string {
	c.t.Helper()
	return strings.TrimSpace(gittest.Run(c.t, dir, "rev-parse", "HEAD"))
}

// ran are the commands of npm, in their order.
func (c *checkout) ran() []string {
	b, _ := os.ReadFile(filepath.Join(c.dir, "ran"))
	return strings.FieldsFunc(string(b), func(r rune) bool { return r == '\n' })
}

func TestUpdate(t *testing.T) {
	c := newCheckout(t)
	if s := c.State(t.Context(), false); s.Stand != Old {
		t.Fatalf("before the update: %+v", s)
	}
	state, err := c.Update(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if got, want := c.head(c.dir), c.head(c.remote); got != want {
		t.Errorf("the checkout is at %s, want %s", got, want)
	}
	if got := c.ran(); !slices.Equal(got, []string{"ci", "run build"}) {
		t.Errorf("npm ran %q", got)
	}
	if state.Stand != Ready || len(state.Harnesses) != 1 || len(state.Harnesses[0].Changes) != 1 {
		t.Errorf("after the update: %+v, want a kalfa whose changes of the settings wait", state)
	}
	if c.updated != 1 {
		t.Errorf("the update was told %d times, want once", c.updated)
	}
}

// TestAnUpdateIsRefused where it could take work from somebody, and says why; nothing
// changes then.
func TestAnUpdateIsRefused(t *testing.T) {
	for name, c := range map[string]struct {
		set  func(*checkout)
		says string
	}{
		"on another branch": {func(c *checkout) { gittest.Run(c.t, c.dir, "switch", "-q", "-c", "feat/x") }, "is on the branch feat/x, not on main"},
		"on no branch":      {func(c *checkout) { gittest.Run(c.t, c.dir, "switch", "-q", "--detach") }, "is on no branch"},
		"a changed file":    {func(c *checkout) { write(c.t, filepath.Join(c.dir, "src.ts"), "3") }, "changes that are not committed, such as src.ts"},
		"a new file":        {func(c *checkout) { write(c.t, filepath.Join(c.dir, "new.ts"), "3") }, "changes that are not committed, such as new.ts"},
		"commits of its own": {func(c *checkout) {
			write(c.t, filepath.Join(c.dir, "other.ts"), "3")
			c.commit(c.dir, "a commit that is not on the remote")
		}, "git pull: fatal: Not possible to fast-forward"},
		"a remote that is gone": {func(c *checkout) {
			if err := os.RemoveAll(c.remote); err != nil {
				c.t.Fatal(err)
			}
		}, "git pull: fatal: "},
		"no checkout of its repository": {func(c *checkout) {
			if err := os.RemoveAll(filepath.Join(c.dir, ".git")); err != nil {
				c.t.Fatal(err)
			}
		}, "does not run from a checkout"},
	} {
		t.Run(name, func(t *testing.T) {
			co := newCheckout(t)
			c.set(co)
			_, err := co.Update(t.Context())
			if err == nil || !strings.Contains(err.Error(), c.says) {
				t.Errorf("it said %v, want %q", err, c.says)
			}
			if b, _ := os.ReadFile(filepath.Join(co.dir, "dist", "kalfa.mjs")); string(b) != oldKalfa || len(co.ran()) != 0 || co.updated != 0 {
				t.Errorf("something changed: npm ran %q, told %d times", co.ran(), co.updated)
			}
		})
	}
}

// TestAnUpdateThatFailsGoesOn with the same click: until the build came to its end the
// kalfa of before is there.
func TestAnUpdateThatFailsGoesOn(t *testing.T) {
	for _, step := range []string{"ci", "run"} {
		t.Run(step, func(t *testing.T) {
			c := newCheckout(t)
			write(t, filepath.Join(c.dir, "broken"), step)
			if _, err := c.Update(t.Context()); err == nil || !strings.HasSuffix(err.Error(), ": 404 no such package: zod") || !strings.HasPrefix(err.Error(), "npm "+step) {
				t.Errorf("it said %v", err)
			}
			if b, _ := os.ReadFile(filepath.Join(c.dir, "dist", "kalfa.mjs")); string(b) != oldKalfa || c.updated != 0 {
				t.Errorf("a failed update is told %d times, and kalfa is now\n%s", c.updated, b)
			}
			if err := os.Remove(filepath.Join(c.dir, "broken")); err != nil {
				t.Fatal(err)
			}
			if state, err := c.Update(t.Context()); err != nil || state.Stand != Ready || c.updated != 1 {
				t.Errorf("the same click again: %v, %+v", err, state)
			}
		})
	}
}

func TestTwoClicksUpdateOnce(t *testing.T) {
	c := newCheckout(t)
	write(t, filepath.Join(filepath.Dir(c.dir), "bin", "npm"), "#!/bin/sh\necho \"$*\" >> ran\nwhile [ ! -e ../go ]; do sleep 0.01; done\n")
	first := make(chan error)
	go func() { _, err := c.Update(t.Context()); first <- err }()
	for end := time.Now().Add(10 * time.Second); len(c.ran()) == 0; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the first click runs no npm")
		}
	}
	if _, err := c.Update(t.Context()); err == nil || !strings.Contains(err.Error(), "at this moment") {
		t.Errorf("the second click: %v", err)
	}
	write(t, filepath.Join(filepath.Dir(c.dir), "go"), "")
	if err := <-first; err != nil {
		t.Errorf("the first click: %v", err)
	}
}

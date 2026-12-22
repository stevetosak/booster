package offers

import (
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

// sshStandIn serves the bare repositories of $REMOTES in place of every host, so
// that a checkout has the address and the key of the real one with no network.
// It fails when it has a terminal, where the real ssh would ask.
const sshStandIn = `#!/bin/sh
if (: </dev/tty) 2>/dev/null; then echo "ssh has a terminal" >&2; exit 255; fi
for last; do :; done
path=$(printf %s "$last" | sed "s/^git-upload-pack '\/*\(.*\)'$/\1/")
case $path in
*/denied.git) echo "git@github.com: Permission denied (publickey)." >&2; exit 255 ;;
*/slow.git) : >"$REMOTES/asked"; exec sleep 60 ;;
*/late.git) : >"$REMOTES/asked"; while [ ! -e "$REMOTES/go" ]; do sleep 0.02; done ;;
esac
exec git-upload-pack "$REMOTES/$path"
`

// sshEnv is an environment in which git finds the stand-in.
func sshEnv(t *testing.T, remotes string) []string {
	t.Helper()
	bin := t.TempDir()
	if err := os.WriteFile(filepath.Join(bin, "ssh"), []byte(sshStandIn), 0o700); err != nil {
		t.Fatal(err)
	}
	return append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "REMOTES="+remotes, "GIT_SSH=", "GIT_SSH_COMMAND=ssh")
}

// serve makes a remote with one commit that has a file.
func (b *bench) serve(path string) {
	b.t.Helper()
	work := gittest.Repo(b.t, filepath.Join(gittest.Dir(b.t), "work"))
	if err := os.WriteFile(filepath.Join(work, "README.md"), []byte("a harbour\n"), 0o644); err != nil {
		b.t.Fatal(err)
	}
	gittest.Run(b.t, work, "add", "README.md")
	gittest.Run(b.t, work, "commit", "-q", "-m", "second")
	gittest.Run(b.t, b.base, "clone", "-q", "--bare", work, filepath.Join(b.remotes, path+".git"))
}

// offer has the registry name one repository, and a Project that shows how its
// host is reached.
func (b *bench) offer(key string) {
	b.t.Helper()
	b.agents = []kalfa.Agent{{Name: "harbour", Store: key}}
	b.project("app", "git@github.com:acme/app.git")
}

func (b *bench) take(key, dir string, reach project.Reach) {
	b.t.Helper()
	if p, err := b.Take(Taking{Key: key, Way: WayClone, Dir: dir, Reach: reach}); p != nil || err != nil {
		b.t.Fatalf("Take = %+v, %v", p, err)
	}
}

// until waits for a state of the offers.
func (b *bench) until(what string, holds func([]Offer) bool) []Offer {
	b.t.Helper()
	deadline := time.After(20 * time.Second)
	for {
		list := b.list()
		if holds(list) {
			return list
		}
		select {
		case <-b.changes:
		case <-deadline:
			for _, x := range list {
				b.t.Logf("%s: %+v", x.Key, x.Clone)
			}
			b.t.Fatalf("no %s in 20 s", what)
		}
	}
}

func failed(list []Offer) bool {
	return len(list) == 1 && list[0].Clone != nil && list[0].Clone.Failed != ""
}

// TestSeveralAtOnce: one yes for more clones than run side by side, into folders
// that are not there; the ones that fail keep no other back and leave nothing.
func TestSeveralAtOnce(t *testing.T) {
	b := newBench(t)
	good := []string{"buoy", "crane", "dock", "pier", "quay"}
	b.project("app", "git@github.com:acme/app.git")
	for _, name := range append([]string{"denied", "nowhere"}, good...) {
		b.agents = append(b.agents, kalfa.Agent{Name: name, Store: "github.com/acme/" + name})
	}
	for _, name := range good {
		b.serve("acme/" + name)
	}
	fresh, lost := filepath.Join(b.base, "new", "deep"), filepath.Join(b.base, "lost", "deep")
	for _, a := range b.agents {
		parent := fresh
		if !slices.Contains(good, a.Name) {
			parent = lost
		}
		b.take(a.Store, filepath.Join(parent, a.Name), project.ReachSSH)
	}
	list := b.until("end of each clone", func(l []Offer) bool {
		return len(l) == 2 && l[0].Clone.Failed != "" && l[1].Clone.Failed != ""
	})
	for i, want := range []string{"Permission denied (publickey)", "does not appear to be a git repository"} {
		if got := list[i].Clone.Failed; !strings.Contains(got, want) {
			t.Errorf("%s: the reason is %q, want %q", list[i].Key, got, want)
		}
	}
	b.Close()
	if names := entries(t, fresh); !slices.Equal(names, good) {
		t.Errorf("the checkouts: %v, want %v", names, good)
	}
	if _, err := os.Stat(filepath.Join(b.base, "lost")); !os.IsNotExist(err) {
		t.Errorf("the folders made for the failed ones are there: %v", err)
	}
}

func TestAClonePastTheBoundWaitsAndCanBeStopped(t *testing.T) {
	b := newBench(t)
	b.project("app", "git@github.com:acme/app.git")
	const key = "github.com/acme/last"
	b.agents = []kalfa.Agent{{Name: "last", Store: key}}
	for range clonesAtOnce {
		b.slots <- struct{}{}
	}
	b.take(key, filepath.Join(b.active, "last"), project.ReachSSH)
	b.until("wait", func(l []Offer) bool { return l[0].Clone.Progress == waits })
	if err := b.Stop(key); err != nil {
		t.Fatal(err)
	}
	if got := b.list()[0].Clone.Failed; got != errStopped.Error() {
		t.Errorf("the reason is %q", got)
	}
	if len(b.slots) != clonesAtOnce {
		t.Errorf("%d slots are held, want the %d of the others", len(b.slots), clonesAtOnce)
	}
}

func (b *bench) waitFile(name string) {
	b.t.Helper()
	for deadline := time.Now().Add(20 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		if _, err := os.Stat(filepath.Join(b.remotes, name)); err == nil {
			return
		}
		if time.Now().After(deadline) {
			b.t.Fatalf("the stand-in ssh made no %s in 20 s", name)
		}
	}
}

func TestCloneBecomesAProject(t *testing.T) {
	b := newBench(t)
	const key = "github.com/acme/harbour"
	b.serve("acme/harbour")
	b.offer(key)
	// The Operator's git names the remote of a clone in another way.
	gittest.Run(t, b.base, "config", "--file", filepath.Join(b.base, "gitconfig"), "clone.defaultRemoteName", "upstream")
	t.Setenv("GIT_CONFIG_GLOBAL", filepath.Join(b.base, "gitconfig"))
	b.open()

	dir := filepath.Join(b.base, "new", "deep", "the-harbour")
	b.take(key, dir, project.ReachSSH)
	b.until("Project", func(l []Offer) bool { return len(l) == 0 })
	p, err := b.projects.Get("the-harbour")
	if err != nil || p.Dir != dir || len(p.Worktrees) != 1 || p.Worktrees[0].Key != key {
		t.Fatalf("the Project: %+v, %v", p, err)
	}
	if got, err := os.ReadFile(filepath.Join(dir, "README.md")); err != nil || string(got) != "a harbour\n" {
		t.Errorf("README.md: %q, %v", got, err)
	}
	if got := strings.TrimSpace(gittest.Run(t, dir, "status", "--porcelain", "--branch")); got != "## main...origin/main" {
		t.Errorf("git status: %q", got)
	}
	byHand := filepath.Join(b.base, "by-hand")
	gittest.Run(t, b.base, "init", "-q", byHand)
	want, _ := os.Stat(byHand)
	if info, err := os.Stat(dir); err != nil || info.Mode() != want.Mode() {
		t.Errorf("the folder has the mode %v, %v; one that git makes by hand has %v", info.Mode(), err, want.Mode())
	}
	if names := entries(t, filepath.Dir(dir)); !slices.Equal(names, []string{"the-harbour"}) {
		t.Errorf("beside the checkout: %v", names)
	}
}

func TestCloneThatFailsLeavesNothing(t *testing.T) {
	for name, want := range map[string]string{
		"denied":  "Permission denied (publickey)",
		"nowhere": "does not appear to be a git repository",
	} {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			key := "github.com/acme/" + name
			b.offer(key)
			b.take(key, filepath.Join(b.base, "new", "deep", name), project.ReachSSH)
			got := b.until("failure", failed)[0].Clone.Failed
			if !strings.Contains(got, want) || strings.Contains(got, tempPrefix) {
				t.Errorf("the reason is %q, want %q and no folder of booster's", got, want)
			}
			if _, err := os.Stat(filepath.Join(b.base, "new")); !os.IsNotExist(err) {
				t.Errorf("the folders made for it are there: %v", err)
			}
			// The next try starts anew, also one that fails again.
			b.take(key, filepath.Join(b.active, name), project.ReachSSH)
			b.until("failure", func(l []Offer) bool { return failed(l) && l[0].Clone.Dir == filepath.Join(b.active, name) })
			if names := entries(t, b.active); !slices.Equal(names, []string{"app"}) {
				t.Errorf("beside the Projects: %v", names)
			}
			if err := b.PutAway(key, true); err != nil || b.list()[0].Clone != nil {
				t.Errorf("put away: %v, %+v", err, b.list())
			}
		})
	}
}

func TestStopLeavesNothing(t *testing.T) {
	for name, stop := range map[string]func(*bench){
		"the Operator stops it": func(b *bench) {
			if err := b.Stop("github.com/acme/slow"); err != nil {
				b.t.Error(err)
			}
		},
		"the core stops": func(b *bench) { b.Close() },
	} {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			const key = "github.com/acme/slow"
			b.offer(key)
			dir := filepath.Join(b.active, "slow")
			b.take(key, dir, project.ReachSSH)
			b.waitFile("asked")
			if l := b.list(); l[0].Clone == nil || l[0].Clone.Failed != "" || l[0].Clone.Address != "git@github.com:acme/slow.git" || l[0].Clone.Dir != dir {
				t.Errorf("while it runs: %+v", l[0].Clone)
			}
			if _, err := b.Take(Taking{Key: key, Way: WayClone, Dir: filepath.Join(b.base, "other")}); err == nil || !strings.Contains(err.Error(), "cloned already") {
				t.Errorf("a second clone of it: %v", err)
			}
			if err := b.PutAway(key, true); err == nil {
				t.Error("it was put away while it runs")
			}
			if got := b.plan("github.com/other/slow", "", ""); !strings.Contains(got.Refused, "two Projects cannot have the name") {
				t.Errorf("another clone of that name: %+v", got)
			}
			stop(b)
			if got := b.list()[0].Clone.Failed; got != errStopped.Error() {
				t.Errorf("the reason is %q", got)
			}
			if names := entries(t, b.active); !slices.Equal(names, []string{"app"}) {
				t.Errorf("beside the Projects: %v", names)
			}
		})
	}
}

// TestCloneNeverTakesAPlaceThatIsThere: a folder that comes while git clones,
// an empty one too, stays as it is.
func TestCloneNeverTakesAPlaceThatIsThere(t *testing.T) {
	b := newBench(t)
	const key = "github.com/acme/late"
	b.serve("acme/late")
	b.offer(key)
	dir := filepath.Join(b.active, "late")
	b.take(key, dir, project.ReachSSH)
	b.waitFile("asked")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(b.remotes, "go"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := b.until("failure", failed)[0].Clone.Failed; !strings.Contains(got, "in the meantime") {
		t.Errorf("the reason is %q", got)
	}
	if names := entries(t, dir); len(names) != 0 {
		t.Errorf("the folder has %v now", names)
	}
	if names := entries(t, b.active); !slices.Equal(names, []string{"app", "late"}) {
		t.Errorf("beside the Projects: %v", names)
	}
}

// TestCloneOfARewrittenAddress: the checkout would have another key, and the
// Agent no repository here.
func TestCloneOfARewrittenAddress(t *testing.T) {
	b := newBench(t)
	const key = "github.com/acme/harbour"
	b.serve("acme/harbour")
	b.offer(key)
	config := filepath.Join(b.base, "gitconfig")
	gittest.Run(t, b.base, "config", "--file", config, "url."+b.remotes+"/.insteadOf", "git@github.com:")
	t.Setenv("GIT_CONFIG_GLOBAL", config)
	b.open()
	b.take(key, filepath.Join(b.base, "new", "harbour"), project.ReachSSH)
	if got := b.until("failure", failed)[0].Clone.Failed; !strings.Contains(got, "insteadOf") {
		t.Errorf("the reason is %q", got)
	}
	if _, err := os.Stat(filepath.Join(b.base, "new")); !os.IsNotExist(err) {
		t.Errorf("the folder is there: %v", err)
	}
}

// TestCloneOverHTTPSNeverAsks: a host that wants a name and a password gets
// none, and git says so at once.
func TestCloneOverHTTPSNeverAsks(t *testing.T) {
	host := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("WWW-Authenticate", `Basic realm="acme"`)
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer host.Close()
	b := newBench(t)
	ca := filepath.Join(b.base, "ca.pem")
	if err := os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: host.Certificate().Raw}), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GIT_SSL_CAINFO", ca)
	t.Setenv("SSH_ASKPASS", "/bin/false")
	b.open()
	const key = "127.0.0.1/acme/harbour"
	b.agents = []kalfa.Agent{{Name: "harbour", Store: key}}
	b.project("app", host.URL+"/acme/app.git")
	if got, want := b.plan(key, "", "").Address, host.URL+"/acme/harbour.git"; got != want {
		t.Fatalf("the address is %q, want %q", got, want)
	}
	b.take(key, filepath.Join(b.active, "harbour"), project.ReachHTTPS)
	if got := b.until("failure", failed)[0].Clone.Failed; !strings.Contains(got, "terminal prompts disabled") {
		t.Errorf("the reason is %q", got)
	}
}

func TestSweepTakesOnlyWhatNoCoreHas(t *testing.T) {
	b := newBench(t)
	b.project("app", "git@github.com:acme/app.git")
	left := filepath.Join(b.active, tempPrefix+"left")
	if err := os.MkdirAll(filepath.Join(left, "harbour", ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	theirs := filepath.Join(b.active, "booster-clone-mine")
	if err := os.Mkdir(theirs, 0o755); err != nil {
		t.Fatal(err)
	}
	runs, lock, err := lockedTemp(b.active)
	if err != nil {
		t.Fatal(err)
	}
	b.Sweep()
	if names := entries(t, b.active); !slices.Equal(names, []string{filepath.Base(runs), "app", "booster-clone-mine"}) {
		t.Errorf("after the sweep: %v", names)
	}
	_ = lock.Close()
	b.Sweep()
	if names := entries(t, b.active); !slices.Equal(names, []string{"app", "booster-clone-mine"}) {
		t.Errorf("after the end of the other core: %v", names)
	}
}

func TestSayingTellsProgressFromMessages(t *testing.T) {
	var lines []string
	s := &saying{line: func(l string) { lines = append(lines, l) }}
	for _, part := range []string{
		"Cloning into '/p/.booster-clone-1/x'...\n", "remote: Counting objects:  50% (1/2)        \rremote: Counting ob", "jects: 100% (2/2), done.        \n",
		"Receiving objects:  10% (1/10)\rReceiving objects: 100% (10/10), done.\n", "\x1b[31mremote: \x1b[KNo \x07room\x1b[0m\n", "fatal: cannot write /p/.booster-clone-1/x/a", " (disk full)",
	} {
		if n, err := s.Write([]byte(part)); n != len(part) || err != nil {
			t.Fatalf("Write: %d, %v", n, err)
		}
	}
	if want := []string{"remote: Counting objects:  50% (1/2)", "remote: Counting objects: 100% (2/2), done.", "Receiving objects:  10% (1/10)", "Receiving objects: 100% (10/10), done."}; !slices.Equal(lines, want) {
		t.Errorf("the progress: %q", lines)
	}
	if got, want := s.reason("/p/.booster-clone-1/x", "/p/x"), "remote: No room\nfatal: cannot write /p/x/a (disk full)"; got != want {
		t.Errorf("the reason: %q, want %q", got, want)
	}
	long := &saying{line: func(string) {}}
	for range 100 {
		_, _ = long.Write([]byte(strings.Repeat("x", 1000) + "\n"))
	}
	if got := long.reason("a", "b"); len(got) > maxMessages*(maxLine+1) {
		t.Errorf("a host that writes without end gives a reason of %d bytes", len(got))
	}
}

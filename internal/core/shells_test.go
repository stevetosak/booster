package core

import (
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/session"
)

// TestOneShellPerCheckout: a shell asked for by its checkout is the one that
// runs there, whichever folder of the checkout it runs in, and a new one only
// where none does.
func TestOneShellPerCheckout(t *testing.T) {
	gittest.Isolate(t)
	active := gittest.Dir(t)
	app := gittest.Repo(t, filepath.Join(active, "app"))
	feature := gittest.Worktree(t, app, filepath.Join(active, "app-feature"), "feature")
	inside, outside := filepath.Join(app, "docs"), filepath.Join(active, "notes")
	for _, dir := range []string{inside, outside} {
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	link := filepath.Join(active, "link")
	if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	p, _, _ := startCore(t)
	c := NewClient(p)
	if _, err := c.AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	ask := func(kind session.Kind, dir string, perCheckout bool) session.Info {
		t.Helper()
		var info session.Info
		if code := call(t, p, "POST", "/api/sessions", createRequest{Spec: session.Spec{Kind: kind, Dir: dir}, PerCheckout: perCheckout}, &info); code != http.StatusOK {
			t.Fatalf("a %s in %s: %d", kind, dir, code)
		}
		return info
	}

	ask("echo", app, false) // a session in the checkout is not its shell
	first := ask(session.KindShell, inside, false)
	ask(session.KindShell, app, false) // a second one, as `booster new` starts it
	if got := ask(session.KindShell, app, true); got.ID != first.ID {
		t.Errorf("the shell of the main checkout is %s, want %s, which runs in a folder of it", got.ID, first.ID)
	}
	tree := ask(session.KindShell, feature, true)
	if tree.ID == first.ID || tree.Dir != feature || ask(session.KindShell, feature, true).ID != tree.ID {
		t.Errorf("the worktree's shell %+v, want one of its own, and the same one again", tree)
	}
	loose := ask(session.KindShell, link, true)
	if loose.Dir != outside || ask(session.KindShell, outside, true).ID != loose.ID {
		t.Errorf("the shell of a folder in no Project %+v, want one in %s, also through a link", loose, outside)
	}

	if code := call(t, p, "POST", "/api/sessions", createRequest{Spec: session.Spec{Kind: "agent", Dir: app}, PerCheckout: true}, nil); code != http.StatusBadRequest {
		t.Errorf("an agent per checkout: %d, want 400", code)
	}
	if err := c.Close(tree.ID); err != nil {
		t.Fatal(err)
	}
	if again := ask(session.KindShell, feature, true); again.ID == tree.ID {
		t.Errorf("the worktree's shell is still %s, which ended", tree.ID)
	}
}

// TestTwoAsksAtOnceStartOneShell: a second click comes before the window
// hears of the shell that the first one started.
func TestTwoAsksAtOnceStartOneShell(t *testing.T) {
	gittest.Isolate(t)
	dir := gittest.Dir(t)
	p, _, _ := startCore(t)
	ids := make([]string, 8)
	var wg sync.WaitGroup
	for i := range ids {
		wg.Go(func() {
			var info session.Info
			call(t, p, "POST", "/api/sessions", createRequest{Spec: session.Spec{Kind: session.KindShell, Dir: dir}, PerCheckout: true}, &info)
			ids[i] = info.ID
		})
	}
	wg.Wait()
	for _, id := range ids {
		if id == "" || id != ids[0] {
			t.Fatalf("the shells %v, want one", ids)
		}
	}
}

// TestCommandsOfAShell: the window asks for them before it ends a shell, and
// the list is never null in JSON.
func TestCommandsOfAShell(t *testing.T) {
	p, _, _ := startCore(t)
	info, err := NewClient(p).Create(session.Spec{Kind: session.KindShell, Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if code := call(t, p, "GET", "/api/sessions/"+info.ID+"/commands", nil, &got); code != http.StatusOK {
		t.Fatalf("the commands of a shell: %d", code)
	}
	if list, ok := got["commands"].([]any); !ok || len(list) != 0 {
		t.Errorf("a shell in which nothing runs: %v, want an empty list", got)
	}
	if code := call(t, p, "GET", "/api/sessions/gone/commands", nil, nil); code != http.StatusNotFound {
		t.Errorf("the commands of no session: %d, want 404", code)
	}
}

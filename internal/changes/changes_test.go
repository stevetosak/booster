package changes

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/gittest"
)

func write(t *testing.T, dir, name, text string) {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func commit(t *testing.T, dir, message string) {
	t.Helper()
	gittest.Run(t, dir, "add", "-A")
	gittest.Run(t, dir, "commit", "-q", "-m", message)
}

func head(t *testing.T, dir string) string {
	t.Helper()
	return strings.TrimSpace(gittest.Run(t, dir, "rev-parse", "HEAD"))
}

// repo is a main checkout with a few files on main and a worktree on the
// branch feature, made from it.
func repo(t *testing.T) (app, wt string) {
	t.Helper()
	gittest.Isolate(t)
	base := gittest.Dir(t)
	app = gittest.Repo(t, filepath.Join(base, "app"))
	write(t, app, ".gitignore", "*.log\n")
	write(t, app, "main.go", "package main\n\nfunc main() {}\n")
	write(t, app, "old.go", "package main\n")
	write(t, app, "logo.png", "\x00png")
	write(t, app, "lib/a.go", "package lib\n")
	commit(t, app, "files")
	wt = gittest.Worktree(t, app, filepath.Join(base, "app-feature"), "feature")
	return app, wt
}

// TestWorktreeChanges reads a worktree with committed, staged, uncommitted,
// untracked, removed and ignored work, after main moved on.
func TestWorktreeChanges(t *testing.T) {
	app, wt := repo(t)
	fork := head(t, wt)
	write(t, app, "later.go", "package main\n")
	commit(t, app, "main moves on") // not a change of the worktree

	write(t, wt, "lib/a.go", "package lib\n\nvar A = 1\n")
	commit(t, wt, "committed")
	write(t, wt, "main.go", "package main\n\nfunc main() { run() }\n")
	write(t, wt, "staged.go", "package main\n")
	gittest.Run(t, wt, "add", "staged.go")
	write(t, wt, "notes/new.md", "one\ntwo")
	write(t, wt, "debug.log", "ignored\n")
	write(t, wt, "logo.png", "\x00png2")
	if err := os.Remove(filepath.Join(wt, "old.go")); err != nil {
		t.Fatal(err)
	}

	c, err := Read(wt)
	if err != nil {
		t.Fatal(err)
	}
	if c.Dir != wt || c.Base != fork || c.Since != "main" {
		t.Fatalf("dir %q base %q since %q, want %q %q main", c.Dir, c.Base, c.Since, wt, fork)
	}
	want := []File{
		{Path: "lib/a.go", Status: Modified, Added: 2},
		{Path: "logo.png", Status: Modified, Binary: true},
		{Path: "main.go", Status: Modified, Added: 1, Removed: 1},
		{Path: "notes/new.md", Status: Untracked, Added: 2},
		{Path: "old.go", Status: Removed, Removed: 1},
		{Path: "staged.go", Status: Added, Added: 1},
	}
	if !reflect.DeepEqual(c.Files, want) {
		t.Fatalf("files:\n got %+v\nwant %+v", c.Files, want)
	}
}

// TestMainCheckoutChanges reads only the work not committed yet in the main
// checkout.
func TestMainCheckoutChanges(t *testing.T) {
	app, _ := repo(t)
	write(t, app, "main.go", "package main\n")
	c, err := Read(app)
	if err != nil {
		t.Fatal(err)
	}
	want := []File{{Path: "main.go", Status: Modified, Removed: 2}}
	if c.Base != head(t, app) || c.Since != "" || !reflect.DeepEqual(c.Files, want) {
		t.Fatalf("got base %q since %q files %+v", c.Base, c.Since, c.Files)
	}
}

// TestNoCommitYet reads a repository before its first commit: every file is
// new.
func TestNoCommitYet(t *testing.T) {
	gittest.Isolate(t)
	dir := gittest.Dir(t)
	gittest.Run(t, dir, "init", "-q", "-b", "main")
	write(t, dir, "a.txt", "a\n")
	c, err := Read(dir)
	if err != nil {
		t.Fatal(err)
	}
	if want := []File{{Path: "a.txt", Status: Untracked, Added: 1}}; c.Since != "" || !reflect.DeepEqual(c.Files, want) {
		t.Fatalf("got since %q files %+v", c.Since, c.Files)
	}
	if text, err := BaseText(dir, c.Base, "a.txt"); err != nil || text != "" {
		t.Fatalf("base text before the first commit: %q %v", text, err)
	}
}

// TestDetachedMainCheckout names the main checkout's commit when it has no
// branch.
func TestDetachedMainCheckout(t *testing.T) {
	app, wt := repo(t)
	at := head(t, app)
	gittest.Run(t, app, "checkout", "-q", "--detach")
	c, err := Read(wt)
	if err != nil {
		t.Fatal(err)
	}
	if c.Base != at || c.Since != at[:7] || len(c.Files) != 0 {
		t.Fatalf("got base %q since %q files %+v", c.Base, c.Since, c.Files)
	}
}

// TestACleanCheckoutHasAnEmptyList encodes the files of a checkout with no
// changes as [], which the window reads as a list.
func TestACleanCheckoutHasAnEmptyList(t *testing.T) {
	app, _ := repo(t)
	c, err := Read(app)
	if err != nil {
		t.Fatal(err)
	}
	b, err := json.Marshal(c)
	if err != nil || !strings.Contains(string(b), `"files":[]`) {
		t.Fatalf("a clean checkout encodes as %s, %v; want \"files\":[]", b, err)
	}
}

func TestBaseText(t *testing.T) {
	_, wt := repo(t)
	write(t, wt, "main.go", "changed\n")
	c, err := Read(wt)
	if err != nil {
		t.Fatal(err)
	}
	if text, err := BaseText(wt, c.Base, "main.go"); err != nil || text != "package main\n\nfunc main() {}\n" {
		t.Fatalf("a modified file: %q %v", text, err)
	}
	if text, err := BaseText(wt, c.Base, "new.go"); err != nil || text != "" {
		t.Fatalf("a file not in the base: %q %v", text, err)
	}
	for _, e := range []struct {
		name, base, path string
		want             error
	}{
		{"a folder", c.Base, "lib", files.ErrNotFile},
		{"a binary file", c.Base, "logo.png", files.ErrNotText},
		{"a path out of the checkout", c.Base, "../x", ErrInvalid},
		{"the top folder", c.Base, ".", ErrInvalid},
		{"a base that is no object id", "HEAD", "main.go", ErrInvalid},
		{"an option as the base", "--output=x", "main.go", ErrInvalid},
	} {
		if _, err := BaseText(wt, e.base, e.path); !errors.Is(err, e.want) {
			t.Errorf("%s: %v, want %v", e.name, err, e.want)
		}
	}
}

// TestBaseTextTakesPathsLiterally reads a file whose name is a pattern.
func TestBaseTextTakesPathsLiterally(t *testing.T) {
	app, _ := repo(t)
	write(t, app, "a*.go", "star\n")
	commit(t, app, "star")
	if text, err := BaseText(app, head(t, app), "a*.go"); err != nil || text != "star\n" {
		t.Fatalf("%q %v", text, err)
	}
	if text, err := BaseText(app, head(t, app), "*.go"); err != nil || text != "" {
		t.Fatalf("a pattern that matches files: %q %v", text, err)
	}
}

func TestParseDiffRefusesWhatGitDoesNotPrint(t *testing.T) {
	for _, out := range []string{
		":100644 100644 a b M",                     // no path
		"1\t2\tmain.go\x00",                        // a count with no entry
		":100644 100644 a b M\x00a\x001\tx\ta\x00", // a count that is no number
	} {
		if _, err := parseDiff(out); err == nil {
			t.Errorf("%q: no error", out)
		}
	}
}

func TestLastChange(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "a", "b"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "a", "f.txt"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	file, folder := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC), time.Date(2026, 12, 2, 9, 0, 0, 0, time.UTC)
	for name, at := range map[string]time.Time{"a/f.txt": file, "a/b": folder} {
		if err := os.Chtimes(filepath.Join(dir, name), at, at); err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		path string
		want time.Time
	}{
		{"a/f.txt", file},              // its own time
		{"a/b/gone.txt", folder},       // removed: its folder's
		{"a/b/c/gone/deep.go", folder}, // removed with its folders: the nearest one left
	} {
		if got := LastChange(dir, File{Path: tc.path}); !got.Equal(tc.want) {
			t.Errorf("LastChange(%s) = %v, want %v", tc.path, got, tc.want)
		}
	}
}

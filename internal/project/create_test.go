package project

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
)

func TestPlanAddTellsWhatAnAddDoes(t *testing.T) {
	gittest.Isolate(t)
	root := gittest.Dir(t)
	app := gittest.Repo(t, filepath.Join(root, "app"))
	wt := gittest.Worktree(t, app, filepath.Join(root, "app-feature"), "feature")
	tool := gittest.Repo(t, filepath.Join(root, "tool"))
	plain := filepath.Join(root, "notes")
	if err := os.MkdirAll(filepath.Join(plain, "inside"), 0o755); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(root, "file.txt")
	if err := os.WriteFile(file, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	r := newRegistry(t)
	if _, err := r.Add(tool, "Tool"); err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name, dir string
		want      Plan
	}{
		{"a repository", app, Plan{Dir: app, Name: "app", Way: WayAdd}},
		{"a folder in a repository", filepath.Join(app, "sub"), Plan{Dir: app, Name: "app", Way: WayAdd}},
		{"a linked worktree, by its main checkout", wt, Plan{Dir: app, Name: "app", Way: WayAdd}},
		{"a folder with no repository", plain, Plan{Dir: plain, Name: "notes", Way: WayInit}},
		{"a path not there yet", filepath.Join(root, "new", "thing") + "/", Plan{Dir: filepath.Join(root, "new", "thing"), Name: "thing", Way: WayMake}},
		{"a Project's checkout", tool, Plan{Dir: tool, Name: "Tool", Way: WayOpen}},
	}
	if err := os.MkdirAll(filepath.Join(app, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		got, err := r.PlanAdd(c.dir)
		if err != nil || got != c.want {
			t.Errorf("%s: %+v, %v; want %+v", c.name, got, err, c.want)
		}
	}

	refused := []struct{ name, dir, says string }{
		{"a file", file, "is a file"},
		{"a name in use", filepath.Join(root, "other", "tool"), "the name tool is in use"},
		{"a folder in a repository whose name is in use", filepath.Join(root, "elsewhere", "TOOL", "src"), "in use"},
		{"a path not there yet in a repository", filepath.Join(app, "new", "thing"), "is inside the repository " + app},
		{"the folder of the Projects", root, "holds repositories"},
		{"a folder with a repository in it", filepath.Join(root, "elsewhere"), "holds repositories"},
	}
	if err := os.MkdirAll(filepath.Join(gittest.Repo(t, filepath.Join(root, "elsewhere", "TOOL")), "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, c := range refused {
		got, err := r.PlanAdd(c.dir)
		if err != nil || got.Way != "" || !strings.Contains(got.Refused, c.says) || strings.HasPrefix(got.Refused, "invalid") || strings.HasPrefix(got.Refused, "conflict") {
			t.Errorf("%s: %+v, %v; want refused with %q", c.name, got, err, c.says)
		}
	}
	if _, err := r.PlanAdd("relative"); !errors.Is(err, ErrInvalid) {
		t.Errorf("a relative path: %v, want ErrInvalid", err)
	}
}

func TestCreateMakesTheFolderAndItsRepository(t *testing.T) {
	gittest.Isolate(t)
	dir := filepath.Join(gittest.Dir(t), "Projects", "new-tool")
	r := newRegistry(t)
	p, err := r.Create(dir, "")
	if err != nil {
		t.Fatal(err)
	}
	if p != (Project{Name: "new-tool", Dir: dir}) {
		t.Errorf("Create: %+v", p)
	}
	if main, err := MainCheckout(dir); err != nil || main != dir {
		t.Errorf("the new repository's main checkout: %q, %v", main, err)
	}
	o, err := r.Overview()
	if err != nil || len(o.Projects) != 1 || o.Projects[0].Error != "" || len(o.Projects[0].Worktrees) != 1 {
		t.Errorf("the list after Create: %+v, %v", o, err)
	}
}

func TestCreateKeepsAFoldersFiles(t *testing.T) {
	gittest.Isolate(t)
	dir := filepath.Join(gittest.Dir(t), "notes")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "todo.md"), []byte("keep\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := newRegistry(t).Create(dir, "Notes"); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(filepath.Join(dir, "todo.md")); err != nil || string(b) != "keep\n" {
		t.Errorf("the folder's file after Create: %q, %v", b, err)
	}
	if _, err := os.Stat(filepath.Join(dir, ".git")); err != nil {
		t.Errorf("no repository: %v", err)
	}
}

func TestCreateAddsARepositoryAsAddDoes(t *testing.T) {
	gittest.Isolate(t)
	app := gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	sub := filepath.Join(app, "sub")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	p, err := newRegistry(t).Create(sub, "")
	if err != nil || p != (Project{Name: "app", Dir: app}) {
		t.Errorf("Create in a repository: %+v, %v", p, err)
	}
	if _, err := os.Stat(filepath.Join(sub, ".git")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a repository was made inside the repository: %v", err)
	}
}

func TestCreateRefusesBeforeItMakesAnything(t *testing.T) {
	gittest.Isolate(t)
	root := gittest.Dir(t)
	tool := gittest.Repo(t, filepath.Join(root, "tool"))
	file := filepath.Join(root, "file.txt")
	if err := os.WriteFile(file, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(tool, "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	r := newRegistry(t)
	if _, err := r.Add(tool, ""); err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name, dir, as string
		want          error
	}{
		{"a name in use", filepath.Join(root, "other", "tool"), "", ErrConflict},
		{"a new folder in a repository", filepath.Join(tool, "lib", "new"), "", ErrInvalid},
		{"a name given that is in use", filepath.Join(root, "fresh"), "TOOL", ErrConflict},
		{"a bad name", filepath.Join(root, "fresh"), "a/b", ErrInvalid},
		{"a Project already", filepath.Join(tool, "src"), "", ErrConflict},
		{"a file", file, "", ErrInvalid},
		{"a relative path", "fresh", "", ErrInvalid},
		{"a folder of repositories", root, "", ErrInvalid},
	}
	for _, c := range cases {
		if _, err := r.Create(c.dir, c.as); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", c.name, err, c.want)
		}
	}
	for _, dir := range []string{filepath.Join(root, "other"), filepath.Join(root, "fresh"), filepath.Join(tool, "lib")} {
		if _, err := os.Stat(dir); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("%s was made: %v", dir, err)
		}
	}
	if _, err := os.Stat(filepath.Join(root, ".git")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a repository was made around the repositories: %v", err)
	}
	if o, _ := r.Overview(); len(o.Projects) != 1 {
		t.Errorf("the list changed: %+v", o.Projects)
	}
}

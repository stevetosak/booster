package project

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
)

// TestImport lays out a folder of Projects with main
// checkouts, a worktree beside its main checkout, a worktree whose main
// checkout is elsewhere, a folder that is not a repository, a name that is
// taken, and a plain file.
func TestImport(t *testing.T) {
	gittest.Isolate(t)
	active, elsewhere := gittest.Dir(t), gittest.Dir(t)
	app := gittest.Repo(t, filepath.Join(active, "app"))
	appWT := gittest.Worktree(t, app, filepath.Join(active, "app-feature"), "feature")
	lib := gittest.Repo(t, filepath.Join(active, "lib"))
	tool := gittest.Repo(t, filepath.Join(elsewhere, "tool"))
	toolWT := gittest.Worktree(t, tool, filepath.Join(active, "tool-fix"), "fix")
	notes := filepath.Join(active, "notes")
	if err := os.Mkdir(notes, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(active, "README"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	r := newRegistry(t)
	libElsewhere := gittest.Repo(t, filepath.Join(elsewhere, "lib"))
	if _, err := r.Add(libElsewhere, ""); err != nil {
		t.Fatal(err)
	}

	rep, err := r.Import(active)
	if err != nil {
		t.Fatal(err)
	}
	wantAdded := []Project{{"app", app}, {"tool", tool}}
	wantFolded := []Folded{{appWT, "app"}, {toolWT, "tool"}}
	wantSkipped := []Skipped{
		{lib, "the name lib is in use by " + libElsewhere},
		{notes, "not a git repository"},
	}
	if !reflect.DeepEqual(rep.Added, wantAdded) || !reflect.DeepEqual(rep.Folded, wantFolded) || !reflect.DeepEqual(sortedSkips(rep.Skipped), wantSkipped) {
		t.Fatalf("first import:\n added %+v\nfolded %+v\nskipped %+v", rep.Added, rep.Folded, rep.Skipped)
	}
	o, err := r.Overview()
	if err != nil || len(o.Projects) != 3 || o.Import == nil || o.Import.Dir != active || !o.Import.At.Equal(rep.At) {
		t.Fatalf("after the import: %+v, %v", o, err)
	}

	// A second run registers nothing twice.
	rep, err = r.Import(active)
	if err != nil {
		t.Fatal(err)
	}
	if len(rep.Added) != 0 || !reflect.DeepEqual(rep.Folded, wantFolded) || len(rep.Skipped) != 3 {
		t.Fatalf("second import: %+v", rep)
	}
	if o, _ := r.Overview(); len(o.Projects) != 3 {
		t.Fatalf("after the second import: %d Projects, want 3", len(o.Projects))
	}
}

func TestImportNeedsAnAbsoluteFolder(t *testing.T) {
	if _, err := newRegistry(t).Import("code"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("Import of a relative path: %v, want ErrInvalid", err)
	}
}

// TestImportPicked: the plan changes nothing, and of the picked ones the one
// that went away in the meantime does not keep the others back.
func TestImportPicked(t *testing.T) {
	gittest.Isolate(t)
	code, elsewhere := gittest.Dir(t), gittest.Dir(t)
	at := map[string]string{}
	for _, name := range []string{"buoy", "crane", "dock", "pier", "quay"} {
		at[name] = gittest.Repo(t, filepath.Join(code, name))
	}
	gittest.Worktree(t, at["pier"], filepath.Join(code, "pier-fix"), "fix")
	if err := os.Mkdir(filepath.Join(code, "notes"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(at["quay"], filepath.Join(code, "quay-link")); err != nil {
		t.Fatal(err)
	}
	r := newRegistry(t)
	taken := gittest.Repo(t, filepath.Join(elsewhere, "crane"))
	for _, dir := range []string{at["buoy"], taken} {
		if _, err := r.Add(dir, ""); err != nil {
			t.Fatal(err)
		}
	}

	plan, err := r.PlanImport(code + "/")
	want := ImportPlan{Dir: code, Repositories: []Importable{
		{Name: "buoy", Dir: at["buoy"], Project: "buoy"},
		{Name: "crane", Dir: at["crane"], Refused: "the name crane is in use by " + taken},
		{Name: "dock", Dir: at["dock"]}, {Name: "pier", Dir: at["pier"]}, {Name: "quay", Dir: at["quay"]},
	}}
	if err != nil || !reflect.DeepEqual(plan, want) {
		t.Fatalf("PlanImport:\n%+v, %v, want\n%+v", plan, err, want)
	}
	if o, err := r.Overview(); err != nil || len(o.Projects) != 2 || o.Import != nil {
		t.Fatalf("the plan changed the list: %+v, %v", o, err)
	}

	if err := os.RemoveAll(at["dock"]); err != nil {
		t.Fatal(err)
	}
	rep, err := r.ImportPicked(code, []string{at["dock"], at["crane"], at["quay"], taken})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(rep.Added, []Project{{"quay", at["quay"]}}) {
		t.Errorf("added %+v, want quay alone", rep.Added)
	}
	wantSkipped := []Skipped{
		{at["dock"], "no repository of " + code + " is there"},
		{at["crane"], "the name crane is in use by " + taken},
		{taken, "no repository of " + code + " is there"},
	}
	if !reflect.DeepEqual(rep.Skipped, wantSkipped) {
		t.Errorf("skipped %+v, want %+v", rep.Skipped, wantSkipped)
	}
	if list, err := r.List(); err != nil || len(list) != 3 {
		t.Errorf("the Projects: %+v, %v", list, err)
	}
	if rep, err := r.ImportPicked(code, nil); err != nil || len(rep.Added) != 0 {
		t.Errorf("with none picked: %+v, %v", rep, err)
	}
}

func TestPlanImportRefusesAFolderThatItCannotRead(t *testing.T) {
	r := newRegistry(t)
	if _, err := r.PlanImport("code"); !errors.Is(err, ErrInvalid) {
		t.Errorf("a relative path: %v", err)
	}
	if _, err := r.PlanImport(filepath.Join(t.TempDir(), "gone")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("a folder that is not there: %v", err)
	}
}

func TestMostHome(t *testing.T) {
	for _, c := range []struct {
		dirs []string
		want string
	}{
		{nil, "/home/op"},
		{[]string{"/home/op/a/x", "/home/op/b/y", "/home/op/b/z"}, "/home/op/b"},
		{[]string{"/home/op/a/x", "/home/op/b/y"}, "/home/op/a"},
	} {
		if got := MostHome(c.dirs, "/home/op"); got != c.want {
			t.Errorf("MostHome(%v) = %s, want %s", c.dirs, got, c.want)
		}
	}
}

// sortedSkips orders the skipped folders by path: main checkouts and other
// folders are reported in different passes.
func sortedSkips(s []Skipped) []Skipped {
	out := slices.Clone(s)
	slices.SortFunc(out, func(a, b Skipped) int { return strings.Compare(a.Dir, b.Dir) })
	return out
}

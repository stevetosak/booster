package project

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
)

// listOf writes projects.json as an edit by hand, or an older booster, does:
// each Project as "name" or "name=folder", its checkout not there.
func listOf(t *testing.T, r *Registry, projects ...string) {
	t.Helper()
	f := registryFile{Version: fileVersion}
	for _, p := range projects {
		name, dir, _ := strings.Cut(p, "=")
		if dir == "" {
			dir = "/nowhere/" + name
		}
		f.Projects = append(f.Projects, Project{Name: name, Dir: dir})
	}
	b, err := json.Marshal(f)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(r.path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(r.path, b, 0o600); err != nil {
		t.Fatal(err)
	}
}

func marksPath(r *Registry) string { return filepath.Join(filepath.Dir(r.path), marksName) }

// marksNow gives each Project's mark by its name; every Project must have one.
func marksNow(t *testing.T, r *Registry) map[string]Mark {
	t.Helper()
	o, err := r.Overview()
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]Mark{}
	for _, p := range o.Projects {
		if p.Mark == nil {
			t.Fatalf("%s has no mark", p.Name)
		}
		out[p.Name] = *p.Mark
	}
	return out
}

func TestLettersOfAName(t *testing.T) {
	for _, c := range []struct{ name, want string }{
		{"harbor", "ha hr hb ho hr h2 h3"},
		{"sky-atlas", "sa sk sy sa st sl sa ss s2"},
		{"skyAtlas", "sa sk"}, // a capital letter in a name begins a word
		{"HTTP", "ht ht hp h2"},
		{"shop.example", "se sh so"},
		{"Čamec", "ča čm"},
		{"x", "x2 x3 x4"},
		{"2048", "20 24 28"},
		{"--", "?2 ?3"},
	} {
		var got []string
		for l := range lettersOf(c.name) {
			if got = append(got, l); len(got) == len(strings.Fields(c.want)) {
				break
			}
		}
		if strings.Join(got, " ") != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

func TestNoTwoProjectsHaveTheSameLetters(t *testing.T) {
	r := newRegistry(t)
	var names []string
	for i := range 60 { // more than one name has letters for
		names = append(names, fmt.Sprintf("test%d", i))
	}
	listOf(t, r, names...)
	seen := map[string]string{}
	for name, m := range marksNow(t, r) {
		if other := seen[m.Letters]; other != "" {
			t.Errorf("%s and %s both have %s", name, other, m.Letters)
		}
		seen[m.Letters] = name
	}
}

func TestAColourComesAgainOnlyAfterTheLast(t *testing.T) {
	r := newRegistry(t)
	var names []string
	for i := range markColours + 3 {
		names = append(names, string(rune('a'+i))+"-project")
	}
	listOf(t, r, names...)
	marks := marksNow(t, r)
	for i, name := range names {
		if marks[name].Colour != i%markColours {
			t.Errorf("Project %d has the colour %d, want %d", i+1, marks[name].Colour, i%markColours)
		}
	}
}

func TestAMarkStaysAsTheListChanges(t *testing.T) {
	gittest.Isolate(t)
	root := gittest.Dir(t)
	r := newRegistry(t)
	for _, name := range []string{"harbor", "ledger", "atlas"} {
		if _, err := r.Add(gittest.Repo(t, filepath.Join(root, name)), ""); err != nil {
			t.Fatal(err)
		}
	}
	want := marksNow(t, r)
	if !maps.Equal(want, map[string]Mark{"harbor": {"ha", 0}, "ledger": {"le", 1}, "atlas": {"at", 2}}) {
		t.Fatalf("the first marks: %v", want)
	}
	same := func(after string) {
		t.Helper()
		got := marksNow(t, r)
		for name, m := range want {
			if got[name] != m {
				t.Errorf("after %s, %s has %v, want %v", after, name, got[name], m)
			}
		}
	}

	if err := r.Move("atlas", 0); err != nil {
		t.Fatal(err)
	}
	same("a new order")
	gittest.Repo(t, filepath.Join(root, "many", "hangar")) // would take ha
	if _, err := r.Import(filepath.Join(root, "many")); err != nil {
		t.Fatal(err)
	}
	same("an import")
	if got := marksNow(t, r)["hangar"]; got != (Mark{"hn", 3}) {
		t.Errorf("the imported Project has %v, want its next free letters and the next colour", got)
	}
	r = NewRegistry(r.path)
	same("a new start")
	if d, err := r.Get("ledger"); err != nil || d.Mark == nil || *d.Mark != want["ledger"] {
		t.Errorf("Get: %+v, %v", d.Mark, err)
	}
}

func TestAProjectThatComesBackHasItsMarkAgain(t *testing.T) {
	r := newRegistry(t)
	listOf(t, r, "harbor", "ledger")
	want := marksNow(t, r)
	listOf(t, r, "ledger")
	marksNow(t, r)
	listOf(t, r, "ledger", "hangar") // harbor's letters and colour stay its own
	if got := marksNow(t, r)["hangar"]; got != (Mark{"hn", 2}) {
		t.Errorf("a new Project after a removed one has %v", got)
	}
	listOf(t, r, "harbor", "hangar", "ledger")
	if got := marksNow(t, r); got["harbor"] != want["harbor"] || got["ledger"] != want["ledger"] {
		t.Errorf("back: %v, want %v", got, want)
	}
}

func TestAMarkFollowsItsProject(t *testing.T) {
	r := newRegistry(t)
	listOf(t, r, "harbor=/src/harbor", "ledger")
	want := marksNow(t, r)["harbor"]
	listOf(t, r, "ledger", "Harbor=/elsewhere/harbor") // the checkout moved
	if got := marksNow(t, r)["Harbor"]; got != want {
		t.Errorf("in another folder: %v, want %v", got, want)
	}
	listOf(t, r, "ledger", "marina=/elsewhere/harbor") // a new name by hand
	if got := marksNow(t, r)["marina"]; got != want {
		t.Errorf("with another name: %v, want %v", got, want)
	}
	// The old name is now another Project's, before the one that has the mark.
	listOf(t, r, "harbor=/src/new", "marina=/elsewhere/harbor", "ledger")
	if got := marksNow(t, r); got["marina"] != want || got["harbor"] == want {
		t.Errorf("a new Project took the mark: %v", got)
	}
}

func TestMarksThatCannotBeReadStayAsTheyAre(t *testing.T) {
	for name, text := range map[string]string{"broken": `{"version": 1, "marks": [`, "of a later booster": `{"version": 2}`} {
		r := newRegistry(t)
		listOf(t, r, "harbor")
		if err := os.WriteFile(marksPath(r), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		o, err := r.Overview()
		if err != nil || len(o.Projects) != 1 || o.Projects[0].Mark != nil {
			t.Errorf("%s: %+v, %v; want the Project with no mark", name, o.Projects, err)
		}
		if b, _ := os.ReadFile(marksPath(r)); string(b) != text {
			t.Errorf("%s: the file is now %q", name, b)
		}
	}
}

func TestAMarkIsWrittenOnce(t *testing.T) {
	r := newRegistry(t)
	listOf(t, r, "harbor")
	marksNow(t, r)
	before, err := os.Stat(marksPath(r))
	if err != nil {
		t.Fatal(err)
	}
	marksNow(t, r)
	after, err := os.Stat(marksPath(r))
	if err != nil || !os.SameFile(before, after) {
		t.Errorf("a read of the list wrote the marks again: %v", err)
	}
}

// The page draws a mark by the place of its colour, so both must have as many.
func TestThePageHasEveryColour(t *testing.T) {
	ts, err := os.ReadFile("../../frontend/src/marks.ts")
	if err != nil {
		t.Fatal(err)
	}
	if n := strings.Count(string(ts), "\n  colour(\""); n != markColours {
		t.Errorf("the page has %d colours, the core gives %d", n, markColours)
	}
}

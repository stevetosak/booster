package core

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/session"
)

// TestWhatTwoSessionsWroteInACheckout: the last write counts over every
// session, also a second write of an older file and one by a session that runs
// elsewhere, and each session keeps the order of its own files.
func TestWhatTwoSessionsWroteInACheckout(t *testing.T) {
	p, info, app, wt := searchProject(t)
	c := NewClient(p)
	var ids []string
	for _, dir := range []string{wt, wt, app} {
		s, err := c.Create(session.Spec{Kind: "agent", Dir: dir})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, s.ID)
	}
	if err := os.Mkdir(filepath.Join(wt, "docs"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"a.go", "docs/b.md", "c.go", "gone.go"} {
		writeFile(t, wt, name, "x")
	}
	linked := filepath.Join(t.TempDir(), "linked")
	if err := os.Symlink(wt, linked); err != nil {
		t.Fatal(err)
	}
	inner := gittest.Worktree(t, app, filepath.Join(wt, "inner"), "inner") // a checkout inside another one
	writeFile(t, inner, "own.go", "x")
	wrote := func(i int, paths ...string) {
		t.Helper()
		for _, path := range paths {
			if err := c.ReportWork(context.Background(), ids[i], agentwork.Report{Files: []string{path}}); err != nil {
				t.Fatal(err)
			}
		}
	}
	read := func(dir string) (here writtenHere) {
		t.Helper()
		code, body := pageCall(t, info, http.MethodGet, "/api/projects/app/written?"+url.Values{"dir": {dir}}.Encode(), nil)
		if code != http.StatusOK || json.Unmarshal(body, &here) != nil {
			t.Fatalf("written in %s: %d %s", dir, code, body)
		}
		return here
	}
	if code, body := pageCall(t, info, http.MethodGet, "/api/projects/app/written?"+url.Values{"dir": {wt}}.Encode(), nil); code != http.StatusOK || string(body) != `{"sessions":[]}`+"\n" {
		t.Errorf("before the first write: %d %s", code, body)
	}

	wrote(0, filepath.Join(wt, "docs/b.md"), filepath.Join(wt, "a.go"), filepath.Join(app, "main.go"), filepath.Join(inner, "own.go"), "/elsewhere/x.go")
	wrote(1, filepath.Join(linked, "c.go"), filepath.Join(wt, "a.go"), filepath.Join(wt, "gone.go"))
	if err := os.Remove(filepath.Join(wt, "gone.go")); err != nil {
		t.Fatal(err)
	}
	want := writtenHere{Last: "a.go", Sessions: []sessionWrites{{ids[0], []string{"docs/b.md", "a.go"}}, {ids[1], []string{"c.go", "a.go"}}}}
	if got := read(wt); !reflect.DeepEqual(got, want) {
		t.Errorf("\n got %+v\nwant %+v", got, want)
	}
	wrote(0, filepath.Join(wt, "docs/b.md")) // its first file again
	want.Last = "docs/b.md"
	if got := read(wt); !reflect.DeepEqual(got, want) {
		t.Errorf("after a second write of the first file:\n got %+v\nwant %+v", got, want)
	}
	wrote(2, filepath.Join(wt, "new.go"))
	if got := read(wt); got.Last != "new.go" || len(got.Sessions) != 3 {
		t.Errorf("after a write from the main checkout: %+v", got)
	}
	if got := read(app); got.Last != "main.go" || len(got.Sessions) != 1 {
		t.Errorf("the main checkout: %+v", got)
	}
	if got := read(inner); got.Last != "own.go" {
		t.Errorf("the checkout inside another one: %+v", got)
	}

	for what, path := range map[string]string{
		"a folder that is no checkout":    "/api/projects/app/written?" + url.Values{"dir": {filepath.Dir(app)}}.Encode(),
		"no folder":                       "/api/projects/app/written",
		"a Project that the core has not": "/api/projects/none/written?" + url.Values{"dir": {wt}}.Encode(),
	} {
		if code, body := pageCall(t, info, http.MethodGet, path, nil); code != http.StatusNotFound {
			t.Errorf("%s: %d %s, want 404", what, code, body)
		}
	}
}

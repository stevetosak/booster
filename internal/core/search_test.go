package core

import (
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/recent"
	"github.com/stevetosak/booster/internal/search"
	"github.com/stevetosak/booster/internal/session"
)

// searchProject is a core with the Project app (main.go committed) and its
// worktree on feature, which adds new.go.
func searchProject(t *testing.T) (p Paths, info Info, app, wt string) {
	t.Helper()
	gittest.Isolate(t)
	base := gittest.Dir(t)
	app = gittest.Repo(t, filepath.Join(base, "app"))
	writeFile(t, app, "main.go", "package main\n\nfunc hello() {}\n")
	gittest.Run(t, app, "add", "main.go")
	gittest.Run(t, app, "commit", "-q", "-m", "main.go")
	wt = gittest.Worktree(t, app, filepath.Join(base, "app-feature"), "feature")
	writeFile(t, wt, "new.go", "package main // Hello\n")
	p, _, info = startCore(t)
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	return p, info, app, wt
}

func writeFile(t *testing.T, dir, name, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestPathsAndFindInACheckout(t *testing.T) {
	_, info, app, wt := searchProject(t)
	at := func(route, dir string, q url.Values) string {
		q.Set("dir", dir)
		return "/api/projects/app/" + route + "?" + q.Encode()
	}
	code, body := pageCall(t, info, http.MethodGet, at("paths", wt, url.Values{}), nil)
	var paths []string
	if code != http.StatusOK || json.Unmarshal(body, &paths) != nil || !slices.Equal(paths, []string{"main.go", "new.go"}) {
		t.Fatalf("paths: %d %s", code, body)
	}
	code, body = pageCall(t, info, http.MethodGet, at("find", wt, url.Values{"text": {"hello"}}), nil)
	var found search.Found
	if code != http.StatusOK || json.Unmarshal(body, &found) != nil || len(found.Hits) != 2 {
		t.Fatalf("find hello, ignoring the case: %d %s", code, body)
	}
	code, body = pageCall(t, info, http.MethodGet, at("find", wt, url.Values{"text": {"Hello"}, "case": {"1"}}), nil)
	if code != http.StatusOK || json.Unmarshal(body, &found) != nil || len(found.Hits) != 1 || found.Hits[0].Path != "new.go" {
		t.Fatalf("find Hello, matching the case: %d %s", code, body)
	}
	for _, c := range []struct {
		name, path string
		want       int
	}{
		{"a regular expression that does not parse", at("find", wt, url.Values{"text": {"("}, "regex": {"1"}}), http.StatusBadRequest},
		{"a folder that is no checkout of the Project", at("paths", filepath.Dir(app), url.Values{}), http.StatusNotFound},
		{"a Project that is not there", "/api/projects/none/find?" + url.Values{"dir": {wt}, "text": {"x"}}.Encode(), http.StatusNotFound},
	} {
		if code, body := pageCall(t, info, http.MethodGet, c.path, nil); code != c.want {
			t.Errorf("%s: %d %s, want %d", c.name, code, body, c.want)
		}
	}
}

func TestRecentKeepsSessionsFilesAndFolders(t *testing.T) {
	p, info, app, wt := searchProject(t)
	c := NewClient(p)
	first, err := c.Create(session.Spec{Kind: "echo", Dir: app})
	if err != nil {
		t.Fatal(err)
	}
	second, err := c.Create(session.Spec{Kind: "echo", Dir: wt})
	if err != nil {
		t.Fatal(err)
	}
	l := listen(t, info)
	l.send(`{"type":"focus","session":"` + first.ID + `"}`)
	l.send(`{"type":"focus","session":""}`) // the window lost the focus: not a session
	l.send(`{"type":"focus","session":"` + second.ID + `"}`)
	if code, body := pageCall(t, info, http.MethodPost, "/api/recent/files", recentFile{Project: "app", Dir: wt, Path: "new.go"}); code != http.StatusOK {
		t.Fatalf("record a file: %d %s", code, body)
	}
	if code, _ := pageCall(t, info, http.MethodPost, "/api/recent/files", recentFile{Project: "app", Dir: "here", Path: "new.go"}); code != http.StatusBadRequest {
		t.Errorf("a file of a relative checkout: %d, want 400", code)
	}

	var got recent.List
	read := func() []string {
		got = recent.List{}
		if code := call(t, p, http.MethodGet, "/api/recent", nil, &got); code != http.StatusOK {
			t.Fatalf("recent: %d", code)
		}
		var ids []string
		for _, s := range got.Sessions {
			ids = append(ids, s.ID)
		}
		return ids
	}
	deadline := time.Now().Add(5 * time.Second)
	for !slices.Equal(read(), []string{second.ID, first.ID}) {
		if time.Now().After(deadline) {
			t.Fatalf("recent sessions = %+v, want the second, then the first", got.Sessions)
		}
		time.Sleep(20 * time.Millisecond)
	}
	if len(got.Files) != 1 || got.Files[0] != (recent.File{Project: "app", Dir: wt, Path: "new.go", At: got.Files[0].At}) {
		t.Errorf("recent files = %+v, want new.go of the worktree", got.Files)
	}
	if len(got.Folders) != 2 || got.Folders[0].Dir != wt || got.Folders[1].Dir != app {
		t.Errorf("recent folders = %+v, want the worktree, then app: the sessions started there", got.Folders)
	}
	if err := c.Close(second.ID); err != nil {
		t.Fatal(err)
	}
	if ids := read(); !slices.Equal(ids, []string{first.ID}) {
		t.Errorf("after the second ended, recent sessions = %q, want only the first", ids)
	}
}

func TestChangedListsWhatTheAgentsTouchedLast(t *testing.T) {
	p, info, app, wt := searchProject(t)
	writeFile(t, wt, "older.go", "package main\n")
	writeFile(t, app, "main-only.txt", "no session in the main checkout\n")
	now := time.Now()
	for name, at := range map[string]time.Time{"older.go": now.Add(-time.Hour), "new.go": now.Add(-time.Minute)} {
		if err := os.Chtimes(filepath.Join(wt, name), at, at); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := NewClient(p).Create(session.Spec{Kind: "echo", Dir: filepath.Join(wt)}); err != nil {
		t.Fatal(err)
	}
	code, body := pageCall(t, info, http.MethodGet, "/api/changed", nil)
	var got []changedFile
	if code != http.StatusOK || json.Unmarshal(body, &got) != nil {
		t.Fatalf("changed: %d %s", code, body)
	}
	var paths []string
	for _, f := range got {
		paths = append(paths, f.Path)
		if f.Project != "app" || f.Dir != wt || f.Branch != "feature" || f.At.IsZero() {
			t.Errorf("%s: %+v, want it in app's worktree on feature, with a time", f.Path, f)
		}
	}
	if !slices.Equal(paths, []string{"new.go", "older.go"}) {
		t.Errorf("changed = %q, want the newest first and nothing of a checkout without a session", paths)
	}
}

func TestFoldersAreCompleted(t *testing.T) {
	_, info, app, wt := searchProject(t)
	plain := filepath.Join(filepath.Dir(app), "apple")
	if err := os.Mkdir(plain, 0o755); err != nil {
		t.Fatal(err)
	}
	code, body := pageCall(t, info, http.MethodGet, "/api/folders?"+url.Values{"prefix": {filepath.Join(filepath.Dir(app), "ap")}}.Encode(), nil)
	var got []folder
	if code != http.StatusOK || json.Unmarshal(body, &got) != nil {
		t.Fatalf("folders: %d %s", code, body)
	}
	want := []folder{
		{Folder: search.Folder{Dir: app, Repo: true}, Project: "app"},
		{Folder: search.Folder{Dir: wt, Repo: true}, Project: "app"},
		{Folder: search.Folder{Dir: plain}},
	}
	if !slices.Equal(got, want) {
		t.Errorf("folders = %+v, want %+v", got, want)
	}
	if code, _ := pageCall(t, info, http.MethodGet, "/api/folders?prefix=rel", nil); code != http.StatusBadRequest {
		t.Errorf("a relative prefix: %d, want 400", code)
	}
	code, body = pageCall(t, info, http.MethodGet, "/api/folders?"+url.Values{"prefix": {filepath.Join(app, "gone", "x")}}.Encode(), nil)
	if code != http.StatusOK || string(body) != "[]\n" {
		t.Errorf("a parent that is not there: %d %q, want 200 and an empty list", code, body)
	}
}

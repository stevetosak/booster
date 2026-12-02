package core

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"testing"

	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/gittest"
)

// pageCall makes a request as the window's page does: over TCP with the
// token and the page's Origin.
func pageCall(t *testing.T, info Info, method, path string, in any) (int, []byte) {
	t.Helper()
	var body io.Reader
	if in != nil {
		b, _ := json.Marshal(in)
		body = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, "http://"+info.Addr+path, body)
	req.Header.Set("Origin", testOrigin)
	req.Header.Set("Authorization", "Bearer "+info.Token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, out
}

// TestFilesOfAWorktree lists, reads and saves a file of a Project's linked
// worktree, as the code room does, and checks what the API refuses.
func TestFilesOfAWorktree(t *testing.T) {
	gittest.Isolate(t)
	base := gittest.Dir(t)
	app := gittest.Repo(t, filepath.Join(base, "app"))
	wt := gittest.Worktree(t, app, filepath.Join(base, "app-feature"), "feature")
	if err := os.WriteFile(filepath.Join(wt, "main.go"), []byte("package main\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	p, _, info := startCore(t)
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	at := func(route, dir, path string) string {
		return "/api/projects/app/" + route + "?" + url.Values{"dir": {dir}, "path": {path}}.Encode()
	}

	code, body := pageCall(t, info, http.MethodGet, at("files", wt, ""), nil)
	var entries []files.Entry
	if code != http.StatusOK || json.Unmarshal(body, &entries) != nil || len(entries) != 1 || entries[0].Name != "main.go" {
		t.Fatalf("list: %d %s", code, body)
	}
	code, body = pageCall(t, info, http.MethodGet, at("file", wt, "main.go"), nil)
	var read files.File
	if code != http.StatusOK || json.Unmarshal(body, &read) != nil || read.Text != "package main\n" {
		t.Fatalf("read: %d %s", code, body)
	}
	code, body = pageCall(t, info, http.MethodPut, at("file", wt, "main.go"), saveRequest{Text: "package app\n", Base: read.Version})
	var saved files.File
	if code != http.StatusOK || json.Unmarshal(body, &saved) != nil || saved.Version == read.Version {
		t.Fatalf("save: %d %s", code, body)
	}
	if b, _ := os.ReadFile(filepath.Join(wt, "main.go")); string(b) != "package app\n" {
		t.Fatalf("on disk after the save: %q", b)
	}

	for _, c := range []struct {
		name, method, path string
		in                 any
		want               int
	}{
		{"a save from an old version", http.MethodPut, at("file", wt, "main.go"), saveRequest{Text: "x", Base: read.Version}, http.StatusConflict},
		{"a folder that is no checkout", http.MethodGet, at("files", base, ""), nil, http.StatusNotFound},
		{"a relative folder", http.MethodGet, at("files", "app", ""), nil, http.StatusNotFound},
		{"another Project", http.MethodGet, "/api/projects/lib/files?dir=" + url.QueryEscape(wt), nil, http.StatusNotFound},
		{"a path out of the checkout", http.MethodGet, at("file", wt, "../app/x"), nil, http.StatusBadRequest},
		{"a file that is not there", http.MethodGet, at("file", wt, "gone.go"), nil, http.StatusNotFound},
		{"a save with no body", http.MethodPut, at("file", wt, "main.go"), nil, http.StatusBadRequest},
	} {
		if code, body := pageCall(t, info, c.method, c.path, c.in); code != c.want {
			t.Errorf("%s: %d %s, want %d", c.name, code, body, c.want)
		}
	}
}

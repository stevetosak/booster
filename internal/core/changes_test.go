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

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/changes"
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/session"
)

// changesCore is a core with the Project app, whose worktree on feature
// changes nothing yet, and a window that shows the worktree's changes.
func changesCore(t *testing.T, busyEvery time.Duration) (c *Client, info Info, l *listener, wt string) {
	t.Helper()
	gittest.Isolate(t)
	base := gittest.Dir(t)
	app := gittest.Repo(t, filepath.Join(base, "app"))
	if err := os.WriteFile(filepath.Join(app, "main.go"), []byte("package main\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gittest.Run(t, app, "add", "main.go")
	gittest.Run(t, app, "commit", "-q", "-m", "main.go")
	wt = gittest.Worktree(t, app, filepath.Join(base, "app-feature"), "feature")
	p, _, info := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) { c.BusyEvery = busyEvery })
	c = NewClient(p)
	if _, err := c.AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	l = listen(t, info)
	show, _ := json.Marshal(windowMessage{Type: "changes", Project: "app", Dir: wt})
	l.send(string(show))
	l.until("the first changes", func(e event) bool {
		return e.Type == "changes" && e.Dir == wt && e.Since == "main" && len(e.Files) == 0 && e.Error == ""
	})
	return c, info, l, wt
}

// changed waits for the changes in which these files are new.
func (l *listener) changed(wt string, paths ...string) event {
	l.t.Helper()
	return l.until("the changes "+filepath.Join(paths...), func(e event) bool {
		var got []string
		for _, f := range e.Files {
			got = append(got, f.Path)
		}
		return e.Type == "changes" && e.Dir == wt && slices.Equal(got, paths)
	})
}

func working(c *Client, l *listener, id string, report agentstate.Event, state agentstate.State) {
	l.t.Helper()
	if err := c.Report(l.ctx, id, agentstate.Report{Event: report}); err != nil {
		l.t.Fatal(err)
	}
	l.until("the agent "+string(state), func(e event) bool {
		return len(e.Sessions) == 1 && e.Sessions[0].Project == "app" && e.Sessions[0].Status != nil && e.Sessions[0].Status.State == state
	})
}

// TestChangesReachTheWindow: the window names the checkout whose changes it
// shows and gets them again after a save and when an agent ends its turn.
func TestChangesReachTheWindow(t *testing.T) {
	c, info, l, wt := changesCore(t, time.Hour) // no reads while the agent works
	at := func(route string, q url.Values) string {
		q.Set("dir", wt)
		return "/api/projects/app/" + route + "?" + q.Encode()
	}

	if code, body := pageCall(t, info, http.MethodPut, at("file", url.Values{"path": {"saved.go"}}), saveRequest{Text: "package main\n"}); code != http.StatusOK {
		t.Fatalf("save: %d %s", code, body)
	}
	e := l.changed(wt, "saved.go")
	if f := e.Files[0]; f.Status != changes.Untracked || f.Added != 1 {
		t.Fatalf("the saved file: %+v", f)
	}

	s, err := c.Create(session.Spec{Kind: "agent", Dir: wt})
	if err != nil {
		t.Fatal(err)
	}
	working(c, l, s.ID, agentstate.Prompted, agentstate.Working)
	if err := os.WriteFile(filepath.Join(wt, "main.go"), []byte("package app\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	working(c, l, s.ID, agentstate.Finished, agentstate.Idle)
	e = l.changed(wt, "main.go", "saved.go")

	// The same in one read, for what follows no checkout.
	var once changes.Changes
	code, body := pageCall(t, info, http.MethodGet, at("changes", url.Values{}), nil)
	if code != http.StatusOK || json.Unmarshal(body, &once) != nil || once.Since != "main" || len(once.Files) != 2 || once.Files[0].Path != "main.go" {
		t.Errorf("one read of the changes: %d %s", code, body)
	}
	if code, body := pageCall(t, info, http.MethodGet, "/api/projects/app/changes?dir=/nowhere", nil); code != http.StatusNotFound {
		t.Errorf("the changes of no checkout: %d %s", code, body)
	}

	var base baseText
	code, body = pageCall(t, info, http.MethodGet, at("base", url.Values{"path": {"main.go"}, "base": {e.Base}}), nil)
	if code != http.StatusOK || json.Unmarshal(body, &base) != nil || base.Text != "package main\n" {
		t.Fatalf("the base of main.go: %d %s", code, body)
	}
	for _, b := range []struct {
		name string
		q    url.Values
		want int
	}{
		{"a file not in the base", url.Values{"path": {"saved.go"}, "base": {e.Base}}, http.StatusOK},
		{"a base by name", url.Values{"path": {"main.go"}, "base": {"main"}}, http.StatusBadRequest},
		{"a path out of the checkout", url.Values{"path": {"../x"}, "base": {e.Base}}, http.StatusBadRequest},
	} {
		if code, body := pageCall(t, info, http.MethodGet, at("base", b.q), nil); code != b.want {
			t.Errorf("%s: %d %s, want %d", b.name, code, body, b.want)
		}
	}
}

// TestChangesWhileAnAgentWorks: the changes of a checkout in which an agent
// works are read again every few seconds, in folders no window watches.
func TestChangesWhileAnAgentWorks(t *testing.T) {
	c, _, l, wt := changesCore(t, 50*time.Millisecond)
	s, err := c.Create(session.Spec{Kind: "agent", Dir: wt})
	if err != nil {
		t.Fatal(err)
	}
	working(c, l, s.ID, agentstate.Prompted, agentstate.Working)
	if err := os.WriteFile(filepath.Join(wt, "new.go"), []byte("package main\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	l.changed(wt, "new.go")
}

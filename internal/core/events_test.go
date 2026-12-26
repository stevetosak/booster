package core

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/changes"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/results"
	"github.com/stevetosak/booster/internal/session"
)

type event struct {
	Type    string
	Session string
	Dir     string   // files, changes
	Paths   []string // files
	// changes
	Base, Since, Error string
	Files              []changes.File
	// settings
	Settings json.RawMessage
	Fault    string
	// themes
	Themes   []struct{ ID string }
	Projects []struct {
		Name      string
		Worktrees []struct{ Branch string }
	}
	Sessions []struct {
		ID, Name, Project, Branch string
		Status                    *agentstate.Status
	}
	Finished []feed.Finished
	Results  []results.Waiting
	Offers   []offers.Offer
}

type listener struct {
	t    *testing.T
	ctx  context.Context
	conn *websocket.Conn
}

func listen(t *testing.T, info Info) *listener {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	t.Cleanup(cancel)
	conn, _, err := websocket.Dial(ctx, "ws://"+info.Addr+"/api/events?token="+info.Token,
		&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {testOrigin}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.CloseNow() })
	conn.SetReadLimit(1 << 20)
	return &listener{t, ctx, conn}
}

// until reads events until one passes.
func (l *listener) until(what string, ok func(event) bool) event {
	l.t.Helper()
	for {
		_, b, err := l.conn.Read(l.ctx)
		if err != nil {
			l.t.Fatalf("no event with %s: %v", what, err)
		}
		var e event
		if err := json.Unmarshal(b, &e); err != nil {
			l.t.Fatalf("%s: %v", b, err)
		}
		if ok(e) {
			return e
		}
	}
}

func (l *listener) send(message string) {
	l.t.Helper()
	if err := l.conn.Write(l.ctx, websocket.MessageText, []byte(message)); err != nil {
		l.t.Fatal(err)
	}
}

// TestEvents follows a Project and its session through the events, as the
// window does.
func TestEvents(t *testing.T) {
	gittest.Isolate(t)
	app := gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	p, _, info := startCore(t)
	c := NewClient(p)
	l := listen(t, info)
	l.until("the first feed", func(e event) bool { return e.Type == "feed" })

	if _, err := c.AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	l.until("the Project", func(e event) bool { return len(e.Projects) == 1 && e.Projects[0].Name == "app" })
	s, err := c.Create(session.Spec{Kind: "agent", Dir: app})
	if err != nil {
		t.Fatal(err)
	}
	l.until("the session", func(e event) bool {
		return len(e.Sessions) == 1 && e.Sessions[0].Project == "app" && e.Sessions[0].Branch == "main"
	})
	if err := c.Report(l.ctx, s.ID, agentstate.Report{Event: agentstate.Asked, Detail: "Bash"}); err != nil {
		t.Fatal(err)
	}
	l.until("the state", func(e event) bool {
		return len(e.Sessions) == 1 && e.Sessions[0].Status != nil && e.Sessions[0].Status.State == agentstate.Waiting
	})
	if err := c.Rename(s.ID, "  my agent "); err != nil {
		t.Fatal(err)
	}
	l.until("the name", func(e event) bool { return len(e.Sessions) == 1 && e.Sessions[0].Name == "my agent" })
	if err := c.Rename("none", "x"); err == nil || !strings.Contains(err.Error(), "no such session") {
		t.Errorf("Rename of no session: %v", err)
	}

	gittest.Worktree(t, app, filepath.Join(filepath.Dir(app), "app-feature"), "feature")
	l.send(`{"type":"refresh"}`)
	l.until("the worktree", func(e event) bool { return len(e.Projects) == 1 && len(e.Projects[0].Worktrees) == 2 })

	if err := c.Show("none"); err == nil || !strings.Contains(err.Error(), "no such session") {
		t.Errorf("Show of no session: %v", err)
	}
	if err := c.Show(s.ID); err != nil {
		t.Fatal(err)
	}
	l.until("what to show", func(e event) bool { return e.Type == "show" && e.Session == s.ID })

	if err := c.RemoveProject("app"); err != nil {
		t.Fatal(err)
	}
	l.until("no Project", func(e event) bool { return e.Type == "feed" && len(e.Projects) == 0 })
}

// TestFocus: the window says what the Operator looks at, and looks at nothing
// once it is gone.
func TestFocus(t *testing.T) {
	focused := make(chan string, 8)
	_, srv, info := startCoreFocus(t, func(_ any, session string) { focused <- session })
	l := listen(t, info)
	expect := func(want string) {
		t.Helper()
		select {
		case got := <-focused:
			if got != want {
				t.Fatalf("the focus is on %q, want %q", got, want)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("the focus was not set to %q", want)
		}
	}
	l.send(`{"type":"focus","session":"a"}`)
	expect("a")
	l.send(`not JSON`)
	l.send(`{"type":"other","session":"b"}`)
	l.send(`{"type":"focus","session":""}`)
	expect("")
	l.send(`{"type":"focus","session":"c"}`)
	expect("c")
	_ = l.conn.CloseNow()
	expect("")

	l = listen(t, info)
	l.send(`{"type":"focus","session":"d"}`)
	expect("d")
	srv.Stop() // the window's socket ends with the core
	expect("")
}

// TestShowDoesNotBlock: a window that does not read is not waited for.
func TestShowDoesNotBlock(t *testing.T) {
	var ws windows
	w := ws.add()
	ws.showAll("a")
	ws.showAll("b")
	if got := <-w.show; got != "b" {
		t.Errorf("the window is to show %q, want the last one", got)
	}
	ws.remove(w)
	ws.showAll("c")
	if len(w.show) > 0 {
		t.Errorf("a window that is gone is to show %q", <-w.show)
	}
}

// TestShowWaitsForTheWindow: a session that a click asks for is shown by the
// window that opens for it, once.
func TestShowWaitsForTheWindow(t *testing.T) {
	var ws windows
	ws.showOrNext("a")
	w := ws.add()
	if len(w.show) != 1 || <-w.show != "a" {
		t.Error("the window that opened does not show the session")
	}
	if second := ws.add(); len(second.show) > 0 {
		t.Errorf("a later window is to show %q", <-second.show)
	} else {
		ws.remove(second)
	}
	ws.showOrNext("b")
	if len(w.show) != 1 || <-w.show != "b" {
		t.Error("the open window does not show the session")
	}
	ws.remove(w)
	ws.showOrNext("c")
	ws.nextUntil = time.Now()
	if late := ws.add(); len(late.show) > 0 {
		t.Errorf("a window that opened much later is to show %q", <-late.show)
	}
}

func TestEventsNeedTheToken(t *testing.T) {
	_, _, info := startCore(t)
	for name, c := range map[string]struct{ token, origin string }{
		"no token":         {"", testOrigin},
		"a foreign origin": {info.Token, "http://localhost"},
	} {
		_, resp, err := websocket.Dial(context.Background(), "ws://"+info.Addr+"/api/events?token="+c.token,
			&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {c.origin}}})
		if err == nil || resp == nil || resp.StatusCode != http.StatusForbidden {
			t.Errorf("%s: %v, %v", name, resp, err)
		}
	}
}

// TestStopLetsTheWindowsGoFirst: the sessions that end with the core are no
// news, since the next core starts them again.
func TestStopLetsTheWindowsGoFirst(t *testing.T) {
	p, srv, info := startCore(t)
	c := NewClient(p)
	for _, kind := range []session.Kind{"echo", "echo", "slow"} { // some end long before the core does
		if _, err := c.Create(session.Spec{Kind: kind, Dir: t.TempDir()}); err != nil {
			t.Fatal(err)
		}
	}
	l := listen(t, info)
	l.until("the sessions", func(e event) bool { return len(e.Sessions) == 3 })
	go srv.Stop()
	<-srv.stopping
	if _, resp, err := websocket.Dial(l.ctx, "ws://"+info.Addr+"/api/events?token="+info.Token, nil); err == nil || resp != nil && resp.StatusCode != http.StatusServiceUnavailable {
		t.Errorf("a window got in while the core stops: %v, %v", resp, err)
	}
	for {
		_, b, err := l.conn.Read(l.ctx)
		if l.ctx.Err() != nil {
			t.Fatal("the socket did not end")
		}
		if err != nil {
			return
		}
		var e event
		if err := json.Unmarshal(b, &e); err != nil || e.Type == "feed" && len(e.Sessions) != 3 {
			t.Fatalf("the window was told %s", b)
		}
	}
}

// TestFileChangesReachTheWindow: the window names the checkout and folders
// its code room shows, and gets the changes in them.
func TestFileChangesReachTheWindow(t *testing.T) {
	gittest.Isolate(t)
	base := gittest.Dir(t)
	app := gittest.Repo(t, filepath.Join(base, "app"))
	wt := gittest.Worktree(t, app, filepath.Join(base, "app-feature"), "feature")
	if err := os.Mkdir(filepath.Join(wt, "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	p, _, info := startCore(t)
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	l := listen(t, info)
	watch, _ := json.Marshal(windowMessage{Type: "watch", Project: "app", Dir: wt, Folders: []string{"", "src"}})
	l.send(string(watch))
	// The watch is set once the core has read the message; a write before
	// that is not seen, so write until a report comes.
	done := make(chan struct{})
	defer close(done)
	go func() {
		for {
			_ = os.WriteFile(filepath.Join(wt, "src", "a.go"), []byte("package src\n"), 0o644)
			select {
			case <-done:
				return
			case <-time.After(100 * time.Millisecond):
			}
		}
	}()
	l.until("the change", func(e event) bool {
		return e.Type == "files" && e.Dir == wt && slices.Equal(e.Paths, []string{"src/a.go"})
	})
}

// TestAWindowIsOpen while it listens: the memory sync has its timer only then.
func TestAWindowIsOpen(t *testing.T) {
	_, srv, info := startCore(t)
	if srv.HasWindow() {
		t.Error("a core with no window has one")
	}
	l := listen(t, info)
	l.until("how the sync stands", func(e event) bool { return e.Type == "sync" })
	if !srv.HasWindow() {
		t.Error("the window that listens is not there")
	}
	_ = l.conn.CloseNow()
	for end := time.Now().Add(5 * time.Second); srv.HasWindow(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("a window that is gone is still there")
		}
	}
}

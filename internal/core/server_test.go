package core

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/github"
	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/kalfasetup"
	"github.com/stevetosak/booster/internal/newagent"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/past"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/recent"
	"github.com/stevetosak/booster/internal/results"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/session/ptyhost"
	"github.com/stevetosak/booster/internal/settings"
	"github.com/stevetosak/booster/internal/setup"
	"github.com/stevetosak/booster/internal/sorter"
	"github.com/stevetosak/booster/internal/theme"
)

const testOrigin = "wails://localhost"

func startCore(t *testing.T) (Paths, *Server, Info) {
	t.Helper()
	return startCoreFocus(t, func(any, string) {})
}

func startCoreFocus(t *testing.T, focus func(window any, session string)) (Paths, *Server, Info) {
	t.Helper()
	return startCoreAt(t, coreDir(t), focus)
}

// coreDir is a folder for a core's files.
func coreDir(t *testing.T) string {
	t.Helper()
	dir, err := os.MkdirTemp("", "core") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

// startCoreAt starts a core with its files in dir; set changes its Config.
func startCoreAt(t *testing.T, dir string, focus func(window any, session string), set ...func(*Config)) (Paths, *Server, Info) {
	t.Helper()
	p := PathsIn(dir)
	var changed func()
	waiting, err := results.Open(filepath.Join(dir, "results.json"), func() { changed() })
	if err != nil {
		t.Fatal(err)
	}
	did, err := activity.Open(filepath.Join(dir, "activity.json"))
	if err != nil {
		t.Fatal(err)
	}
	did.OnChange = func() { changed() }
	ended := past.Open(filepath.Join(dir, "past-sessions.jsonl"))
	var tasks *overview.Overview
	var host *ptyhost.Host
	var gives *cardwork.Giver
	host = ptyhost.New(ptyhost.Options{
		Programs: map[session.Kind]ptyhost.Program{
			"agent": {Argv: []string{"bash", "-c", "cat", "agent"}, Start: []string{"{id}"}},
			"slow":  {Argv: []string{"bash", "-c", `trap "sleep 0.5; exit" HUP; while :; do sleep 0.05; done`}},
			"echo":  {Argv: []string{"bash", "-c", `printf 'ready\n'; while read -r l; do printf 'echo:%s\n' "$l"; done`}},
			// An agent that takes a pasted prompt, as Claude Code and pi do.
			session.KindShell: {Argv: []string{"bash", "-c", "cat"}},
			// Agents whose transcripts the core can read.
			session.KindClaude: {Argv: []string{"bash", "-c", `printf '\033[?2004h'; cat`, "claude"}, Start: []string{"{id}"}, Prompt: []string{"{prompt}"}},
			session.KindPi:     {Argv: []string{"bash", "-c", "cat", "pi"}, Start: []string{"{id}"}},
			"paste":            {Argv: []string{"bash", "-c", `printf '\033[?2004h'; printf 'args:%s|\n' "$*"; cat`, "paste"}, Start: []string{"{id}"}, Prompt: []string{"{prompt}"}},
		},
		Env:      os.Environ(),
		OnChange: func() { changed() },
		OnTyped:  func(id, key string) { gives.Typed(id, key) },
		OnEnd:    func(info session.Info, _ bool) { tasks.Ended(info, did.Ended(info).Ended) },
		OnPrompt: func(id string) {
			if err := waiting.Given(id, host.List()); err != nil {
				t.Error(err)
			}
		},
	})
	projects := project.NewRegistry(filepath.Join(dir, "projects.json"))
	kept := cards.New(dir, testPlaces{projects: projects.List, dir: dir}, func() { changed() })
	kalfaCLI := &kalfa.Client{Command: fakeKalfa(t, dir)}
	tasks = overview.New(overview.Sources{Kalfa: kalfaCLI, Projects: projects.Overview, Sessions: host.List, Linked: kept.Linked, Plans: kept.Plans, OnTasks: func() { changed() }, OnAgents: func() { changed() }, Home: dir, Activity: did, Past: ended})
	var f *feed.Feed
	missing, err := offers.Open(offers.Options{File: filepath.Join(dir, "offers.json"), Agents: tasks.KnownAgents, Projects: projects, Home: dir, OnChange: func() { changed() }, OnAdded: func() { f.Refresh(); kept.Look() }})
	if err != nil {
		t.Fatal(err)
	}
	deck := cardwork.New(kept, cardwork.Sources{Sessions: host.List, Projects: projects.Overview, Tasks: tasks.Tasks})
	recents, err := recent.Open(filepath.Join(dir, "recent.json"))
	if err != nil {
		t.Fatal(err)
	}
	prefs, err := settings.Open(filepath.Join(dir, "settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(prefs.Close)
	themes, err := theme.Open(filepath.Join(dir, "themes"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(themes.Close)
	// Its Claude Code is a program that fails, and it sorts only when asked to.
	sorts := sorter.New(sorter.Options{Cards: kept, Projects: projects.Overview, Program: "false", Env: os.Environ(), Dir: p.Sort, OnChange: func() { changed() }})
	f = feed.New(feed.Sources{Sessions: host.List, Finished: did.Finished, Projects: projects.Overview, Cards: deck.Cards, Topics: deck.Topics, CardProblems: deck.Problems, Sort: sorts.State, Results: waiting.Waiting, Offers: missing.List, Limits: host.Limits})
	kalfas := kalfasetup.New(kalfasetup.Options{Kalfa: kalfaCLI, Projects: projects, Changed: tasks.AgentChanged})
	steps, err := setup.Open(setup.Options{File: filepath.Join(dir, "setup.json"), Projects: projects, Offers: missing.List, Worked: func() bool { return len(host.List()) > 0 }, Tools: setup.NewTools(os.Environ(), nil), Kalfa: kalfas.State, Agents: tasks.Agents})
	if err != nil {
		t.Fatal(err)
	}
	var cfg Config
	gives = cardwork.NewGiver(deck, cardwork.GiverSources{
		Owner: tasks.Owner, KnownOwner: tasks.KnownOwner, Sessions: host.List, Prompt: host.Prompt, Withdraw: host.Withdraw, OnChange: f.Changed,
		Open: func(ctx context.Context, agent string) (session.Info, error) {
			return cfg.Keeper.Open(ctx, agent, session.Size{})
		},
	})
	changed = func() {
		f.Changed()
		gives.Wake()
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go f.Run(ctx)
	go sorts.Run(ctx)
	maker := newagent.New(newagent.Options{
		Projects: projects, Kalfa: kalfaCLI, MakeAgent: kalfas.MakeAgent, Env: os.Environ(), Offers: missing,
		GitHub: &github.Client{Command: filepath.Join(dir, "no-gh")},
		Open: func(ctx context.Context, agent string, size session.Size, prompt string) (session.Info, error) {
			return cfg.Keeper.OpenNew(ctx, agent, size, prompt)
		},
		Lives: func(agent string) bool { return cfg.Keeper.Lives(agent) },
	})
	cfg = Config{
		NewAgent: maker,
		Paths:    p, Backend: host, PageOrigin: testOrigin, Projects: projects, Offers: missing, Setup: steps, Kalfa: kalfas, Feed: f, Cards: deck, Sorter: sorts, Results: waiting, Activity: did, Past: ended, Recent: recents, Settings: prefs, Themes: themes, ConfigDir: dir, Focus: focus,
		Overview: tasks, BeforeStop: gives.Stop,
	}
	for _, change := range set {
		change(&cfg)
	}
	srv, err := Listen(cfg)
	if err != nil {
		t.Fatal(err)
	}
	if err := deck.Load(); err != nil {
		t.Fatal(err)
	}
	if cfg.Keeper != nil { // else no card of Ready is given
		gives.Start()
	}
	go srv.Serve()
	t.Cleanup(srv.Stop)
	info, err := ReadInfo(p)
	if err != nil {
		t.Fatal(err)
	}
	return p, srv, info
}

// kalfaSays has the stand-in for kalfa answer a command, such as "task-list",
// with v. The file comes whole, since the core may read at any time.
func kalfaSays(t *testing.T, p Paths, command string, v any) {
	t.Helper()
	if err := jsonfile.Write(filepath.Join(p.Dir, "kalfa-"+command+".json"), v); err != nil {
		t.Fatal(err)
	}
}

// fakeKalfa is a kalfa that has one open Task on main, one Agent and nothing
// else; it adds a dot to dir/kalfa-runs for each run. A test gives it other
// answers in the files dir/kalfa-<what>.json (see kalfaSays).
func fakeKalfa(t *testing.T, dir string) string {
	t.Helper()
	path := filepath.Join(dir, "kalfa")
	script := `#!/bin/sh
here=$(dirname "$0")
case "$1" in planner | agents) echo "kalfa: unknown command '$1'" >&2; exit 2 ;; esac
printf . >> "$here/kalfa-runs"
said="$here/kalfa-$1-$2.json"
[ -f "$said" ] && exec cat "$said"
case "$1" in
task) echo '{"schema":1,"tasks":[{"id":"build","goal":"Build it","status":"open","branch":"main","started":"2026-12-01","record":"/r","updated":"2026-12-01T10:00:00Z"}]}' ;;
plan) echo '{"schema":1,"plans":[],"problems":[]}' ;;
defer) echo '{"schema":1,"items":[],"problems":[]}' ;;
agent) echo '{"schema":1,"agents":[{"name":"kalfa","repositories":[],"systems":[]}],"problems":[]}' ;;
request) echo '{"schema":1,"requests":[],"problems":[]}' ;;
esac
`
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestClientWithoutCore(t *testing.T) {
	if _, err := NewClient(PathsIn(t.TempDir())).List(); !errors.Is(err, ErrNoCore) {
		t.Fatalf("List with no core: %v, want ErrNoCore", err)
	}
}

func TestSecondCoreRefused(t *testing.T) {
	p, _, _ := startCore(t)
	if _, err := Listen(Config{Paths: p, Backend: ptyhost.New(ptyhost.Options{}), PageOrigin: testOrigin}); err != ErrRunning {
		t.Fatalf("second Listen: %v, want ErrRunning", err)
	}
}

func TestTCPNeedsTokenAndOrigin(t *testing.T) {
	_, _, info := startCore(t)
	cases := []struct {
		name, token, origin string
		want                int
	}{
		{"no token", "", "", http.StatusForbidden},
		{"wrong token", "x", "", http.StatusForbidden},
		{"token, foreign origin", info.Token, "http://localhost", http.StatusForbidden},
		{"token, page origin", info.Token, testOrigin, http.StatusOK},
		{"token, no origin", info.Token, "", http.StatusOK},
	}
	for _, c := range cases {
		req, _ := http.NewRequest(http.MethodGet, "http://"+info.Addr+"/api/sessions", nil)
		if c.token != "" {
			req.Header.Set("Authorization", "Bearer "+c.token)
		}
		if c.origin != "" {
			req.Header.Set("Origin", c.origin)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != c.want {
			t.Errorf("%s: status %d, want %d", c.name, resp.StatusCode, c.want)
		}
	}
}

func TestPreflightAllowsPageOrigin(t *testing.T) {
	_, _, info := startCore(t)
	req, _ := http.NewRequest(http.MethodOptions, "http://"+info.Addr+"/api/sessions", nil)
	req.Header.Set("Origin", testOrigin)
	req.Header.Set("Access-Control-Request-Method", "POST")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent || resp.Header.Get("Access-Control-Allow-Origin") != testOrigin {
		t.Fatalf("preflight: %d, allow-origin %q", resp.StatusCode, resp.Header.Get("Access-Control-Allow-Origin"))
	}
	// Each method the page uses; WebKit refuses a call whose method is not
	// allowed, and the page sees only "Load failed".
	allowed := strings.Split(resp.Header.Get("Access-Control-Allow-Methods"), ", ")
	for _, m := range []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodDelete} {
		if !slices.Contains(allowed, m) {
			t.Errorf("the preflight does not allow %s: %q", m, allowed)
		}
	}
}

// TestAttachOverTCP creates a session over the Unix socket, attaches over TCP
// as the page does, and sends input and a resize.
func TestAttachOverTCP(t *testing.T) {
	p, _, info := startCore(t)
	c := NewClient(p)
	s, err := c.Create(session.Spec{Kind: "echo", Dir: t.TempDir(), Size: session.Size{Cols: 80, Rows: 24}})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	var ws *websocket.Conn
	var snapshot []byte
	for !strings.Contains(string(snapshot), "ready") { // attach until the program has printed
		if ws != nil {
			ws.CloseNow()
			time.Sleep(20 * time.Millisecond)
		}
		ws, _, err = websocket.Dial(ctx, "ws://"+info.Addr+"/api/sessions/"+s.ID+"/attach?token="+info.Token,
			&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {testOrigin}}})
		if err != nil {
			t.Fatal(err)
		}
		typ, hello, err := ws.Read(ctx)
		if err != nil || typ != websocket.MessageText || !strings.Contains(string(hello), `"cols":80`) {
			t.Fatalf("hello: %v %s %v", typ, hello, err)
		}
		if _, snapshot, err = ws.Read(ctx); err != nil {
			t.Fatal(err)
		}
	}
	defer ws.CloseNow()

	if err := ws.Write(ctx, websocket.MessageBinary, []byte("hi\r")); err != nil {
		t.Fatal(err)
	}
	var out strings.Builder
	for !strings.Contains(out.String(), "echo:hi") {
		_, b, err := ws.Read(ctx)
		if err != nil {
			t.Fatalf("read: %v (got %q)", err, out.String())
		}
		out.Write(b)
	}

	resize, _ := json.Marshal(map[string]any{"type": "resize", "cols": 100, "rows": 30})
	if err := ws.Write(ctx, websocket.MessageText, resize); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		list, err := c.List()
		if err != nil {
			t.Fatal(err)
		}
		if len(list) == 1 && list[0].Size == (session.Size{Cols: 100, Rows: 30}) && list[0].Clients == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("after the resize: %+v", list)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// TestReportOverSocket sends an agent's reports as the hook does.
func TestReportOverSocket(t *testing.T) {
	p, _, info := startCore(t)
	c := NewClient(p)
	ctx := context.Background()
	s, err := c.Create(session.Spec{Kind: "agent", Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Report(ctx, s.ID, agentstate.Report{Event: agentstate.Asked, Detail: "Bash"}); err != nil {
		t.Fatal(err)
	}
	list, err := c.List()
	if err != nil || len(list) != 1 || list[0].Status == nil || list[0].Status.State != agentstate.Waiting || list[0].Status.Detail != "Bash" {
		t.Fatalf("List: %+v, %v", list, err)
	}
	for _, bad := range []struct {
		id   string
		r    agentstate.Report
		want string
	}{
		{"none", agentstate.Report{Event: agentstate.Asked}, "no such session"},
		{s.ID, agentstate.Report{Event: "x"}, "bad agent report"},
		{s.ID, agentstate.Report{Event: agentstate.Started, Agent: "--x"}, "bad agent report"},
	} {
		if err := c.Report(ctx, bad.id, bad.r); err == nil || !strings.Contains(err.Error(), bad.want) {
			t.Errorf("Report(%s, %+v): %v, want %q", bad.id, bad.r, err, bad.want)
		}
	}
	post := func(token, body string) int {
		t.Helper()
		resp, err := http.Post("http://"+info.Addr+"/api/sessions/"+s.ID+"/agent?token="+token, "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		_ = resp.Body.Close()
		return resp.StatusCode
	}
	if got := post("", `{"event":"finished"}`); got != http.StatusForbidden {
		t.Errorf("a report over TCP without the token: %d", got)
	}
	if got := post(info.Token, `{"event":"x"}`); got != http.StatusBadRequest {
		t.Errorf("a bad report: %d, want 400", got)
	}
	if got := post(info.Token, `{"event":"finished"}`); got != http.StatusOK {
		t.Errorf("a good report: %d", got)
	}
}

// TestPromptAsTheNextTurn: the API keeps a prompt sent with whenIdle while the
// agent is not ready (this one never reports, so it is starting), and types a
// prompt sent without it, as the window sends one, at once.
func TestPromptAsTheNextTurn(t *testing.T) {
	p, _, _ := startCore(t)
	c := NewClient(p)
	s, err := c.Create(session.Spec{Kind: "agent", Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if d, err := c.Prompt(s.ID, session.Prompt{Text: "later", Submit: true, WhenIdle: true}); err != nil || !d.Queued {
		t.Fatalf("a prompt as the next turn: %+v, %v; want it queued", d, err)
	}
	if d, err := c.Prompt(s.ID, session.Prompt{Text: "now", Submit: true}); err != nil || d.Queued {
		t.Fatalf("a prompt for now: %+v, %v; want it typed", d, err)
	}
	if _, err := c.Prompt("none", session.Prompt{Text: "x", WhenIdle: true}); err == nil {
		t.Fatal("a prompt to no session was taken")
	}
}

// TestPromptIfReady: the API says why it dropped a prompt sent with ifReady,
// also one without whenIdle beside it, and keeps none.
func TestPromptIfReady(t *testing.T) {
	p, _, _ := startCore(t)
	c := NewClient(p)
	s, err := c.Create(session.Spec{Kind: "agent", Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	refused := func(body map[string]any, reason string) {
		t.Helper()
		var got map[string]any
		if code := call(t, p, "POST", "/api/sessions/"+s.ID+"/prompt", body, &got); code != http.StatusOK {
			t.Fatalf("%v: %d", body, code)
		}
		if want := map[string]any{"queued": false, "notReady": reason}; !maps.Equal(got, want) {
			t.Errorf("%v: %v, want %v", body, got, want)
		}
	}
	refused(map[string]any{"text": "x", "submit": true, "whenIdle": true, "ifReady": true}, "turn")
	refused(map[string]any{"text": "x", "submit": true, "ifReady": true}, "turn")
	if list, err := c.List(); err != nil || len(list) != 1 || list[0].Waiting != nil {
		t.Fatalf("the list after a refusal: %+v, %v", list, err)
	}
	if d, err := c.Prompt(s.ID, session.Prompt{Text: "first", Submit: true, WhenIdle: true}); err != nil || d != (session.Delivery{Queued: true}) {
		t.Fatalf("a prompt that may wait: %+v, %v", d, err)
	}
	refused(map[string]any{"text": "x", "submit": true, "whenIdle": true, "ifReady": true}, "queue")
	if _, err := c.Prompt("none", session.Prompt{Text: "x", WhenIdle: true, IfReady: true}); err == nil {
		t.Fatal("a prompt to no session was taken")
	}
}

// TestAQuestionThatNeedsNoAnswer: the list has what the agent does and what is
// shown of it, and only the window can say that a question needs no answer.
func TestAQuestionThatNeedsNoAnswer(t *testing.T) {
	p, srv, _ := startCore(t)
	c := NewClient(p)
	id := createIn(t, srv, "agent", t.TempDir()).ID
	path := "/api/sessions/" + id + "/question"
	if err := c.Report(t.Context(), id, agentstate.Report{Event: agentstate.Finished, Text: "Done.\n\nMerge it?"}); err != nil {
		t.Fatal(err)
	}
	if code := call(t, p, "DELETE", path, nil, nil); code != http.StatusForbidden {
		t.Errorf("an agent takes its question away: %d, want 403", code)
	}
	state := func(shown agentstate.State, question string) {
		t.Helper()
		list, err := c.List()
		if err != nil || len(list) != 1 || list[0].Status.State != agentstate.Idle || list[0].Shown.State != shown || list[0].Shown.Question != question {
			t.Fatalf("the list: %+v, %v; want an idle agent shown as %s, %q", list, err, shown, question)
		}
	}
	state(agentstate.Waiting, "Merge it?")
	if code := callAsWindow(t, p, "DELETE", path, nil, nil); code != http.StatusOK {
		t.Errorf("the window takes it away: %d", code)
	}
	state(agentstate.Idle, "")
	if code := callAsWindow(t, p, "DELETE", path, nil, nil); code != http.StatusConflict {
		t.Errorf("with no question: %d, want 409", code)
	}
}

// TestALookAtWhatASessionIsAbout is the window's alone: an agent could spend the
// Operator's Claude plan with it.
func TestALookAtWhatASessionIsAbout(t *testing.T) {
	p, srv, _ := startCore(t)
	path := "/api/sessions/" + createIn(t, srv, "agent", t.TempDir()).ID + "/brief"
	if code := call(t, p, "POST", path, nil, nil); code != http.StatusForbidden {
		t.Errorf("an agent looks: %d, want 403", code)
	}
	if code := callAsWindow(t, p, "POST", path, nil, nil); code != http.StatusOK {
		t.Errorf("the window looks: %d", code)
	}
}

// TestAPromptThatWaits: the API says that a prompt waits and why, delivers it
// on the window's word, and refuses that with a clear answer while text that is
// not sent stands in the input.
func TestAPromptThatWaits(t *testing.T) {
	p, srv, _ := startCore(t)
	c := NewClient(p)
	id := createIn(t, srv, "agent", t.TempDir()).ID
	deliver := func() int { return call(t, p, "POST", "/api/sessions/"+id+"/deliver", nil, nil) }
	if code := deliver(); code != http.StatusConflict {
		t.Errorf("deliver with none waiting: %d, want 409", code)
	}
	if _, err := c.Prompt(id, session.Prompt{Text: "look at\nthe log", Submit: false, WhenIdle: true}); err != nil {
		t.Fatal(err)
	}
	if list, err := c.List(); err != nil || len(list) != 1 || list[0].Waiting == nil || !reflect.DeepEqual(*list[0].Waiting, session.Waiting{Count: 1, Reason: session.WaitTurn, First: "look at the log"}) {
		t.Fatalf("the list: %+v, %v", list, err)
	}

	two := createIn(t, srv, "agent", t.TempDir()).ID
	for _, text := range []string{"first", "second"} {
		if d, err := c.Prompt(two, session.Prompt{Text: text, Submit: true, WhenIdle: true}); err != nil || !d.Queued {
			t.Fatalf("%+v, %v", d, err)
		}
	}
	if err := c.DeliverNow(two); err != nil {
		t.Fatal(err)
	}
	screen(t, srv, two, "first")
	if code := call(t, p, "POST", "/api/sessions/"+two+"/draft", map[string]bool{"draft": true}, nil); code != http.StatusOK {
		t.Errorf("a report of a draft: %d", code)
	}
	if err := srv.backend.Write(two, []byte("half")); err != nil {
		t.Fatal(err)
	}
	if code := call(t, p, "POST", "/api/sessions/"+two+"/deliver", nil, nil); code != http.StatusConflict {
		t.Errorf("deliver into the Operator's text: %d, want 409", code)
	}
}

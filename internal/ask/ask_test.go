package ask

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/gittest"
)

// fakeEnv makes the test binary a fake Claude Code, which prints lines of the
// shapes that claude -p --output-format stream-json prints.
const fakeEnv = "ASK_FAKE_CLAUDE"

func TestMain(m *testing.M) {
	if os.Getenv(fakeEnv) != "" {
		fakeClaude()
		os.Exit(0)
	}
	os.Exit(m.Run())
}

// fakeRun is what the fake writes to its log for each run.
type fakeRun struct {
	Args []string `json:"args"`
	Env  []string `json:"env"`
	Dir  string   `json:"dir"`
	PID  int      `json:"pid"`
}

// fakeClaude answers each question with "Got: <question>", a Read and a Bash
// tool use, and "Done.". A question that says "hang" writes "Thinking" and
// waits for SIGINT, which ends the turn, or the run when it also says "exit";
// "crash" exits with an error, and "limit" fails the turn.
func fakeClaude() {
	sigs := make(chan os.Signal, 1)
	signal.Notify(sigs, syscall.SIGINT)
	dir, _ := os.Getwd()
	args := os.Args[1:]
	if f, err := os.OpenFile(os.Getenv("ASK_FAKE_LOG"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
		_ = json.NewEncoder(f).Encode(fakeRun{Args: args, Env: os.Environ(), Dir: dir, PID: os.Getpid()})
		_ = f.Close()
	}
	session := "fake-session"
	if i := slices.Index(args, "--resume"); i >= 0 {
		session = args[i+1]
	}
	out := func(v any) {
		b, _ := json.Marshal(v)
		fmt.Println(string(b))
	}
	block := func(text ...string) {
		out(map[string]any{"type": "stream_event", "parent_tool_use_id": nil, "event": map[string]any{"type": "content_block_start", "index": 0, "content_block": map[string]any{"type": "text", "text": ""}}})
		for _, t := range text {
			out(map[string]any{"type": "stream_event", "parent_tool_use_id": nil, "event": map[string]any{"type": "content_block_delta", "index": 0, "delta": map[string]any{"type": "text_delta", "text": t}}})
		}
		out(map[string]any{"type": "stream_event", "parent_tool_use_id": nil, "event": map[string]any{"type": "content_block_stop", "index": 0}})
		out(map[string]any{"type": "assistant", "parent_tool_use_id": nil, "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": strings.Join(text, "")}}}})
	}
	result := func(subtype string, isError bool, text string) {
		r := map[string]any{"type": "result", "subtype": subtype, "is_error": isError, "session_id": session, "duration_ms": 5}
		if text != "" {
			r["result"] = text
		}
		out(r)
	}
	out(map[string]any{"type": "system", "subtype": "init", "session_id": session, "tools": []string{"Bash", "Glob", "Grep", "Read"}})
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 1<<20), 1<<20)
	for in.Scan() {
		var msg struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		}
		_ = json.Unmarshal(in.Bytes(), &msg)
		q := msg.Message.Content
		switch {
		case strings.Contains(q, "crash"):
			fmt.Fprintln(os.Stderr, "boom: no login")
			os.Exit(1)
		case strings.Contains(q, "limit"):
			result("success", true, "You've hit your limit")
		case strings.Contains(q, "hang"):
			block("Thinking")
			<-sigs
			if strings.Contains(q, "exit") {
				os.Exit(130)
			}
			result("error_during_execution", true, "")
		default:
			half := len(q) / 2
			block("Got: ", q[:half], q[half:])
			// A subagent's text is not the answer.
			out(map[string]any{"type": "stream_event", "parent_tool_use_id": "toolu_9", "event": map[string]any{"type": "content_block_delta", "delta": map[string]any{"type": "text_delta", "text": "SUBAGENT"}}})
			out(map[string]any{"type": "assistant", "parent_tool_use_id": nil, "message": map[string]any{"content": []any{
				map[string]any{"type": "tool_use", "id": "toolu_1", "name": "Read", "input": map[string]any{"file_path": filepath.Join(dir, "x.go")}},
				map[string]any{"type": "tool_use", "id": "toolu_2", "name": "Bash", "input": map[string]any{"command": "git log\n  --oneline", "description": "History"}},
			}}})
			out(map[string]any{"type": "user", "parent_tool_use_id": nil, "message": map[string]any{"role": "user", "content": []any{map[string]any{"type": "tool_result", "tool_use_id": "toolu_1", "content": "package x"}}}})
			block("Done.")
			result("success", false, "Done.")
		}
	}
}

func newAsker(t *testing.T, opts Options) (*Asker, string, string) {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	log := filepath.Join(t.TempDir(), "runs.jsonl")
	if opts.Program == "" {
		opts.Program = exe
	}
	// The race detector sleeps a second at exit by default.
	opts.Env = []string{fakeEnv + "=1", "ASK_FAKE_LOG=" + log, "PATH=" + os.Getenv("PATH"), "GORACE=atexit_sleep_ms=0", "CLAUDECODE=1", "BOOSTER_SESSION_ID=s9"}
	a := New(opts)
	t.Cleanup(a.Close)
	return a, log, gittest.Dir(t)
}

func runs(t *testing.T, log string) []fakeRun {
	t.Helper()
	b, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	var out []fakeRun
	for line := range strings.SplitSeq(strings.TrimSpace(string(b)), "\n") {
		var r fakeRun
		if err := json.Unmarshal([]byte(line), &r); err != nil {
			t.Fatal(err)
		}
		out = append(out, r)
	}
	return out
}

// follow applies a watch's events to a thread, as the page does, until done
// holds for it.
func follow(t *testing.T, events <-chan Event, done func(*Thread) bool) *Thread {
	t.Helper()
	var th *Thread
	timeout := time.After(10 * time.Second)
	for {
		select {
		case ev, ok := <-events:
			if !ok {
				t.Fatal("the watch closed")
			}
			switch ev.Type {
			case "thread":
				th = nil
				if ev.Thread != nil {
					c := *ev.Thread
					c.Turns = slices.Clone(c.Turns)
					th = &c
				}
			case "text":
				th.Turns[ev.Turn].Answer += ev.Text
			}
			if th != nil && done(th) {
				return th
			}
		case <-timeout:
			t.Fatalf("timed out; the thread: %+v", th)
		}
	}
}

func last(th *Thread) Turn { return th.Turns[len(th.Turns)-1] }

func turnEnded(n int) func(*Thread) bool {
	return func(th *Thread) bool { return len(th.Turns) == n && last(th).State != Asking }
}

func answering(text string) func(*Thread) bool {
	return func(th *Thread) bool { return strings.Contains(last(th).Answer, text) }
}

func TestAQuoteStartsAThreadAndTheAnswerStreams(t *testing.T) {
	a, log, dir := newAsker(t, Options{})
	events, stop := a.Watch(dir)
	defer stop()
	if ev := <-events; ev.Type != "thread" || ev.Thread != nil {
		t.Fatalf("first event %+v, want no thread", ev)
	}
	quote := &Quote{Path: "x.go", From: 3, To: 4, Text: "a := 1\nb := ```2```\n", Language: "go"}
	if err := a.Ask("app", dir, quote, "  Why?\n"); err != nil {
		t.Fatal(err)
	}
	th := follow(t, events, turnEnded(1))
	turn := th.Turns[0]
	want := "Got: x.go, lines 3 to 4:\n\n````go\na := 1\nb := ```2```\n````\n\nWhy?\n\nDone."
	if turn.State != Done || turn.Answer != want || turn.Question != "Why?" || turn.Error != "" {
		t.Fatalf("turn %+v\nwant the answer %q", turn, want)
	}
	if tools := []Tool{{"Read", "x.go"}, {"Bash", "git log --oneline"}}; !slices.Equal(turn.Tools, tools) {
		t.Errorf("tools %v, want %v", turn.Tools, tools)
	}
	if th.Project != "app" || th.Dir != dir || *th.Quote != *quote || !th.Running || th.ID == "" {
		t.Errorf("thread %+v", th)
	}
	rs := runs(t, log)
	if len(rs) != 1 {
		t.Fatalf("%d runs, want 1", len(rs))
	}
	got := strings.Join(rs[0].Args, " ")
	for _, arg := range []string{"-p ", "--restricted", "--strict-mcp-config", "--tools Read,Grep,Glob,Bash", "--permission-mode dontAsk", "--model opus", "--effort medium", "--input-format stream-json", "--output-format stream-json", "--include-partial-messages", "--append-system-prompt"} {
		if !strings.Contains(got, arg) {
			t.Errorf("the args lack %q: %s", arg, got)
		}
	}
	if strings.Contains(got, "--resume") || rs[0].Dir != dir {
		t.Errorf("run %s in %s", got, rs[0].Dir)
	}
	env := strings.Join(rs[0].Env, " ")
	if strings.Contains(env, "CLAUDECODE") || strings.Contains(env, "BOOSTER_SESSION_ID") {
		t.Errorf("an identity variable reached the run: %s", env)
	}
}

func TestAFollowUpGoesOnInTheSameRun(t *testing.T) {
	a, log, dir := newAsker(t, Options{})
	events, stop := a.Watch(dir)
	defer stop()
	if err := a.Ask("app", dir, &Quote{Path: "x.go", From: 1, To: 1, Text: "x"}, "Why?"); err != nil {
		t.Fatal(err)
	}
	follow(t, events, turnEnded(1))
	if err := a.Ask("app", dir, nil, "And then?"); err != nil {
		t.Fatal(err)
	}
	th := follow(t, events, turnEnded(2))
	if turn := th.Turns[1]; turn.State != Done || turn.Answer != "Got: And then?\n\nDone." {
		t.Fatalf("the follow-up: %+v", turn)
	}
	if n := len(runs(t, log)); n != 1 {
		t.Fatalf("%d runs, want 1", n)
	}
}

func TestAFollowUpResumesAnEndedRun(t *testing.T) {
	a, log, dir := newAsker(t, Options{Idle: 50 * time.Millisecond})
	events, stop := a.Watch(dir)
	defer stop()
	if err := a.Ask("app", dir, &Quote{Path: "x.go", From: 1, To: 1, Text: "x"}, "Why?"); err != nil {
		t.Fatal(err)
	}
	follow(t, events, func(th *Thread) bool { return last(th).State == Done && !th.Running })
	if err := a.Ask("app", dir, nil, "And then?"); err != nil {
		t.Fatal(err)
	}
	th := follow(t, events, turnEnded(2))
	if turn := th.Turns[1]; turn.State != Done || turn.Answer != "Got: And then?\n\nDone." {
		t.Fatalf("the follow-up: %+v", turn)
	}
	rs := runs(t, log)
	if len(rs) != 2 || !strings.Contains(strings.Join(rs[1].Args, " "), "--resume fake-session") {
		t.Fatalf("runs %+v, want a second that resumes fake-session", rs)
	}
}

func TestStopEndsTheTurnAndTheRunGoesOn(t *testing.T) {
	a, log, dir := newAsker(t, Options{})
	events, stop := a.Watch(dir)
	defer stop()
	if err := a.Ask("app", dir, nil, "hang"); err != nil {
		t.Fatal(err)
	}
	follow(t, events, answering("Thinking"))
	if err := a.Ask("app", dir, nil, "And then?"); !errors.Is(err, ErrBusy) {
		t.Fatalf("a question while one is answered: %v, want ErrBusy", err)
	}
	a.Stop(dir)
	th := follow(t, events, turnEnded(1))
	if turn := th.Turns[0]; turn.State != Stopped || turn.Answer != "Thinking" || !th.Running {
		t.Fatalf("stopped: %+v, running %v", turn, th.Running)
	}
	if err := a.Ask("app", dir, nil, "And then?"); err != nil {
		t.Fatal(err)
	}
	if th := follow(t, events, turnEnded(2)); last(th).State != Done {
		t.Fatalf("after the stop: %+v", last(th))
	}
	if n := len(runs(t, log)); n != 1 {
		t.Fatalf("%d runs, want 1", n)
	}
}

func TestStopOfARunThatExits(t *testing.T) {
	a, log, dir := newAsker(t, Options{})
	events, stop := a.Watch(dir)
	defer stop()
	if err := a.Ask("app", dir, nil, "hang and exit"); err != nil {
		t.Fatal(err)
	}
	follow(t, events, answering("Thinking"))
	a.Stop(dir)
	th := follow(t, events, func(th *Thread) bool { return last(th).State != Asking && !th.Running })
	if turn := th.Turns[0]; turn.State != Stopped || turn.Error != "" {
		t.Fatalf("stopped: %+v", turn)
	}
	if err := a.Ask("app", dir, nil, "And then?"); err != nil {
		t.Fatal(err)
	}
	follow(t, events, turnEnded(2))
	if rs := runs(t, log); len(rs) != 2 || !slices.Contains(rs[1].Args, "--resume") {
		t.Fatalf("runs %+v, want a second that resumes", rs)
	}
}

func TestANewQuoteReplacesTheThread(t *testing.T) {
	a, log, dir := newAsker(t, Options{})
	events, stop := a.Watch(dir)
	defer stop()
	if err := a.Ask("app", dir, &Quote{Path: "a.go", From: 1, To: 1, Text: "a"}, "hang"); err != nil {
		t.Fatal(err)
	}
	old := follow(t, events, answering("Thinking")).ID
	if err := a.Ask("app", dir, &Quote{Path: "b.go", From: 2, To: 2, Text: "b"}, "Why?"); err != nil {
		t.Fatal(err)
	}
	th := follow(t, events, func(th *Thread) bool {
		if th.ID == old && len(th.Turns) > 1 {
			t.Fatalf("the old thread took the question: %+v", th)
		}
		return th.ID != old && last(th).State == Done
	})
	if len(th.Turns) != 1 || th.Quote.Path != "b.go" || !strings.HasPrefix(th.Turns[0].Answer, "Got: b.go, line 2:") {
		t.Fatalf("the new thread: %+v", th)
	}
	rs := runs(t, log)
	if len(rs) != 2 || slices.Contains(rs[1].Args, "--resume") {
		t.Fatalf("runs %+v, want a new one", rs)
	}
	deadline := time.Now().Add(5 * time.Second)
	for syscall.Kill(rs[0].PID, 0) == nil {
		if time.Now().After(deadline) {
			t.Fatal("the old run outlived its thread")
		}
		time.Sleep(20 * time.Millisecond)
	}
	select {
	case ev := <-events:
		if ev.Type == "thread" && ev.Thread.ID == old {
			t.Fatalf("an event of the old thread: %+v", ev)
		}
	default:
	}
}

func TestAFailedTurnSaysWhy(t *testing.T) {
	a, _, dir := newAsker(t, Options{})
	events, stop := a.Watch(dir)
	defer stop()
	if err := a.Ask("app", dir, nil, "limit"); err != nil {
		t.Fatal(err)
	}
	th := follow(t, events, turnEnded(1))
	if turn := th.Turns[0]; turn.State != Failed || turn.Error != "You've hit your limit" || !th.Running {
		t.Fatalf("failed: %+v, running %v", turn, th.Running)
	}
	if err := a.Ask("app", dir, nil, "crash"); err != nil {
		t.Fatal(err)
	}
	th = follow(t, events, func(th *Thread) bool { return len(th.Turns) == 2 && last(th).State != Asking && !th.Running })
	if turn := th.Turns[1]; turn.State != Failed || !strings.Contains(turn.Error, "exit status 1") || !strings.HasSuffix(turn.Error, "boom: no login") {
		t.Fatalf("crashed: %+v", turn)
	}
}

func TestAProgramThatDoesNotStartFailsTheTurn(t *testing.T) {
	a, _, dir := newAsker(t, Options{Program: "/nonexistent/claude"})
	events, stop := a.Watch(dir)
	defer stop()
	if err := a.Ask("app", dir, nil, "Why?"); err != nil {
		t.Fatal(err)
	}
	th := follow(t, events, turnEnded(1))
	if turn := th.Turns[0]; turn.State != Failed || !strings.Contains(turn.Error, "did not start") || th.Running {
		t.Fatalf("turn %+v, running %v", turn, th.Running)
	}
}

func TestInvalidQuestions(t *testing.T) {
	a, _, dir := newAsker(t, Options{})
	for name, ask := range map[string]func() error{
		"empty question": func() error { return a.Ask("app", dir, nil, " \n") },
		"empty quote":    func() error { return a.Ask("app", dir, &Quote{Path: "x.go", Text: "\n"}, "Why?") },
		"long quote": func() error {
			return a.Ask("app", dir, &Quote{Path: "x.go", Text: strings.Repeat("x", maxQuote+1)}, "Why?")
		},
		"long question": func() error { return a.Ask("app", dir, nil, strings.Repeat("x", maxQuestion+1)) },
	} {
		if err := ask(); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v, want ErrInvalid", name, err)
		}
	}
}

func TestCloseEndsTheRuns(t *testing.T) {
	a, log, dir := newAsker(t, Options{})
	events, _ := a.Watch(dir)
	if err := a.Ask("app", dir, nil, "hang"); err != nil {
		t.Fatal(err)
	}
	follow(t, events, answering("Thinking"))
	a.Close()
	if pid := runs(t, log)[0].PID; syscall.Kill(pid, 0) == nil {
		t.Errorf("run %d outlived Close", pid)
	}
	for range events { // the watch closes
	}
	if err := a.Ask("app", dir, nil, "Why?"); !errors.Is(err, ErrClosed) {
		t.Errorf("Ask after Close: %v", err)
	}
}

func TestAWatcherThatLagsIsLetGo(t *testing.T) {
	a := New(Options{})
	events, stop := a.Watch("/d")
	defer stop()
	a.mu.Lock()
	for range watchBuffer + 1 {
		a.broadcast("/d", Event{Type: "text", Text: "x"})
	}
	a.mu.Unlock()
	n := 0
	for range events {
		n++
	}
	if n != watchBuffer {
		t.Fatalf("%d events before the close, want %d", n, watchBuffer)
	}
}

func TestParse(t *testing.T) {
	dir := "/work/app"
	for _, c := range []struct {
		line string
		want []step
	}{
		{`{"type":"system","subtype":"status","status":"requesting","session_id":"s"}`, nil},
		{`{"type":"rate_limit_event","rate_limit_info":{}}`, nil},
		{`not json`, nil},
		{`{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"content_block_start","content_block":{"type":"tool_use","name":"Read"}}}`, nil},
		{`{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{"}}}`, nil},
		{`{"type":"result","subtype":"error_max_turns","is_error":true,"session_id":"s"}`, []step{{kind: stepSession, text: "s"}, {kind: stepResult, failed: true, text: "Claude Code failed: error_max_turns"}}},
		{`{"type":"result","subtype":"error_during_execution","is_error":true,"errors":["the API failed"]}`, []step{{kind: stepResult, failed: true, text: "the API failed"}}},
		{`{"type":"assistant","parent_tool_use_id":null,"message":{"content":[{"type":"tool_use","name":"Grep","input":{"pattern":"func Ask","path":"/work/app/internal"}},{"type":"tool_use","name":"Glob","input":{"pattern":"**/*.go","path":"/elsewhere"}},{"type":"tool_use","name":"Read","input":{"file_path":"/work/apple/x.go"}}]}}`,
			[]step{{kind: stepTool, tool: Tool{"Grep", "func Ask in internal"}}, {kind: stepTool, tool: Tool{"Glob", "**/*.go in /elsewhere"}}, {kind: stepTool, tool: Tool{"Read", "/work/apple/x.go"}}}},
	} {
		if got := parse([]byte(c.line), dir); !slices.Equal(got, c.want) {
			t.Errorf("parse(%s) = %+v, want %+v", c.line, got, c.want)
		}
	}
}

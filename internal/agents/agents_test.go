package agents

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/stevetosak/booster/internal/agentstate"
)

func TestWrite(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "state")
	// A program whose path the shell must not split or read.
	bin := filepath.Join(t.TempDir(), "it's $HOME here")
	if err := os.WriteFile(bin, []byte("#!/bin/sh\necho \"$*\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	f, err := Write(dir, bin, []string{"HOME=" + t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	var s struct {
		Hooks map[string][]struct {
			Matcher *string
			Hooks   []struct {
				Type, Command string
				Timeout       int
				Async         bool
			}
		}
	}
	b, err := os.ReadFile(f.ClaudeSettings)
	if err != nil || json.Unmarshal(b, &s) != nil {
		t.Fatalf("%s: %v", b, err)
	}
	var top map[string]any
	_ = json.Unmarshal(b, &top)
	if len(top) != 1 {
		t.Errorf("the settings hold more than hooks, which would override the Operator's: %s", b)
	}
	want := []string{"Elicitation", "ElicitationResult", "PermissionDenied", "PermissionRequest", "PostToolUse", "PostToolUseFailure", "PreToolUse", "SessionStart", "Stop", "StopFailure", "SubagentStart", "SubagentStop", "UserPromptSubmit"}
	var events []string
	for e, groups := range s.Hooks {
		events = append(events, e)
		// Only the hooks of the tools are bound to some, and no tool waits for them.
		ofTools := slices.Contains(claudeToolEvents, e)
		if len(groups) != 1 || (groups[0].Matcher != nil) != ofTools || len(groups[0].Hooks) != 1 {
			t.Fatalf("%s: %+v", e, groups)
		}
		h := groups[0].Hooks[0]
		if out, err := exec.Command("sh", "-c", h.Command).CombinedOutput(); err != nil || string(out) != "hook claude\n" {
			t.Errorf("%s runs %q: %q, %v", e, h.Command, out, err)
		}
		if h.Type != "command" || h.Timeout != 5 || h.Async != ofTools {
			t.Errorf("%s: %+v", e, h)
		}
	}
	slices.Sort(events)
	if !slices.Equal(events, want) {
		t.Errorf("hooks on %q, want %q", events, want)
	}
	for _, p := range []string{f.ClaudeSettings, f.PiExtension} {
		if st, err := os.Stat(p); err != nil || st.Mode().Perm() != 0o600 || filepath.Dir(p) != dir {
			t.Errorf("%s: %v, %v", p, st, err)
		}
	}
	if b, err := os.ReadFile(f.PiExtension); err != nil || string(b) != string(piExtension) {
		t.Errorf("the pi extension: %v", err)
	}
}

func TestClaudeState(t *testing.T) {
	const id = "e939917f-a647-44b9-bce2-23c5f3a71f64"
	type report = agentstate.Report
	cases := []struct {
		input string
		want  *report
	}{
		{`{"hook_event_name":"SessionStart","session_id":"` + id + `","source":"startup"}`, &report{Event: agentstate.Started, Agent: id}},
		{`{"hook_event_name":"SessionStart","session_id":"` + id + `","source":"clear"}`, &report{Event: agentstate.Started, Agent: id}},
		{`{"hook_event_name":"SessionStart","session_id":"` + id + `","source":"resume"}`, &report{Event: agentstate.Started, Agent: id}},
		{`{"hook_event_name":"SessionStart","session_id":"` + id + `","source":"compact"}`, &report{Event: agentstate.Renewed, Agent: id}},
		{`{"hook_event_name":"UserPromptSubmit","session_id":"` + id + `","prompt":"hi"}`, &report{Event: agentstate.Prompted, Prompt: "hi"}},
		{`{"hook_event_name":"UserPromptSubmit","prompt":"\n<task-notification>\n<task-id>b1</task-id>"}`, &report{Event: agentstate.Prompted, Woken: true, Untyped: true}},
		{`{"hook_event_name":"UserPromptSubmit","prompt":"<cross-session-message from=\"a1\">done</cross-session-message>"}`, &report{Event: agentstate.Prompted, Untyped: true}},
		{`{"hook_event_name":"UserPromptSubmit","prompt":"<b>bold</b> is what I want"}`, &report{Event: agentstate.Prompted, Prompt: "<b>bold</b> is what I want"}},
		{`{"hook_event_name":"UserPromptSubmit","prompt":"what is a <task-notification>?"}`, &report{Event: agentstate.Prompted, Prompt: "what is a <task-notification>?"}},
		{`{"hook_event_name":"UserPromptSubmit","prompt":"Read this:\n<pasted_content id=\"a1\">the log</pasted_content>"}`, &report{Event: agentstate.Prompted, Prompt: "Read this:\n the log"}},
		{`{"hook_event_name":"PermissionRequest","session_id":"` + id + `","tool_name":"Bash","tool_input":{"command":"ls"}}`, &report{Event: agentstate.Asked, Detail: "Bash"}},
		{`{"hook_event_name":"PermissionRequest","tool_name":"Bash","agent_id":"a67"}`, &report{Event: agentstate.Asked, Detail: "Bash"}},
		{`{"hook_event_name":"Elicitation","mcp_server_name":"drive"}`, &report{Event: agentstate.Asked, Detail: "drive"}},
		{`{"hook_event_name":"Elicitation"}`, &report{Event: agentstate.Asked, Detail: "MCP"}},
		{`{"hook_event_name":"ElicitationResult","agent_id":"a67"}`, &report{Event: agentstate.Answered}},
		{`{"hook_event_name":"Stop","background_tasks":[]}`, &report{Event: agentstate.Finished}},
		{`{"hook_event_name":"Stop","background_tasks":[{"id":"b","type":"shell","status":"running"},{"id":"c","type":"monitor"}]}`, &report{Event: agentstate.Finished, Background: 2}},
		{`{"hook_event_name":"Stop","session_crons":[{"id":"w","schedule":"5 9 22 12 *","recurring":false},{"id":"c","schedule":"0 9 * * *","recurring":true}]}`, &report{Event: agentstate.Finished, Wakeups: 1}},
		{`{"hook_event_name":"Stop","background_tasks":[{"id":"b","type":"shell"},{"id":"a","type":"subagent"}]}`, &report{Event: agentstate.Finished, Background: 2, Subagents: true}},
		{`{"hook_event_name":"Stop","last_assistant_message":"Merge it?","background_tasks":[{"id":"b","type":"shell","command":"make"},{"id":"c","type":"monitor","command":"tail -f log"},{"id":"a","type":"subagent"}]}`,
			&report{Event: agentstate.Finished, Text: "Merge it?", Background: 3, Programs: 2, Subagents: true}},
		{`{"hook_event_name":"StopFailure","error":"rate_limit","last_assistant_message":"Try again?"}`, &report{Event: agentstate.Finished}},
		{`{"hook_event_name":"Stop","agent_id":"a67"}`, nil},
		{`{"hook_event_name":"UserPromptSubmit","agent_id":"a67"}`, nil},
		{`{"hook_event_name":"SubagentStop","agent_id":"a67"}`, nil},
		{`{"hook_event_name":"PreToolUse","tool_name":"Bash"}`, nil},
		{`{}`, nil}, {``, nil}, {`not json`, nil}, {`[]`, nil}, {`{"hook_event_name":7}`, nil},
	}
	for _, c := range cases {
		h, err := ReadClaudeHook(strings.NewReader(c.input))
		got, ok := h.State()
		ok = ok && err == nil
		if ok != (c.want != nil) || ok && !reflect.DeepEqual(got, *c.want) {
			t.Errorf("%s:\n got %+v, %v\nwant %+v", c.input, got, ok, c.want)
		}
		if ok && got.Check() != nil {
			t.Errorf("%s: %v", c.input, got.Check())
		}
	}
}

// piHarness loads the extension as pi does and fires the events of a script.
// "key" is a key of the terminal, which the editor gets after the extension
// when that leaves it; "load" loads the extension anew, as /new does.
const piHarness = `
let text = "", takesKeys = () => undefined, calls = 0;
const ui = { getEditorText: () => text, setEditorText: (t) => (text = t), onTerminalInput: (h) => (takesKeys = h) };
const key = async (k) => {
  if (!takesKeys(k)?.consume) text = k === "\r" ? "" : k === "\x7f" ? text.slice(0, -1) : text + k;
  await new Promise((done) => setImmediate(() => setImmediate(done)));
  console.error(JSON.stringify(text));
};
const handlers = {};
const listeners = new Set();
const events = { on: (e, h) => { const l = [e, h]; listeners.add(l); return () => listeners.delete(l); } };
const pi = { on: (e, h) => (handlers[e] = h), events };
const load = async () => (await import(process.argv[2] + "?" + calls++)).default(pi);
await load();
for (const [e, event, ctx] of JSON.parse(process.argv[3])) {
  if (e === "key") {
    await key(event);
    continue;
  }
  if (e === "load") {
    await load();
    continue;
  }
  if (e.includes(":")) { // an event of another extension
    for (const [name, h] of [...listeners]) if (name === e) h(event);
    continue;
  }
  const c = { mode: ctx.mode ?? "tui", cwd: "/src/app", isIdle: () => ctx.idle ?? true, sessionManager: { getSessionId: () => ctx.id }, ui: ctx.editor && ui };
  await handlers[e]?.(event, c);
}
console.log(JSON.stringify(Object.keys(handlers)));
`

func TestPiExtension(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("CI has no node")
		}
		t.Skip("no node")
	}
	dir, err := os.MkdirTemp("", "pi") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	ext, harness, socket := filepath.Join(dir, "ext.ts"), filepath.Join(dir, "harness.mjs"), filepath.Join(dir, "s")
	for path, text := range map[string][]byte{ext: piExtension, harness: []byte(piHarness)} {
		if err := os.WriteFile(path, text, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	var mu sync.Mutex
	var got []string
	var seen atomic.Int32
	dropFirst := false
	l, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if seen.Add(1) == 1 {
			if dropFirst {
				panic(http.ErrAbortHandler) // the connection breaks
			}
			time.Sleep(50 * time.Millisecond) // a slow answer must not reorder the reports
		}
		mu.Lock()
		defer mu.Unlock()
		got = append(got, r.Method+" "+r.URL.Path+" "+string(b))
		w.WriteHeader(http.StatusInternalServerError) // an error must not stop the reports
	})}
	go func() { _ = srv.Serve(l) }()
	t.Cleanup(func() { _ = srv.Close() })

	run := func(script string, env ...string) ([]string, string) {
		t.Helper()
		mu.Lock()
		got = nil
		mu.Unlock()
		seen.Store(0)
		cmd := exec.Command(node, harness, ext, script)
		cmd.Env = append([]string{"PATH=" + os.Getenv("PATH")}, env...)
		out, err := cmd.Output()
		if err != nil {
			t.Fatalf("node: %v\n%s", err, err.(*exec.ExitError).Stderr)
		}
		mu.Lock()
		defer mu.Unlock()
		return got, strings.TrimSpace(string(out))
	}
	inSession := []string{EnvSocket + "=" + socket, EnvSession + "=s1"}
	cases := []struct {
		name, script string
		want         []string
	}{
		{"a run", `[["session_start",{"reason":"startup"},{"id":"i1"}],["agent_start",{},{}],["rpiv:ask-user:blocked",{"active":true,"toolCallId":"c1"}],["rpiv:ask-user:blocked",{"active":false,"toolCallId":"c1"}],["agent_settled",{"aborted":true},{}]]`,
			[]string{`{"event":"started","agent":"i1"}`, `{"event":"prompted"}`, `{"event":"asked","detail":"question"}`, `{"event":"answered"}`, `{"event":"finished"}`}},
		{"a last text", `[["session_start",{"reason":"startup"},{"id":"i1"}],["agent_start",{},{}],["agent_end",{"messages":[{"role":"assistant","content":[{"type":"text","text":"First."}]},{"role":"toolResult","content":[]},{"role":"assistant","content":[{"type":"thinking","thinking":"hm"},{"type":"text","text":"Done."},{"type":"text","text":"Merge it?"}]}]},{}],["agent_settled",{"aborted":false},{}]]`,
			[]string{`{"event":"started","agent":"i1"}`, `{"event":"prompted"}`, `{"event":"finished","text":"Done.\n\nMerge it?"}`}},
		{"what was typed", `[["session_start",{"reason":"startup"},{"id":"i1"}],["input",{"text":"Draw the harbor map","source":"interactive"},{}],["agent_start",{},{}],["input",{"text":"and the piers","source":"interactive","streamingBehavior":"steer"},{}],["agent_start",{},{}],["input",{"text":"from an extension","source":"extension"},{}],["agent_start",{},{}]]`,
			[]string{`{"event":"started","agent":"i1"}`, `{"event":"prompted","prompt":"Draw the harbor map"}`, `{"event":"prompted"}`, `{"event":"prompted"}`}},
		{"a run that the Operator stopped", `[["session_start",{"reason":"startup"},{"id":"i1"}],["agent_end",{"messages":[{"role":"assistant","content":[{"type":"text","text":"Shall I"}]}]},{}],["agent_settled",{"aborted":true},{}]]`,
			[]string{`{"event":"started","agent":"i1"}`, `{"event":"finished"}`}},
		{"a run with no text", `[["session_start",{"reason":"startup"},{"id":"i1"}],["agent_end",{},{}],["agent_settled",{},{}]]`,
			[]string{`{"event":"started","agent":"i1"}`, `{"event":"finished"}`}},
		{"a panel that stays open", `[["session_start",{"reason":"new"},{"id":"i2"}],["ui_prompt_start",{"kind":"custom"},{}],["ui_prompt_end",{"kind":"custom"},{}]]`,
			[]string{`{"event":"started","agent":"i2"}`}},
		{"after a shutdown", `[["session_start",{"reason":"startup"},{"id":"i1"}],["session_shutdown",{"reason":"reload"},{}],["rpiv:ask-user:blocked",{"active":true}]]`,
			[]string{`{"event":"started","agent":"i1"}`}},
		{"a session started twice", `[["session_start",{"reason":"startup"},{"id":"i1"}],["session_start",{"reason":"new"},{"id":"i2"}],["rpiv:ask-user:blocked",{"active":true}]]`,
			[]string{`{"event":"started","agent":"i1"}`, `{"event":"started","agent":"i2"}`, `{"event":"asked","detail":"question"}`}},
		{"a malformed question", `[["session_start",{"reason":"startup"},{"id":"i1"}],["rpiv:ask-user:blocked",null],["rpiv:ask-user:blocked",{}]]`,
			[]string{`{"event":"started","agent":"i1"}`, `{"event":"answered"}`, `{"event":"answered"}`}},
		{"a reload in a run", `[["session_start",{"reason":"reload"},{"id":"i1","idle":false}]]`, []string{`{"event":"renewed","agent":"i1"}`, `{"event":"prompted"}`}},
		{"resumed while it runs", `[["session_start",{"reason":"resume"},{"id":"i1","idle":false}]]`, []string{`{"event":"started","agent":"i1"}`}},
		{"a reload at rest", `[["session_start",{"reason":"reload"},{"id":"i1"}]]`, []string{`{"event":"started","agent":"i1"}`}},
		{"settled, and going on", `[["session_start",{"reason":"startup"},{"id":"i1"}],["agent_settled",{},{"idle":false}]]`, []string{`{"event":"started","agent":"i1"}`}},
		{"no terminal", `[["session_start",{"reason":"startup"},{"id":"i1","mode":"print"}],["agent_start",{},{}],["rpiv:ask-user:blocked",{"active":true}],["agent_settled",{},{}]]`, nil},
		{"before the session", `[["agent_start",{},{}],["tool_result",{"toolName":"write","input":{"path":"a.go"}},{}]]`, nil},
	}
	for _, c := range cases {
		got, _ := run(c.script, inSession...)
		var want []string
		for _, w := range c.want {
			want = append(want, "POST /api/sessions/s1/agent "+w)
		}
		if !slices.Equal(got, want) {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, want)
		}
	}
	// What it writes, with the paths as pi's tools resolve them; a write that
	// failed, a read and an input of another shape say nothing.
	written, _ := run(`[["session_start",{"reason":"startup"},{"id":"i1"}],
		["tool_result",{"toolName":"write","input":{"path":"docs/plan.md"}},{}],
		["tool_result",{"toolName":"edit","input":{"path":"@/src/lib/b.go"},"isError":false},{}],
		["tool_result",{"toolName":"edit","input":{"path":"~/c.go"}},{}],
		["tool_result",{"toolName":"write","input":{"path":"failed.go"},"isError":true},{}],
		["tool_result",{"toolName":"read","input":{"path":"read.go"}},{}],
		["tool_result",{"toolName":"write","input":{"path":7}},{}],["tool_result",{"toolName":"write"},{}],["tool_result",null,{}]]`, append(inSession, "HOME=/home/u")...)
	if want := []string{
		`POST /api/sessions/s1/agent {"event":"started","agent":"i1"}`,
		`POST /api/sessions/s1/work {"files":["/src/app/docs/plan.md"]}`,
		`POST /api/sessions/s1/work {"files":["/src/lib/b.go"]}`,
		`POST /api/sessions/s1/work {"files":["/home/u/c.go"]}`,
	}; !slices.Equal(written, want) {
		t.Errorf("the written files:\n got %q\nwant %q", written, want)
	}
	// Whether text stands in its editor, and the text set aside for a prompt of
	// the core's.
	aside, _ := json.Marshal(PiAside)
	for _, c := range []struct {
		name, script string
		want         []string
	}{
		{"text typed, deleted and sent", `[["key","a"],["key","b"],["key","\u007f"],["key","\u007f"],["key","c"],["key","\r"]]`,
			[]string{"false", "true", "false", "true", "false"}},
		{"text aside for a prompt", `[["key","half"],["key",` + string(aside) + `],["key","\u001b[I"],["key","a prompt"],["key","\r"]]`,
			[]string{"false", "true", "false", "true"}},
		{"text aside for a prompt that begins a conversation", `[["key","half"],["key",` + string(aside) + `],["load"],["session_start",{"reason":"new"},{"id":"i2","editor":true}]]`,
			[]string{"false", "true", "false", "true"}},
	} {
		got, _ := run(strings.Replace(c.script, "[", `[["session_start",{"reason":"startup"},{"id":"i1","editor":true}],`, 1), inSession...)
		var drafts []string
		for _, line := range got {
			if word, ok := strings.CutPrefix(line, `POST /api/sessions/s1/draft {"draft":`); ok {
				drafts = append(drafts, strings.TrimSuffix(word, "}"))
			}
		}
		if !slices.Equal(drafts, c.want) {
			t.Errorf("%s: reported %q, want %q", c.name, drafts, c.want)
		}
	}
	if got, handlers := run(cases[0].script); len(got) != 0 || handlers != "[]" {
		t.Errorf("outside booster: reports %q, handlers %s", got, handlers)
	}
	dropFirst = true
	if got, _ := run(cases[0].script, inSession...); len(got) != len(cases[0].want)-1 {
		t.Errorf("after a broken connection: %q, want the %d reports after it", got, len(cases[0].want)-1)
	}
	start := time.Now()
	run(cases[0].script, EnvSocket+"="+filepath.Join(dir, "none"), EnvSession+"=s1")
	if took := time.Since(start); took > 3*time.Second {
		t.Errorf("with no core the extension took %s", took)
	}
}

// TestALongPromptIsCut: it keeps its beginning and its end, whole characters.
func TestALongPromptIsCut(t *testing.T) {
	h := ClaudeHook{Event: "UserPromptSubmit", Prompt: "Draw the harbor " + strings.Repeat("é", 5000) + " with its piers"}
	r, ok := h.State()
	if !ok || len(r.Prompt) > 2*maxPromptText+10 || !utf8.ValidString(r.Prompt) || !strings.HasPrefix(r.Prompt, "Draw the harbor é") || !strings.HasSuffix(r.Prompt, "é with its piers") {
		t.Errorf("%d bytes, %v", len(r.Prompt), ok)
	}
}

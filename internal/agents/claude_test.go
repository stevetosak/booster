package agents

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/gittest"
)

func TestClaudeWork(t *testing.T) {
	sub := func(e agentwork.Event, kind, task string) *agentwork.Report {
		return &agentwork.Report{Subagent: &agentwork.SubagentReport{Event: e, ID: "a1", Type: kind, Task: task}}
	}
	files := func(by string, paths ...string) *agentwork.Report { return &agentwork.Report{Files: paths, By: by} }
	turn := &agentwork.Report{Tool: &agentwork.ToolReport{Event: agentwork.Ended}} // a turn's start and its end: no tool runs
	for input, want := range map[string]*agentwork.Report{
		`{"hook_event_name":"SubagentStart","agent_id":"a1","agent_type":"Explore"}`:                                                                                                      sub(agentwork.Started, "Explore", ""),
		`{"hook_event_name":"SubagentStop","agent_id":"a1","agent_type":"Explore","background_tasks":[]}`:                                                                                 sub(agentwork.Ended, "Explore", ""),
		`{"hook_event_name":"PostToolUse","tool_name":"Agent","tool_input":{"description":"reads","subagent_type":"Explore"},"tool_response":{"status":"async_launched","agentId":"a1"}}`: sub(agentwork.Named, "Explore", "reads"),
		`{"hook_event_name":"PostToolUse","tool_name":"Agent","tool_input":{"description":"reads"},"tool_response":{"status":"completed","agentId":"a1","agentType":"web-fetch"}}`:        sub(agentwork.Ended, "web-fetch", "reads"),
		`{"hook_event_name":"PostToolUse","tool_name":"Agent","tool_input":{"description":"reads"},"tool_response":"refused"}`:                                                            nil,

		`{"hook_event_name":"Stop","background_tasks":[]}`: {Tool: turn.Tool, Running: []agentwork.Subagent{}},
		`{"hook_event_name":"Stop","background_tasks":[{"id":"b1","type":"shell","description":"make"},{"id":"a1","type":"subagent","description":"reads","agent_type":"Explore"}]}`: {Tool: turn.Tool, Running: []agentwork.Subagent{{ID: "a1", Type: "Explore", Task: "reads"}}},
		`{"hook_event_name":"Stop"}`:        turn,
		`{"hook_event_name":"StopFailure"}`: turn,

		`{"hook_event_name":"PostToolUse","tool_name":"Write","tool_input":{"file_path":"/src/a.go","content":"x"},"tool_response":{"type":"create"}}`:                                      files("", "/src/a.go"),
		`{"hook_event_name":"PostToolUse","tool_name":"Edit","agent_id":"a1","agent_type":"Explore","tool_input":{"file_path":"/src/a.go"},"tool_response":{}}`:                             files("a1", "/src/a.go"),
		`{"hook_event_name":"PostToolUse","tool_name":"NotebookEdit","tool_input":{"notebook_path":"/src/n.ipynb"},"tool_response":{}}`:                                                     files("", "/src/n.ipynb"),
		`{"hook_event_name":"PostToolUse","tool_name":"Write","tool_input":{"file_path":"a.go"}}`:                                                                                           nil,
		`{"hook_event_name":"PostToolUse","tool_name":"Bash","tool_input":{"command":"ls"},"tool_response":{"stdout":"a"}}`:                                                                 nil,
		`{"hook_event_name":"PostToolUse","tool_name":"Bash","tool_input":{"command":"x"},"tool_response":{"bashEditDiff":{"changedFiles":["/src/a","/src/b"],"deletedFiles":["/src/b"]}}}`: files("", "/src/a"),
		`{"hook_event_name":"PostToolUse","tool_name":"Bash","tool_input":{"command":"x"},"tool_response":{"bashEditDiff":{"changedFiles":["/src/b"],"deletedFiles":["/src/b"]}}}`:          nil,

		`{"hook_event_name":"UserPromptSubmit","prompt":"hi"}`: turn,
	} {
		h, err := ReadClaudeHook(strings.NewReader(input))
		if err != nil {
			t.Fatalf("%s: %v", input, err)
		}
		got, ok := h.Work()
		if ok != (want != nil) || ok && !reflect.DeepEqual(got, *want) {
			t.Errorf("%s:\n got %+v, %v\nwant %+v", input, got, ok, want)
		}
	}
}

func TestClaudeToolNow(t *testing.T) {
	started := func(name, detail string) *agentwork.ToolReport {
		return &agentwork.ToolReport{Event: agentwork.Started, ID: "t1", Name: name, Detail: detail}
	}
	ended := &agentwork.ToolReport{Event: agentwork.Ended, ID: "t1"}
	for input, want := range map[string]*agentwork.ToolReport{
		`{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_use_id":"t1","tool_input":{"command":"go test ./...","description":"Run the tests"}}`:                started("Bash", "go test ./..."),
		`{"hook_event_name":"PreToolUse","tool_name":"Edit","tool_use_id":"t1","tool_input":{"file_path":"/src/a.go","old_string":"x"}}`:                               started("Edit", "/src/a.go"),
		`{"hook_event_name":"PreToolUse","tool_name":"NotebookEdit","tool_use_id":"t1","tool_input":{"notebook_path":"/src/n.ipynb"}}`:                                 started("NotebookEdit", "/src/n.ipynb"),
		`{"hook_event_name":"PreToolUse","tool_name":"Agent","tool_use_id":"t1","tool_input":{"description":"reads the styles","prompt":"Read …"}}`:                    started("Agent", "reads the styles"),
		`{"hook_event_name":"PreToolUse","tool_name":"WebFetch","tool_use_id":"t1","tool_input":{"url":"https://go.dev","prompt":"the version"}}`:                      started("WebFetch", "https://go.dev"),
		`{"hook_event_name":"PreToolUse","tool_name":"WebSearch","tool_use_id":"t1","tool_input":{"query":"go 1.27"}}`:                                                 started("WebSearch", "go 1.27"),
		`{"hook_event_name":"PreToolUse","tool_name":"AskUserQuestion","tool_use_id":"t1","tool_input":{"questions":[{"question":"Which one?"},{"question":"And?"}]}}`: started("AskUserQuestion", "Which one?"),
		`{"hook_event_name":"PreToolUse","tool_name":"mcp__drive__list","tool_use_id":"t1","tool_input":{"page":2}}`:                                                   started("mcp__drive__list", ""),
		`{"hook_event_name":"PreToolUse","tool_name":"mcp__drive__find","tool_use_id":"t1","tool_input":"text"}`:                                                       started("mcp__drive__find", ""),
		`{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_use_id":"t1","agent_id":"a1","tool_input":{"command":"ls"}}`:                                         nil, // a subagent's
		`{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"ls"}}`:                                                                            nil, // no id to end it by
		`{"hook_event_name":"PostToolUse","tool_name":"Bash","tool_use_id":"t1","tool_response":{"stdout":""}}`:                                                        ended,
		`{"hook_event_name":"PostToolUse","tool_name":"Write","tool_use_id":"t1","tool_input":{"file_path":"/src/a.go"}}`:                                              ended,
		`{"hook_event_name":"PostToolUseFailure","tool_name":"Bash","tool_use_id":"t1","error":"exit 1"}`:                                                              ended,
		`{"hook_event_name":"PermissionDenied","tool_name":"Bash","tool_use_id":"t1"}`:                                                                                 ended,
		`{"hook_event_name":"PostToolUse","tool_name":"Bash"}`:                                                                                                         nil,
		`{"hook_event_name":"Stop","agent_id":"a1"}`:                                                                                                                   nil,
	} {
		h, err := ReadClaudeHook(strings.NewReader(input))
		if err != nil {
			t.Fatalf("%s: %v", input, err)
		}
		got, ok := h.Work()
		if ok != (want != nil) || ok && !reflect.DeepEqual(got.Tool, want) {
			t.Errorf("%s:\n got %+v, %v\nwant %+v", input, got.Tool, ok, want)
		}
	}
}

func TestClaudeStatusSaysTheUsageAndTheLimits(t *testing.T) {
	const input = `{"session_id":"x","model":{"id":"claude-opus-5-5","display_name":"Opus 5.5"},"effort":{"level":"xhigh"},
		"context_window":{"total_input_tokens":123456,"context_window_size":1000000,"used_percentage":41},
		"rate_limits":{"five_hour":{"used_percentage":35.5,"resets_at":1797045000}},"workspace":{"project_dir":"/src"}}`
	s, err := ReadClaudeStatus([]byte(input))
	if err != nil || s.Workspace.Project != "/src" {
		t.Fatalf("%+v, %v", s, err)
	}
	got, ok := s.Work()
	want := agentwork.Report{
		Usage:  &agentwork.Usage{Model: "Opus 5.5", ModelID: "claude-opus-5-5", Effort: "xhigh", Context: agentwork.Context{Tokens: 123456, Size: 1_000_000, Percent: 41}},
		Limits: &agentwork.Limits{FiveHour: &agentwork.Window{Percent: 35.5, ResetsAt: time.Unix(1797045000, 0).UTC()}},
	}
	if !ok || !reflect.DeepEqual(got, want) {
		t.Errorf("\n got %+v, %v\nwant %+v", got, ok, want)
	}

	// Before the first answer, and for an account with no limits.
	s, err = ReadClaudeStatus([]byte(`{"model":{"id":"m"},"context_window":{"total_input_tokens":0,"used_percentage":null,"current_usage":null}}`))
	if got, ok := s.Work(); err != nil || !ok || got.Limits != nil || *got.Usage != (agentwork.Usage{Model: "m", ModelID: "m"}) {
		t.Errorf("at the start: %+v, %v, %v", got, ok, err)
	}
	if s, err := ReadClaudeStatus([]byte(`{}`)); err != nil {
		t.Fatal(err)
	} else if got, ok := s.Work(); ok {
		t.Errorf("an input with no model says %+v", got)
	}
}

// TestTheTapGoesOnlyInFrontOfAnOwnLine: Claude Code gives a row to any status
// line, so without one of the Operator's own booster adds none.
func TestTheTapGoesOnlyInFrontOfAnOwnLine(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "it's here")
	if err := os.WriteFile(bin, []byte("#!/bin/sh\necho \"$*\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, settings string
		tap            bool
	}{
		{"none", `{"model":"opus"}`, false},
		{"broken", `{"statusLine":`, false},
		{"their own", `{"statusLine":{"type":"command","command":"mine","padding":2}}`, true},
	} {
		home := t.TempDir()
		write(t, filepath.Join(home, ".claude", "settings.json"), c.settings)
		f, err := Write(t.TempDir(), bin, []string{"HOME=" + home})
		if err != nil {
			t.Fatal(err)
		}
		var s struct {
			StatusLine map[string]any `json:"statusLine"`
		}
		b, err := os.ReadFile(f.ClaudeSettings)
		if err != nil || json.Unmarshal(b, &s) != nil {
			t.Fatalf("%s: %v", b, err)
		}
		if !c.tap {
			if s.StatusLine != nil {
				t.Errorf("%s: a tap %v", c.name, s.StatusLine)
			}
			continue
		}
		// Any other key would go over the Operator's.
		if len(s.StatusLine) != 2 || s.StatusLine["type"] != "command" {
			t.Fatalf("%s: %v", c.name, s.StatusLine)
		}
		if out, err := exec.Command("sh", "-c", s.StatusLine["command"].(string)).CombinedOutput(); err != nil || string(out) != "statusline claude\n" {
			t.Errorf("%s runs %q, %v", c.name, out, err)
		}
	}
}

func TestClaudeStatusLineIsTheStrongestOne(t *testing.T) {
	gittest.Isolate(t)
	root := gittest.Dir(t)
	repo := gittest.Repo(t, filepath.Join(root, "repo"))
	tree := gittest.Worktree(t, repo, filepath.Join(root, "tree"), "feat")
	home, other := filepath.Join(root, "home"), filepath.Join(root, "other")
	environ := []string{"HOME=" + home}
	line := func(command string) string { return `{"statusLine":{"type":"command","command":"` + command + `"}}` }
	check := func(what, dir string, environ []string, want string) {
		t.Helper()
		if got := ClaudeStatusLine(dir, environ); got != want {
			t.Errorf("%s: %q, want %q", what, got, want)
		}
	}

	check("no settings at all", tree, environ, "")
	write(t, filepath.Join(home, ".claude", "settings.json"), line("user"))
	check("the user's", tree, environ, "user")
	check("outside a repository", root, environ, "user")
	check("no folder", "", environ, "user")
	write(t, filepath.Join(other, "settings.json"), line("config dir"))
	check("another config folder", tree, append(environ, "CLAUDE_CONFIG_DIR="+other), "config dir")
	write(t, filepath.Join(tree, ".claude", "settings.json"), line("project"))
	check("the project's", tree, environ, "project")
	check("the project's counts only where it is", repo, environ, "user")
	write(t, filepath.Join(tree, ".claude", "settings.local.json"), line("local"))
	check("the local one of the folder", tree, environ, "local")
	write(t, filepath.Join(repo, ".claude", "settings.local.json"), line("main local"))
	check("the local one of the main checkout", tree, environ, "main local")
	write(t, filepath.Join(repo, ".claude", "settings.local.json"), `{"statusLine":{"type":"other","command":"x"}}`)
	check("one of no known type", tree, environ, "local")
}

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

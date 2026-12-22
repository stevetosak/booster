package agents

import (
	"cmp"
	"encoding/json"
	"io"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
)

// claudeEvents are the hooks that Claude Code waits for. None of them runs per
// tool call: the title says when a question was answered (see agentstate).
var claudeEvents = []string{"SessionStart", "UserPromptSubmit", "PermissionRequest", "Elicitation", "ElicitationResult", "Stop", "StopFailure", "SubagentStart", "SubagentStop"}

const (
	// claudeWorkTools are the tools whose result names written files or a
	// subagent.
	claudeWorkTools = "Write|Edit|NotebookEdit|Bash|Agent"
	// claudeNowTools are the tools whose start and end booster hears, to say
	// what the agent does now: those that can take long, and the question to
	// the Operator. A read or a search of files ends in milliseconds, so it is
	// not worth a process.
	claudeNowTools = claudeWorkTools + "|WebFetch|WebSearch|AskUserQuestion|mcp__.*"
)

// claudeToolEvents are the hooks on claudeNowTools. They run in the
// background, so that no tool call waits for them.
var claudeToolEvents = []string{"PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionDenied"}

type (
	hookCommand struct {
		Type    string `json:"type"`
		Command string `json:"command"`
		Timeout int    `json:"timeout"` // seconds
		Async   bool   `json:"async,omitempty"`
	}
	hookGroup struct {
		Matcher string        `json:"matcher,omitempty"`
		Hooks   []hookCommand `json:"hooks"`
	}
	statusLine struct {
		Type    string `json:"type"`
		Command string `json:"command"`
	}
	settings struct {
		Hooks map[string][]hookGroup `json:"hooks"`
		// StatusLine is the tap (see claude_statusline.go). Claude Code merges
		// it key by key with the Operator's own, so their padding and refresh
		// interval stay.
		StatusLine *statusLine `json:"statusLine,omitempty"`
	}
)

// claudeSettings has the hooks, which Claude Code runs beside the user's own,
// and with tap the status line command in front of the Operator's.
func claudeSettings(booster string, tap bool) settings {
	hook := func(async bool) []hookCommand {
		return []hookCommand{{Type: "command", Command: shellQuote(booster) + " hook claude", Timeout: 5, Async: async}}
	}
	s := settings{Hooks: map[string][]hookGroup{}}
	for _, e := range claudeToolEvents {
		s.Hooks[e] = []hookGroup{{Matcher: claudeNowTools, Hooks: hook(true)}}
	}
	for _, e := range claudeEvents {
		s.Hooks[e] = []hookGroup{{Hooks: hook(false)}}
	}
	if tap {
		s.StatusLine = &statusLine{Type: "command", Command: shellQuote(booster) + " statusline claude"}
	}
	return s
}

// ClaudeHook is what Claude Code gives a hook on stdin, as far as booster
// reads it.
type ClaudeHook struct {
	Event        string `json:"hook_event_name"`
	Session      string `json:"session_id"`
	Source       string `json:"source"` // SessionStart
	Prompt       string `json:"prompt"` // UserPromptSubmit
	Tool         string `json:"tool_name"`
	ToolUse      string `json:"tool_use_id"`
	MCPServer    string `json:"mcp_server_name"`
	Subagent     string `json:"agent_id"` // set when the event is a subagent's
	SubagentType string `json:"agent_type"`
	LastText     string `json:"last_assistant_message"` // Stop
	// Background is every background task that runs when a turn ends; nil when
	// Claude Code does not say.
	Background []struct {
		ID          string `json:"id"`
		Type        string `json:"type"`
		Description string `json:"description"`
		AgentType   string `json:"agent_type"`
		Command     string `json:"command"` // of a program: a shell or a monitor
	} `json:"background_tasks"`
	// Crons are the wakeups that are planned when a turn ends. A resume brings
	// the recurring ones back, but not the next one of a loop that paces itself.
	Crons []struct {
		Recurring bool `json:"recurring"`
	} `json:"session_crons"`
	// Input and Response are a tool's; their shape is the tool's own.
	Input    json.RawMessage `json:"tool_input"`
	Response json.RawMessage `json:"tool_response"`
}

const (
	// backgroundAgent is the type of a background task that is a subagent.
	backgroundAgent = "subagent"
	// notification begins the prompt that Claude Code gives itself when a
	// background task ended.
	notification = "<task-notification>"
)

// givenPrompt is how a prompt begins that nobody typed: Claude Code gives a
// session what a background task or another session has to say in a tag whose
// name has a dash.
var givenPrompt = regexp.MustCompile(`^\s*<[a-z]+(-[a-z]+)+[ >]`)

// pasteTag stands around what was pasted into a prompt.
var pasteTag = regexp.MustCompile(`</?pasted_content[^>]*>`)

// maxPromptText is how many bytes of a prompt's beginning and of its end reach
// the core, which only names the session by it.
const maxPromptText = 2000

// promptText is what the prompt says, without the middle of a long one.
func (h ClaudeHook) promptText() string {
	text := strings.TrimSpace(pasteTag.ReplaceAllString(h.Prompt, " "))
	if len(text) > 2*maxPromptText {
		text = text[:maxPromptText] + " … " + text[len(text)-maxPromptText:]
	}
	return strings.ToValidUTF8(text, "")
}

// ReadClaudeHook reads the input of one of Claude Code's hooks.
func ReadClaudeHook(input io.Reader) (h ClaudeHook, err error) {
	err = json.NewDecoder(input).Decode(&h)
	return h, err
}

// State is what the event says of the session's state; ok is false when it
// says nothing of it.
func (h ClaudeHook) State() (r agentstate.Report, ok bool) {
	if h.Subagent != "" && h.Event != "PermissionRequest" && h.Event != "Elicitation" && h.Event != "ElicitationResult" {
		return r, false // a subagent's turn is not the session's; its question is
	}
	switch h.Event {
	case "SessionStart":
		r = agentstate.Report{Event: agentstate.Started, Agent: h.Session}
		if h.Source == "compact" { // in the middle of a turn
			r.Event = agentstate.Renewed
		}
	case "UserPromptSubmit":
		r = agentstate.Report{Event: agentstate.Prompted, Woken: strings.HasPrefix(strings.TrimSpace(h.Prompt), notification), Untyped: givenPrompt.MatchString(h.Prompt)}
		if !r.Untyped {
			r.Prompt = h.promptText()
		}
	case "PermissionRequest":
		r = agentstate.Report{Event: agentstate.Asked, Detail: h.Tool}
	case "Elicitation":
		r = agentstate.Report{Event: agentstate.Asked, Detail: "MCP"}
		if h.MCPServer != "" {
			r.Detail = h.MCPServer
		}
	case "ElicitationResult":
		r = agentstate.Report{Event: agentstate.Answered}
	case "Stop", "StopFailure":
		r = agentstate.Report{Event: agentstate.Finished, Text: h.LastText, Background: len(h.Background)}
		if h.Event == "StopFailure" {
			r.Text = "" // a fault of the program's, and no word of the agent's
		}
		for _, task := range h.Background {
			if task.Type == backgroundAgent {
				r.Subagents = true
			}
			if task.Command != "" {
				r.Programs++
			}
		}
		for _, cron := range h.Crons {
			if !cron.Recurring {
				r.Wakeups++
			}
		}
	default:
		return r, false
	}
	return r, true
}

// Work is what the event says of the tool that runs, the subagents and the
// written files; ok is false when it says nothing of them.
func (h ClaudeHook) Work() (r agentwork.Report, ok bool) {
	switch h.Event {
	case "SubagentStart":
		r.Subagent = &agentwork.SubagentReport{Event: agentwork.Started, ID: h.Subagent, Type: h.SubagentType}
	case "SubagentStop":
		r.Subagent = &agentwork.SubagentReport{Event: agentwork.Ended, ID: h.Subagent, Type: h.SubagentType}
	case "Stop":
		if h.Subagent == "" && h.Background != nil {
			r.Running = []agentwork.Subagent{}
			for _, task := range h.Background {
				if task.Type == backgroundAgent {
					r.Running = append(r.Running, agentwork.Subagent{ID: task.ID, Type: task.AgentType, Task: task.Description})
				}
			}
		}
	case "PostToolUse":
		r = h.toolWork()
	}
	r.Tool = h.toolNow()
	return r, !r.Empty() && r.Check() == nil
}

// toolNow is what the event says of the tool the agent runs now. A subagent's
// tools are its own: the agent runs the subagent.
func (h ClaudeHook) toolNow() *agentwork.ToolReport {
	if h.Subagent != "" {
		return nil
	}
	switch h.Event {
	case "PreToolUse":
		return &agentwork.ToolReport{Event: agentwork.Started, ID: h.ToolUse, Name: h.Tool, Detail: h.toolDetail()}
	case "PostToolUse", "PostToolUseFailure", "PermissionDenied":
		if h.ToolUse == "" {
			return nil // an end with no id would end the others too
		}
		return &agentwork.ToolReport{Event: agentwork.Ended, ID: h.ToolUse}
	case "UserPromptSubmit", "Stop", "StopFailure": // the turn before may have ended with an Esc
		return &agentwork.ToolReport{Event: agentwork.Ended}
	}
	return nil
}

// toolDetail is what one of claudeNowTools works on: its command, file,
// address, query or question, or the task of a subagent.
func (h ClaudeHook) toolDetail() string {
	var in struct {
		Command     string `json:"command"`
		File        string `json:"file_path"`
		Notebook    string `json:"notebook_path"`
		URL         string `json:"url"`
		Query       string `json:"query"`
		Description string `json:"description"`
		Questions   []struct {
			Question string `json:"question"`
		} `json:"questions"`
	}
	_ = json.Unmarshal(h.Input, &in)
	detail := cmp.Or(in.Command, in.File, in.Notebook, in.URL, in.Query)
	if detail == "" && len(in.Questions) > 0 {
		detail = in.Questions[0].Question
	}
	return cmp.Or(detail, in.Description)
}

// toolWork is what the result of one of claudeWorkTools says.
func (h ClaudeHook) toolWork() (r agentwork.Report) {
	var in struct {
		File        string `json:"file_path"`
		Notebook    string `json:"notebook_path"`
		Description string `json:"description"`
		Type        string `json:"subagent_type"`
	}
	var out struct {
		// Of Agent.
		ID     string `json:"agentId"`
		Type   string `json:"agentType"`
		Status string `json:"status"`
		// Of Bash: the files the command changed, when Claude Code records
		// them (its bashEditDiffEnabled).
		Diff struct {
			Changed []string `json:"changedFiles"`
			Deleted []string `json:"deletedFiles"`
		} `json:"bashEditDiff"`
	}
	// A tool's response may be a plain text; it then says nothing here.
	_, _ = json.Unmarshal(h.Input, &in), json.Unmarshal(h.Response, &out)
	switch h.Tool {
	case "Agent":
		if out.ID == "" {
			return r
		}
		r.Subagent = &agentwork.SubagentReport{Event: agentwork.Named, ID: out.ID, Type: out.Type, Task: in.Description}
		if out.Type == "" {
			r.Subagent.Type = in.Type
		}
		if out.Status == "completed" {
			r.Subagent.Event = agentwork.Ended
		}
		return r
	case "Bash":
		r.Files = slices.DeleteFunc(out.Diff.Changed, func(path string) bool { return slices.Contains(out.Diff.Deleted, path) })
	case "NotebookEdit":
		r.Files = []string{in.Notebook}
	default:
		r.Files = []string{in.File}
	}
	r.Files = slices.DeleteFunc(r.Files, func(path string) bool { return !filepath.IsAbs(path) })
	if len(r.Files) > 0 {
		r.By = h.Subagent
	}
	return r
}

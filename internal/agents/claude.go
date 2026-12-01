package agents

import (
	"encoding/json"
	"io"

	"github.com/stevetosak/booster/internal/agentstate"
)

// claudeEvents are the hooks booster gives Claude Code. None runs per tool
// call: the title says when a question was answered (see agentstate).
var claudeEvents = []string{"SessionStart", "UserPromptSubmit", "PermissionRequest", "Elicitation", "ElicitationResult", "Stop", "StopFailure"}

type (
	hookCommand struct {
		Type    string `json:"type"`
		Command string `json:"command"`
		Timeout int    `json:"timeout"` // seconds
	}
	hookGroup struct {
		Hooks []hookCommand `json:"hooks"`
	}
	settings struct {
		Hooks map[string][]hookGroup `json:"hooks"`
	}
)

// claudeSettings has only hooks; Claude Code runs them beside the user's own.
func claudeSettings(booster string) settings {
	hook := hookGroup{Hooks: []hookCommand{{Type: "command", Command: shellQuote(booster) + " hook claude", Timeout: 5}}}
	s := settings{Hooks: map[string][]hookGroup{}}
	for _, e := range claudeEvents {
		s.Hooks[e] = []hookGroup{hook}
	}
	return s
}

// claudeInput is what Claude Code gives a hook on stdin, as far as booster
// reads it.
type claudeInput struct {
	Event      string `json:"hook_event_name"`
	Session    string `json:"session_id"`
	Source     string `json:"source"` // SessionStart
	Tool       string `json:"tool_name"`
	MCPServer  string `json:"mcp_server_name"`
	Subagent   string `json:"agent_id"` // set when the event is a subagent's
	Background []struct {
		Type string `json:"type"`
	} `json:"background_tasks"`
}

// ClaudeReport reads the input of one of Claude Code's hooks; ok is false for
// one that says nothing about the session's state.
func ClaudeReport(input io.Reader) (r agentstate.Report, ok bool) {
	var in claudeInput
	if err := json.NewDecoder(input).Decode(&in); err != nil {
		return r, false
	}
	if in.Subagent != "" && in.Event != "PermissionRequest" && in.Event != "Elicitation" && in.Event != "ElicitationResult" {
		return r, false // a subagent's turn is not the session's; its question is
	}
	switch in.Event {
	case "SessionStart":
		r = agentstate.Report{Event: agentstate.Started, Agent: in.Session}
		if in.Source == "compact" { // in the middle of a turn
			r.Event = agentstate.Renewed
		}
	case "UserPromptSubmit":
		r = agentstate.Report{Event: agentstate.Prompted}
	case "PermissionRequest":
		r = agentstate.Report{Event: agentstate.Asked, Detail: in.Tool}
	case "Elicitation":
		r = agentstate.Report{Event: agentstate.Asked, Detail: "MCP"}
		if in.MCPServer != "" {
			r.Detail = in.MCPServer
		}
	case "ElicitationResult":
		r = agentstate.Report{Event: agentstate.Answered}
	case "Stop", "StopFailure":
		r = agentstate.Report{Event: agentstate.Finished, Background: len(in.Background)}
		for _, task := range in.Background {
			if task.Type == "subagent" {
				r.Subagents = true
			}
		}
	default:
		return r, false
	}
	return r, true
}

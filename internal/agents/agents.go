// Package agents is what booster adds to the agents it starts, so that they
// report their state and their work: hooks and a tap in front of the status
// line for Claude Code, an extension for pi. They are given on the agent's command line, so nothing goes into the Operator's own
// settings, and an agent started elsewhere does not report.
package agents

import (
	_ "embed"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

// The variables that tell a session's program which session it is and where
// the core listens.
const (
	EnvSession = "BOOSTER_SESSION_ID"
	EnvSocket  = "BOOSTER_SOCKET"
)

// The keys that set the unsent text in an agent's input aside. The agent puts
// it back after the next prompt: Claude Code by itself (chat:stash, 2.1.346;
// it keeps one text, with its folded pastes), pi through booster's extension,
// which takes a string that no key sends.
const (
	ClaudeAside = "\x13" // Ctrl+S
	PiAside     = "\x1b_booster:aside\x1b\\"
)

// Files are what the agents load.
type Files struct {
	ClaudeSettings string // claude --settings
	PiExtension    string // pi --extension
}

//go:embed pi.ts
var piExtension []byte

// Write writes the files into dir; the hooks run the program booster, an
// absolute path. environ is the agents' environment: with a status line of the
// Operator's own in Claude Code's user settings, booster's tap goes in front
// of it. Without one there is no tap, since any status line takes a row and
// hides hints of Claude Code's own.
func Write(dir, booster string, environ []string) (Files, error) {
	f := Files{ClaudeSettings: filepath.Join(dir, "claude-settings.json"), PiExtension: filepath.Join(dir, "pi-agent-state.ts")}
	settings, err := json.MarshalIndent(claudeSettings(booster, statusLineIn(claudeUserSettings(environ)) != ""), "", "  ")
	if err != nil {
		return Files{}, err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return Files{}, err
	}
	if err := os.WriteFile(f.ClaudeSettings, append(settings, '\n'), 0o600); err != nil {
		return Files{}, err
	}
	return f, os.WriteFile(f.PiExtension, piExtension, 0o600)
}

// shellQuote makes s one word of a POSIX shell.
func shellQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }

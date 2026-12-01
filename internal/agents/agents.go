// Package agents is what booster adds to the agents it starts, so that they
// report their state: hooks for Claude Code, an extension for pi. Both are
// given on the agent's command line, so nothing goes into the Operator's own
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

// Files are what the agents load.
type Files struct {
	ClaudeSettings string // claude --settings
	PiExtension    string // pi --extension
}

//go:embed pi.ts
var piExtension []byte

// Write writes the files into dir; the hooks run the program booster, an
// absolute path.
func Write(dir, booster string) (Files, error) {
	f := Files{ClaudeSettings: filepath.Join(dir, "claude-settings.json"), PiExtension: filepath.Join(dir, "pi-agent-state.ts")}
	settings, err := json.MarshalIndent(claudeSettings(booster), "", "  ")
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

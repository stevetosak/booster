package agents

import (
	"cmp"
	"encoding/json"
	"os"
	"path/filepath"
	"time"

	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/shellenv"
)

// Claude Code (2.1.346) tells the model, the effort, the context and the
// account's limits only to its status line command. So a session's --settings
// name booster's tap as that command: the tap hands the input to the core and
// then becomes the Operator's own command, which it finds in the settings
// files that its --settings went over.

// ClaudeStatus is what Claude Code gives its status line command on stdin, as
// far as booster reads it.
type ClaudeStatus struct {
	Model struct {
		ID   string `json:"id"`
		Name string `json:"display_name"`
	} `json:"model"`
	Effort struct {
		Level string `json:"level"`
	} `json:"effort"`
	Context struct {
		Tokens  int     `json:"total_input_tokens"`
		Size    int     `json:"context_window_size"`
		Percent float64 `json:"used_percentage"`
	} `json:"context_window"`
	Limits struct {
		FiveHour *claudeWindow `json:"five_hour"`
		SevenDay *claudeWindow `json:"seven_day"`
	} `json:"rate_limits"`
	Workspace struct {
		Project string `json:"project_dir"` // where its project settings are
	} `json:"workspace"`
}

type claudeWindow struct {
	Percent  float64 `json:"used_percentage"`
	ResetsAt int64   `json:"resets_at"` // seconds since 1970
}

func (w *claudeWindow) window() *agentwork.Window {
	if w == nil || w.ResetsAt == 0 {
		return nil
	}
	return &agentwork.Window{Percent: w.Percent, ResetsAt: time.Unix(w.ResetsAt, 0).UTC()}
}

// ReadClaudeStatus reads the input of Claude Code's status line command.
func ReadClaudeStatus(input []byte) (s ClaudeStatus, err error) {
	err = json.Unmarshal(input, &s)
	return s, err
}

// Work is what the status says of the session and the account; ok is false
// when it names no model.
func (s ClaudeStatus) Work() (r agentwork.Report, ok bool) {
	if s.Model.ID == "" && s.Model.Name == "" {
		return r, false
	}
	r.Usage = &agentwork.Usage{
		Model: cmp.Or(s.Model.Name, s.Model.ID), ModelID: s.Model.ID, Effort: s.Effort.Level,
		Context: agentwork.Context{Tokens: s.Context.Tokens, Size: s.Context.Size, Percent: s.Context.Percent},
	}
	if l := (agentwork.Limits{FiveHour: s.Limits.FiveHour.window(), SevenDay: s.Limits.SevenDay.window()}); l != (agentwork.Limits{}) {
		r.Limits = &l
	}
	return r, true
}

// ClaudeStatusLine is the Operator's own status line command for a session
// that started in dir, from Claude Code's settings files, the strongest
// first; "" when they have none. environ is the session's environment.
func ClaudeStatusLine(dir string, environ []string) string {
	var files []string
	if dir != "" {
		// Claude Code keeps the local file in the main checkout, and still
		// reads one in the folder itself.
		if main, err := project.MainCheckout(dir); err == nil && main != dir {
			files = append(files, filepath.Join(main, ".claude", "settings.local.json"))
		}
		files = append(files, filepath.Join(dir, ".claude", "settings.local.json"), filepath.Join(dir, ".claude", "settings.json"))
	}
	for _, path := range append(files, claudeUserSettings(environ)) {
		if command := statusLineIn(path); command != "" {
			return command
		}
	}
	return ""
}

// claudeUserSettings is the user's settings file of Claude Code.
func claudeUserSettings(environ []string) string {
	dir := cmp.Or(shellenv.Get(environ, "CLAUDE_CONFIG_DIR"), filepath.Join(shellenv.Get(environ, "HOME"), ".claude"))
	return filepath.Join(dir, "settings.json")
}

// statusLineIn is the status line command a settings file sets; a file that
// cannot be read sets none, as for Claude Code.
func statusLineIn(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	var s struct {
		StatusLine *statusLine `json:"statusLine"`
	}
	if json.Unmarshal(b, &s) != nil || s.StatusLine == nil || s.StatusLine.Type != "command" {
		return ""
	}
	return s.StatusLine.Command
}

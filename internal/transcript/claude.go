package transcript

import (
	"bytes"
	"encoding/json"
	"path/filepath"
	"regexp"
	"strings"
)

// claude reads the transcripts of Claude Code (seen with 2.1.346), whose form
// is not documented: projects/<the folder it started in>/<session id>.jsonl in
// its config folder, one JSON entry a line.
type claude struct{ projects string }

func (f claude) files(id string) []string {
	var out []string
	for _, dir := range folders(f.projects) {
		out = append(out, filepath.Join(dir, id+".jsonl"))
	}
	return out
}

var (
	anyType       = []byte(`"type":"`)
	userType      = []byte(`"type":"user"`)
	assistantType = []byte(`"type":"assistant"`)
	toolResult    = []byte(`"type":"tool_result"`)
	recapType     = []byte(`"subtype":"` + recapSubtype + `"`)
)

// recapSubtype marks the entry in which Claude Code sums the conversation up. It
// writes one some minutes after a turn, when the Operator is not there, unless
// they turned that off.
const recapSubtype = "away_summary"

// recapNote is what Claude Code says of the recap itself at its end.
var recapNote = regexp.MustCompile(`\s*\([^()]*/config\)\s*$`)

// mayTell looks for the keys as Claude Code writes them, with no space; inside
// a text they would have their quotes escaped.
func (claude) mayTell(line []byte) bool {
	if !bytes.Contains(line, anyType) {
		return true
	}
	return (bytes.Contains(line, userType) || bytes.Contains(line, assistantType) || bytes.Contains(line, recapType)) && !bytes.Contains(line, toolResult)
}

func (claude) take(c *conversation, line []byte) {
	var e struct {
		Type    string `json:"type"`
		Subtype string `json:"subtype"`
		Time    string `json:"timestamp"`
		Dir     string `json:"cwd"`
		Meta    bool   `json:"isMeta"`           // Claude Code's own words to the model
		Summary bool   `json:"isCompactSummary"` // of what the transcript already has
		Side    bool   `json:"isSidechain"`      // a subagent's
		Message struct {
			Content json.RawMessage `json:"content"`
		} `json:"message"`
		Content json.RawMessage `json:"content"` // of an entry that is no message
	}
	if json.Unmarshal(line, &e) != nil || e.Meta || e.Summary || e.Side {
		return
	}
	if e.Dir != "" && c.dir == "" {
		c.dir = e.Dir
	}
	at := moment(e.Time)
	switch e.Type {
	case "user":
		for _, b := range blocks(e.Message.Content) {
			if b.Type == "text" {
				c.say(You, told(b.Text), at)
			}
		}
	case "assistant":
		c.answered(e.Message.Content, at)
	case "system":
		var recap string
		if e.Subtype == recapSubtype && json.Unmarshal(e.Content, &recap) == nil {
			c.recap, c.summed = recapNote.ReplaceAllString(recap, ""), len(c.turns)
		}
	}
}

var (
	firstTag    = regexp.MustCompile(`^\s*<([a-z-]+)>`)
	commandName = regexp.MustCompile(`(?s)<command-name>(.*?)</command-name>`)
	commandArgs = regexp.MustCompile(`(?s)<command-args>(.*?)</command-args>`)
	bashInput   = regexp.MustCompile(`(?s)<bash-input>(.*?)</bash-input>`)
)

// told is what the Operator told Claude Code in the text of a user entry: a
// command as it was typed, and "" for what Claude Code itself puts there.
func told(text string) string {
	tag := firstTag.FindStringSubmatch(text)
	if tag == nil {
		return text
	}
	inner := func(re *regexp.Regexp) string {
		if m := re.FindStringSubmatch(text); m != nil {
			return strings.TrimSpace(m[1])
		}
		return ""
	}
	switch tag[1] {
	case "command-name", "command-message":
		return strings.TrimSpace(inner(commandName) + " " + inner(commandArgs))
	case "bash-input":
		return "! " + inner(bashInput)
	case "local-command-stdout", "local-command-stderr", "local-command-caveat", "bash-stdout", "bash-stderr", "task-notification", "system-reminder":
		return ""
	}
	return text
}

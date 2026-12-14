package cardwork

import (
	"regexp"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// Question is what an agent asks the Operator, as the Agents tree and the
// activity say it (questionOf in frontend/src/activity.ts).
type Question struct {
	Words string `json:"words"` // "asks:", "asks to run"
	// What is the question itself, or what it wants a yes for.
	What string `json:"what,omitempty"`
	// Code says that What is a command, a path or another thing to show as it
	// is, and no sentence.
	Code  bool      `json:"code,omitempty"`
	Since time.Time `json:"since"`
}

// Text is the question in one line.
func (q Question) Text() string { return strings.TrimSpace(q.Words + " " + q.What) }

const (
	askTool  = "AskUserQuestion" // Claude Code's tool for a question
	taskTool = "Agent"           // the one that starts a subagent
	bashTool = "Bash"
)

var mcpTool = regexp.MustCompile(`^mcp__(.+?)__(.+)$`)

// questionOf gives the question of a session that waits; its checkout is dir.
func questionOf(s session.Info, dir string) *Question {
	q := &Question{Since: s.Shown.Since}
	if s.Status.State != agentstate.Waiting { // its program asks nothing, its last text does
		q.Words, q.What = "asks:", s.Shown.Question
		return q
	}
	detail := s.Status.Detail
	// The tool that it asks about is the one that the state names. Its report
	// runs in the background, so the question can be here before it.
	about := ""
	if s.Tool != nil && s.Tool.Name == detail {
		about = s.Tool.Detail
	}
	mcp := mcpTool.FindStringSubmatch(detail)
	switch {
	case detail == askTool && about == "":
		q.Words = "asks you a question"
	case detail == askTool:
		q.Words, q.What = "asks:", about
	case detail == agentstate.AtStart:
		q.Words = "waits for you at its start"
	case detail == "":
		q.Words = "waits for you"
	case s.Tool == nil || s.Tool.Name != detail:
		q.Words, q.What = "waits for you:", detail
	case mcp != nil:
		q.Words, q.What, q.Code = "asks to use "+mcp[1], mcp[2], true
	case detail == bashTool:
		q.Words, q.What, q.Code = "asks to run", about, about != ""
	case detail == taskTool:
		q.Words, q.What = "asks to use a subagent", about
	default:
		q.Words, q.What, q.Code = "asks to use "+detail, inCheckout(about, dir), about != ""
	}
	return q
}

// inCheckout is a path as it is in the checkout dir, and anything else as it is.
func inCheckout(path, dir string) string {
	if dir == "" {
		return path
	}
	return strings.TrimPrefix(path, strings.TrimSuffix(dir, "/")+"/")
}

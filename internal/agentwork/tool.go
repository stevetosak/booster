package agentwork

import (
	"slices"
	"time"
)

// Tool is a tool that the session's own agent runs.
type Tool struct {
	Name string `json:"name"` // as the agent names it: Bash, mcp__drive__search
	// Detail says what the tool works on: a command, a file, a question.
	Detail string    `json:"detail,omitempty"`
	Since  time.Time `json:"since"`
}

// ToolReport is the start or the end of a tool. An end with no id ends every
// tool, as the end of the agent's turn does.
type ToolReport struct {
	Event  Event  `json:"event"` // Started or Ended
	ID     string `json:"id,omitempty"`
	Name   string `json:"name,omitempty"`
	Detail string `json:"detail,omitempty"`
}

// tools are the tools that run now. Each report comes from a process of its
// own, so the end of a short tool can arrive before its start.
type tools struct {
	running []runningTool // the first started first
	ended   []string      // the ids whose end came and whose start did not
}

type runningTool struct {
	id string
	Tool
}

// take takes one report, and says whether the running tools changed.
func (t *tools) take(r ToolReport, now time.Time) bool {
	at := slices.IndexFunc(t.running, func(x runningTool) bool { return x.id == r.ID })
	switch {
	case r.ID == "":
		changed := len(t.running) > 0
		*t = tools{}
		return changed
	case r.Event == Ended && at < 0:
		t.ended = append(t.ended, r.ID)
		return false
	case r.Event == Ended:
		t.running = slices.Delete(t.running, at, at+1)
		return true
	case at >= 0:
		return false
	}
	if i := slices.Index(t.ended, r.ID); i >= 0 {
		t.ended = slices.Delete(t.ended, i, i+1)
		return false
	}
	t.running = append(t.running, runningTool{r.ID, Tool{Name: oneLine(r.Name), Detail: oneLine(r.Detail), Since: now}})
	return true
}

// last is the running tool that started last; nil when none runs.
func (t *tools) last() *Tool {
	if len(t.running) == 0 {
		return nil
	}
	tool := t.running[len(t.running)-1].Tool
	return &tool
}

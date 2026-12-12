// Package agentwork keeps what an agent's work shows beside its state (see
// agentstate): the model, effort and context of its conversation, the tool it
// runs now, the subagents it started and the files it wrote; and the account's
// usage limits, which each agent of the account reports.
package agentwork

import (
	"cmp"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
)

const (
	// maxEnded is how many ended subagents a session keeps, the last ones.
	maxEnded = 20
	// maxFiles is how many written files a session keeps, the last ones.
	maxFiles = 500
	// maxText is how many characters of a subagent's type and task are kept;
	// each is shown on one line.
	maxText = 200
)

// Usage is what an agent runs on and how much of it is used.
type Usage struct {
	Model   string  `json:"model"` // as the agent shows it: Opus 5.5
	ModelID string  `json:"modelId,omitempty"`
	Effort  string  `json:"effort,omitempty"` // none for a model that has no effort
	Context Context `json:"context"`
}

// Context is the conversation's context window.
type Context struct {
	Tokens int `json:"tokens"` // in it at the last answer; 0 before the first
	Size   int `json:"size,omitempty"`
	// Percent is the used part as the agent shows it, of the size at which it
	// compacts; so it is not Tokens of Size.
	Percent float64 `json:"percent,omitempty"`
}

// Subagent is one agent that the session's agent started.
type Subagent struct {
	ID      string    `json:"id"`
	Type    string    `json:"type,omitempty"`   // Explore, general-purpose, …
	Task    string    `json:"task,omitempty"`   // what it was asked, in a few words
	Started time.Time `json:"started,omitzero"` // none when only its end was seen
	Ended   time.Time `json:"ended,omitzero"`   // none while it runs
}

func (s Subagent) running() bool { return s.Ended.IsZero() }

// File is one file the agent wrote, or one of its subagents.
type File struct {
	Path  string    `json:"path"`
	First time.Time `json:"first"` // the first write, which orders the files
	Last  time.Time `json:"last"`
	// Subagent is the id of the subagent that wrote it last; none for the
	// session's own agent.
	Subagent string `json:"subagent,omitempty"`
}

// Event is what a report says of a subagent.
type Event string

const (
	// Started: it runs, for the first time or again.
	Started Event = "started"
	// Named gives its task; one not heard of runs.
	Named Event = "named"
	Ended Event = "ended"
)

// SubagentReport is one event of a subagent.
type SubagentReport struct {
	Event Event  `json:"event"`
	ID    string `json:"id"`
	Type  string `json:"type,omitempty"`
	Task  string `json:"task,omitempty"`
}

// Report is what an agent says of its work, as it reaches the core. Each part
// is optional.
type Report struct {
	Usage    *Usage          `json:"usage,omitempty"`
	Limits   *Limits         `json:"limits,omitempty"`
	Tool     *ToolReport     `json:"tool,omitempty"`
	Subagent *SubagentReport `json:"subagent,omitempty"`
	// Running is every subagent that runs when the agent's turn ends, with no
	// times; an empty list says that none does, and nil says nothing.
	Running []Subagent `json:"running,omitzero"`
	// Files are the absolute paths of files just written, by the subagent By
	// when it is set.
	Files []string `json:"files,omitempty"`
	By    string   `json:"by,omitempty"`
}

// Empty says that the report says nothing.
func (r Report) Empty() bool {
	return r.Usage == nil && r.Limits == nil && r.Tool == nil && r.Subagent == nil && r.Running == nil && len(r.Files) == 0
}

// Check refuses a report that a Log cannot take.
func (r Report) Check() error {
	if t := r.Tool; t != nil {
		switch {
		case t.Event != Started && t.Event != Ended:
			return fmt.Errorf("unknown tool event %q", t.Event)
		case t.Event == Started && (t.ID == "" || t.Name == ""):
			return errors.New("a started tool with no id or no name")
		}
	}
	if s := r.Subagent; s != nil {
		switch s.Event {
		case Started, Named, Ended:
		default:
			return fmt.Errorf("unknown subagent event %q", s.Event)
		}
		if s.ID == "" {
			return errors.New("a subagent with no id")
		}
	}
	if slices.ContainsFunc(r.Running, func(s Subagent) bool { return s.ID == "" }) {
		return errors.New("a running subagent with no id")
	}
	for _, path := range r.Files {
		if !filepath.IsAbs(path) {
			return fmt.Errorf("%q is no absolute path", path)
		}
	}
	return nil
}

// Saved is a Log as the session host keeps it for the next core.
type Saved struct {
	Usage     *Usage     `json:"usage,omitempty"`
	Subagents []Subagent `json:"subagents,omitempty"`
	Files     []File     `json:"files,omitempty"`
}

// Log is the work of one session's agent. Its methods may run side by side.
type Log struct {
	now func() time.Time

	mu        sync.Mutex
	usage     *Usage
	tools     tools      // not saved: the program that ran them ends with the core
	subagents []Subagent // the first started first
	files     []File     // the first written first
}

// NewLog goes on from what a Log of the same session saved; nil for a new
// session. The program that ran the saved subagents is gone, so they ended.
func NewLog(saved *Saved) *Log { return newLog(saved, time.Now) }

func newLog(saved *Saved, now func() time.Time) *Log {
	l := &Log{now: now}
	if saved == nil {
		return l
	}
	l.usage, l.subagents, l.files = saved.Usage, slices.Clone(saved.Subagents), slices.Clone(saved.Files)
	l.endExcept(nil)
	return l
}

// Report takes what the agent says; the caller has checked it. It reports
// whether the log changed.
func (l *Log) Report(r Report) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	changed := false
	if r.Usage != nil && (l.usage == nil || *l.usage != *r.Usage) {
		u := *r.Usage
		l.usage, changed = &u, true
	}
	if r.Tool != nil {
		changed = l.tools.take(*r.Tool, l.now()) || changed
	}
	if r.Subagent != nil {
		changed = l.subagent(*r.Subagent) || changed
	}
	if r.Running != nil {
		for _, s := range r.Running {
			changed = l.subagent(SubagentReport{Event: Named, ID: s.ID, Type: s.Type, Task: s.Task}) || changed
		}
		changed = l.endExcept(r.Running) || changed
	}
	for _, path := range r.Files {
		l.wrote(path, r.By)
		changed = true
	}
	return changed
}

// subagent takes one event of a subagent, and reports whether it changed the
// list. One not heard of joins it, except at an end that names no task: Claude
// Code's own helpers (prompt suggestions) report only such an end.
func (l *Log) subagent(r SubagentReport) bool {
	i := slices.IndexFunc(l.subagents, func(s Subagent) bool { return s.ID == r.ID })
	known := i >= 0
	if !known {
		if r.Event == Ended && r.Task == "" {
			return false
		}
		l.subagents = append(l.subagents, Subagent{ID: r.ID})
		i = len(l.subagents) - 1
	}
	s := &l.subagents[i]
	before := *s
	s.Type, s.Task = cmp.Or(oneLine(r.Type), s.Type), cmp.Or(oneLine(r.Task), s.Task)
	switch {
	case r.Event == Ended && s.running():
		s.Ended = l.now()
	case r.Event == Started && !s.running(), r.Event != Ended && !known:
		s.Started, s.Ended = l.now(), time.Time{}
	}
	changed := !known || *s != before
	l.dropEnded()
	return changed
}

// endExcept ends each running subagent that is not in running: an interrupted
// one reports no end.
func (l *Log) endExcept(running []Subagent) bool {
	changed := false
	for i := range l.subagents {
		s := &l.subagents[i]
		if s.running() && !slices.ContainsFunc(running, func(r Subagent) bool { return r.ID == s.ID }) {
			s.Ended, changed = l.now(), true
		}
	}
	l.dropEnded()
	return changed
}

// dropEnded forgets the subagents that ended first, past maxEnded.
func (l *Log) dropEnded() {
	for {
		ended, first := 0, -1
		for i, s := range l.subagents {
			if s.running() {
				continue
			}
			ended++
			if first < 0 || s.Ended.Before(l.subagents[first].Ended) {
				first = i
			}
		}
		if ended <= maxEnded {
			return
		}
		l.subagents = slices.Delete(l.subagents, first, first+1)
	}
}

// wrote takes one write of a file.
func (l *Log) wrote(path, by string) {
	now := l.now()
	path = filepath.Clean(path)
	if i := slices.IndexFunc(l.files, func(f File) bool { return f.Path == path }); i >= 0 {
		l.files[i].Last, l.files[i].Subagent = now, by
		return
	}
	l.files = append(l.files, File{Path: path, First: now, Last: now, Subagent: by})
	if len(l.files) > maxFiles {
		oldest := 0
		for i, f := range l.files {
			if f.Last.Before(l.files[oldest].Last) {
				oldest = i
			}
		}
		l.files = slices.Delete(l.files, oldest, oldest+1)
	}
}

// Usage is the last usage reported; nil before the first.
func (l *Log) Usage() *Usage {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.usage == nil {
		return nil
	}
	u := *l.usage
	return &u
}

// Tool is the tool that runs now, the last started of several; nil when none
// does.
func (l *Log) Tool() *Tool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.tools.last()
}

// Subagents are the running subagents and the last ones that ended, the first
// started first.
func (l *Log) Subagents() []Subagent {
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Clone(l.subagents)
}

// Files are the files written, the first written first.
func (l *Log) Files() []File {
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Clone(l.files)
}

// FileCount is how many files Files gives.
func (l *Log) FileCount() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.files)
}

// LastWrite is when a file was written last; none before the first write.
func (l *Log) LastWrite() time.Time {
	l.mu.Lock()
	defer l.mu.Unlock()
	var last time.Time
	for _, f := range l.files {
		if f.Last.After(last) {
			last = f.Last
		}
	}
	return last
}

// Save is the log for the next core; nil when it holds nothing.
func (l *Log) Save() *Saved {
	s := Saved{Usage: l.Usage(), Subagents: l.Subagents(), Files: l.Files()}
	if s.Usage == nil && len(s.Subagents) == 0 && len(s.Files) == 0 {
		return nil
	}
	return &s
}

// oneLine makes s one printable line of at most maxText characters.
func oneLine(s string) string {
	s = strings.Join(strings.FieldsFunc(s, func(r rune) bool { return unicode.IsSpace(r) || !unicode.IsPrint(r) }), " ")
	if r := []rune(s); len(r) > maxText {
		s = string(r[:maxText-1]) + "…"
	}
	return s
}

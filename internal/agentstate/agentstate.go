// Package agentstate tells what an agent does: working, waiting for the
// Operator, or idle. An agent reports its events to the core; Claude Code's
// terminal title and the Operator's Esc fill the gaps its hooks leave.
//
// Claude Code (2.1.333) fires no hook when the Operator presses Esc, and none
// when they answer a permission with No. Its title starts with a spinner glyph
// while it works and with ✳ otherwise, also after Esc, so the title says
// working or not, and the hooks say why it stopped. While no title came (the
// glyphs are not documented) the hooks alone decide.
package agentstate

import (
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

// State is what an agent does.
type State string

const (
	Starting State = "starting" // it has reported nothing yet
	Working  State = "working"
	Waiting  State = "waiting" // it asks the Operator: a permission, a question, or a question at its start
	Idle     State = "idle"    // its turn ended; it waits for a prompt
)

// Status is an agent's state at one moment.
type Status struct {
	State State     `json:"state"`
	Since time.Time `json:"since"`
	// Detail is what a waiting agent asks about (a tool, a prompt's title).
	Detail string `json:"detail,omitempty"`
	// Background counts the background tasks an idle agent left running; it
	// wakes by itself when they end.
	Background int `json:"background,omitempty"`
}

// Event is what an agent reports.
type Event string

const (
	Started  Event = "started"  // a conversation began: the agent started, or it was cleared
	Renewed  Event = "renewed"  // the same work goes on, perhaps under another session id (a compaction)
	Prompted Event = "prompted" // a turn began
	Asked    Event = "asked"    // it asks the Operator
	Answered Event = "answered" // the Operator answered
	Finished Event = "finished" // its turn ended
)

// Report is one event of an agent, as it reaches the core.
type Report struct {
	Event Event `json:"event"`
	// Agent is the agent's own session id; /clear and /new give a new one.
	Agent  string `json:"agent,omitempty"`
	Detail string `json:"detail,omitempty"`
	// Background counts the background tasks that run on after Finished.
	Background int `json:"background,omitempty"`
	// Subagents says that a subagent runs on, whose question may be open.
	Subagents bool `json:"subagents,omitempty"`
}

// agentID is what an agent's session id may look like; the core puts it on a
// command line when it resumes the agent.
var agentID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`)

// Check refuses a report that names an unknown event or an unsafe id.
func (r Report) Check() error {
	switch r.Event {
	case Started, Renewed, Prompted, Asked, Answered, Finished:
	default:
		return fmt.Errorf("unknown agent event %q", r.Event)
	}
	if r.Agent != "" && !agentID.MatchString(r.Agent) {
		return fmt.Errorf("%q is not an agent session id", r.Agent)
	}
	return nil
}

// startGrace is how long an agent may report nothing. After it the agent most
// likely asks a question before it starts, as Claude Code does in a folder it
// does not trust yet.
const startGrace = 10 * time.Second

// Tracker follows one agent. Its methods may run side by side.
type Tracker struct {
	titles bool // the program's title says whether it works, and Esc dismisses its questions
	now    func() time.Time

	mu         sync.Mutex
	launched   time.Time
	heard      bool // a report or a glyph came
	glyph      glyph
	turn       bool // the reports say a turn runs
	asks       int  // open questions
	detail     string
	background int
	status     Status
}

type glyph int

const (
	noGlyph glyph = iota
	spinner
	still
)

// NewTracker follows an agent that just started; titles says it is Claude
// Code, whose title and Esc count.
func NewTracker(titles bool) *Tracker { return newTracker(titles, time.Now) }

func newTracker(titles bool, now func() time.Time) *Tracker {
	t := &Tracker{titles: titles, now: now, launched: now()}
	t.status = Status{State: Starting, Since: t.launched}
	return t
}

// Status is the agent's state now.
func (t *Tracker) Status() Status {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.update()
	return t.status
}

// Report takes an event of the agent; the caller has checked it.
func (t *Tracker) Report(r Report) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.heard = true
	switch r.Event {
	case Started:
		t.turn, t.asks, t.background = false, 0, 0
	case Renewed:
		// The session id may be new; the state goes on.
	case Prompted:
		t.turn, t.background = true, 0
		// A wake also reports a prompt, while a subagent's question is open;
		// with a title, its spinner ends the question (see Title).
		if t.glyph == noGlyph {
			t.asks = 0
		}
	case Asked:
		t.asks++
		t.detail = r.Detail
	case Answered:
		t.asks = max(0, t.asks-1)
	case Finished:
		t.turn, t.background = false, r.Background
		if !r.Subagents {
			t.asks = 0
		}
	}
	t.update()
}

// Title takes a new terminal title of the program.
func (t *Tracker) Title(title string) {
	if !t.titles {
		return
	}
	g := glyphOf(title)
	if g == noGlyph {
		return // a title with no glyph says nothing
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.heard = true
	if t.glyph == still && g == spinner {
		t.asks = max(0, t.asks-1) // it goes on: the open question was answered
	}
	t.glyph = g
	t.update()
}

// Input takes what the Operator typed. A single Esc dismisses a question, and
// Claude Code reports nothing then; Ctrl+C leaves a question open. Both
// interrupt a turn, which no hook says either.
func (t *Tracker) Input(input []byte) {
	if !t.titles {
		return
	}
	esc := escKey.Match(input)
	if !esc && !ctrlCKey.Match(input) {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if esc {
		t.asks = 0
	}
	if t.asks == 0 {
		t.turn = false
	}
	t.update()
}

// update sets status to the state the fields say, and Since when it changed.
func (t *Tracker) update() {
	now := t.now()
	next := Status{State: t.state(now)}
	switch next.State {
	case Waiting:
		next.Detail = t.detail
		if !t.heard {
			next.Detail = "start"
		}
	case Idle:
		next.Background = t.background
	}
	next.Since = t.status.Since
	if next.State != t.status.State {
		next.Since = now
	}
	t.status = next
}

func (t *Tracker) state(now time.Time) State {
	switch {
	case !t.heard:
		if t.titles && now.Sub(t.launched) > startGrace {
			return Waiting
		}
		return Starting
	case t.glyph == spinner:
		return Working
	case t.asks > 0:
		return Waiting
	case t.glyph == noGlyph && t.turn:
		return Working
	}
	return Idle
}

// glyphOf reads the glyph a title opens with: ✳ for an agent that stopped,
// another symbol (◐, ◑, a braille pattern) for a spinner.
func glyphOf(title string) glyph {
	r, size := utf8.DecodeRuneInString(title)
	rest := strings.TrimPrefix(title[size:], "\uFE0F") // a variation selector
	if r == utf8.RuneError || (rest != "" && rest[0] != ' ') {
		return noGlyph
	}
	switch {
	case r == '✳':
		return still
	case r > unicode.MaxASCII && unicode.IsSymbol(r):
		return spinner
	}
	return noGlyph
}

// The keys as a terminal sends them and as it does with the kitty keyboard
// protocol on.
var (
	escKey   = regexp.MustCompile(`^(\x1b|\x1b\[27(;1(:1)?)?u)$`)
	ctrlCKey = regexp.MustCompile(`^(\x03|\x1b\[99;5(:1)?u)$`)
)

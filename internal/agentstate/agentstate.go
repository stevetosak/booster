// Package agentstate tells what an agent does: working, waiting for the
// Operator, or idle. An agent reports its events to the core, and what it
// writes to its terminal fills the gaps the reports leave (see Source).
//
// Claude Code (2.1.333) fires no hook when the Operator presses Esc, and none
// when they answer a permission with No. Its title starts with a spinner glyph
// while it works and with ✳ otherwise, also after Esc, so the title says
// working or not, and the hooks say why it stopped. While no title came (the
// glyphs are not documented) the hooks alone decide.
//
// pi (1.5.2) tells its extensions about prompts, but a panel that stays open
// counts as a prompt and hides every other one. Its program status (OSC 7501)
// has only the real ones, except the question of an extension that does not
// mark it; the reports say that one.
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

// Status is what an agent's program does at one moment (see Shown).
type Status struct {
	State State     `json:"state"`
	Since time.Time `json:"since"`
	// Detail is what a waiting agent asks about (a tool, a prompt's title).
	Detail string `json:"detail,omitempty"`
	// Background counts the background tasks an idle agent left running; it
	// wakes by itself when they end.
	Background int `json:"background,omitempty"`
}

// AtStart is the Detail of an agent that waits before it reported once: for a
// folder to trust, or a sign-in.
const AtStart = "start"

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
	// Prompt is the text of the prompt at Prompted, perhaps cut, as far as the
	// agent says it.
	Prompt string `json:"prompt,omitempty"`
	// Text is the agent's last text at Finished, as far as it says it.
	Text string `json:"text,omitempty"`
	// Background counts the background tasks that run on after Finished, and
	// Programs those of them that are programs, which the system shows.
	Background int `json:"background,omitempty"`
	Programs   int `json:"programs,omitempty"`
	// Wakeups counts the wakeups that the agent planned for itself and that a
	// resume does not bring back.
	Wakeups int `json:"wakeups,omitempty"`
	// Subagents says that a subagent runs on, whose question may be open.
	Subagents bool `json:"subagents,omitempty"`
	// Woken says that the end of a background task began the turn, and no
	// prompt.
	Woken bool `json:"woken,omitempty"`
	// Untyped says that the agent's program gave the prompt by itself: what a
	// background task or another session says.
	Untyped bool `json:"untyped,omitempty"`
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

// Source is what tells an agent's state beside its reports.
type Source int

const (
	Reports  Source = iota // nothing else
	Titles                 // the program's title says whether it works, and Esc dismisses its questions: Claude Code
	Programs               // the program's status (OSC 7501): pi
)

// startGrace is how long an agent may report nothing. After it the agent most
// likely asks a question before it starts, as Claude Code does in a folder it
// does not trust yet.
const startGrace = 10 * time.Second

// Tracker follows one agent. Its methods may run side by side.
type Tracker struct {
	source   Source
	onChange func() // may be nil; runs under mu, so it must not block
	now      func() time.Time

	mu         sync.Mutex
	launched   time.Time
	heard      bool // a report, a glyph or a program status came
	glyph      glyph
	program    programStatus
	turn       bool // the reports say a turn runs
	asks       int  // open questions
	detail     string
	background int
	wakeups    int
	down       string // see Down
	status     Status
	begun      uint64    // turns and conversations begun (Prompted, Started)
	last       time.Time // the last report, change of status or input

	// What only the Operator is shown (see Shown); no prompt waits for it.
	shown    Shown
	question Question
	programs int // of background
	ended    int // of programs: those that the system shows no more
	typed    int // prompts of the core's that began no turn yet
	typedAt  time.Time
}

type glyph int

const (
	noGlyph glyph = iota
	spinner
	still
)

// NewTracker follows an agent that just started. onChange, when not nil, runs
// after each change of the status that something the agent did makes; it must
// not block or call the Tracker. What only the time changes (an agent that
// reports nothing) shows in the next Status.
func NewTracker(source Source, onChange func()) *Tracker {
	return newTracker(source, onChange, time.Now)
}

func newTracker(source Source, onChange func(), now func() time.Time) *Tracker {
	t := &Tracker{source: source, onChange: onChange, now: now, launched: now()}
	t.status = Status{State: Starting, Since: t.launched}
	t.shown = ShownOf(t.status, t.question, 0)
	return t
}

// Status is the agent's state now.
func (t *Tracker) Status() Status {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.update()
	return t.status
}

// Activity is what a prompt that waits for the agent's next turn must know
// beside the state: whether the agent took the last prompt typed, and whether
// it is quiet.
type Activity struct {
	Status Status
	// Begun counts the turns and conversations the agent began. A typed prompt
	// shows in it also where the state stays idle, as after /clear.
	Begun uint64
	// Last is when the agent last reported, its status changed, or the
	// Operator typed into it.
	Last time.Time
	// Wakeups is that of the agent's last Report.
	Wakeups int
	// Heard says that the program showed a sign of its own since it started.
	Heard bool
}

// Activity is the agent's activity now.
func (t *Tracker) Activity() Activity {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.update()
	return Activity{Status: t.status, Begun: t.begun, Last: t.last, Wakeups: t.wakeups, Heard: t.heard}
}

// Down says that the program ended and did not come back, and why; the agent
// waits for the Operator from then on.
func (t *Tracker) Down(why string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.down = why
	t.changed()
}

// Report takes an event of the agent; the caller has checked it. own says that a
// prompt which the Operator typed began a turn.
func (t *Tracker) Report(r Report) (own bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.heard = true
	t.last = t.now()
	switch r.Event {
	case Started:
		t.turn, t.asks = false, 0
		t.leaves(0, 0)
		t.began(t.begun == 0) // the first is the start of the program
		t.begun++
	case Renewed:
		// The session id may be new; the state goes on.
	case Prompted:
		t.turn = true
		t.leaves(0, 0)
		own = t.began(r.Woken || r.Untyped)
		t.begun++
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
		t.turn = false
		t.leaves(r.Background, r.Programs)
		t.wakeups = r.Wakeups
		if !r.Subagents {
			t.asks = 0
		}
		if asks := asksIn(r.Text, t.last); asks != (Question{}) {
			t.question = asks // else one that stands stays: this text does not answer it
		}
	}
	t.changed()
	return own
}

// leaves takes the background tasks that run on.
func (t *Tracker) leaves(background, programs int) {
	t.background, t.programs, t.ended, t.wakeups = background, min(programs, background), 0, 0
}

// Title takes a new terminal title of the program.
func (t *Tracker) Title(title string) {
	if t.source != Titles {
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
	t.changed()
}

// Program takes a new program status, the text of an OSC 7501.
func (t *Tracker) Program(text string) {
	if t.source != Programs {
		return
	}
	s, ok := parseProgram(text)
	if !ok {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.heard = t.heard || s.state != noProgram
	t.program = s
	t.changed()
}

// Input takes what the Operator typed; any of it ends the agent's quiet (see
// Activity). A single Esc dismisses a question, and Claude Code reports nothing
// then; Ctrl+C leaves a question open. Both interrupt a turn, which no hook
// says either.
func (t *Tracker) Input(input []byte) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.last = t.now()
	if enterKey.Match(input) {
		t.submits()
	}
	if t.source != Titles {
		return
	}
	esc := escKey.Match(input)
	if !esc && !ctrlCKey.Match(input) {
		return
	}
	if esc {
		t.asks = 0
	}
	if t.asks == 0 {
		t.turn = false
	}
	t.changed()
}

// changed brings the status and what is shown of it up to date after something
// the agent did, and tells when that changed one of them.
func (t *Tracker) changed() {
	status, shown := t.status, t.shown
	t.update()
	if t.status != status {
		t.last = t.now()
	}
	if (t.status != status || t.shown != shown) && t.onChange != nil {
		t.onChange()
	}
}

// update sets status to the state the fields say, and Since when it changed,
// and shown to what follows from it.
func (t *Tracker) update() {
	now := t.now()
	next := Status{State: t.state(now)}
	switch next.State {
	case Waiting:
		switch {
		case t.down != "":
			next.Detail = t.down
		case !t.heard:
			next.Detail = AtStart
		case t.program.state == programBlocked:
			next.Detail = t.program.detail
		default:
			next.Detail = t.detail
		}
	case Idle:
		next.Background = t.background
	}
	next.Since = t.status.Since
	if next.State != t.status.State {
		next.Since = now
	}
	t.status = next
	t.shown = ShownOf(next, t.question, t.running())
}

func (t *Tracker) state(now time.Time) State {
	switch {
	case t.down != "":
		return Waiting
	case !t.heard:
		if t.source == Titles && now.Sub(t.launched) > startGrace {
			return Waiting
		}
		return Starting
	case t.glyph == spinner:
		return Working
	case t.asks > 0 || t.program.state == programBlocked:
		return Waiting
	case t.program.state != noProgram:
		return workingIf(t.program.state == programWorking)
	}
	return workingIf(t.glyph == noGlyph && t.turn)
}

func workingIf(works bool) State {
	if works {
		return Working
	}
	return Idle
}

// Label is an agent's title without the glyph that says whether it works,
// which the status says already.
func Label(title string) string {
	if glyphOf(title) == noGlyph {
		return title
	}
	_, size := utf8.DecodeRuneInString(title)
	return strings.TrimSpace(strings.TrimPrefix(title[size:], "\uFE0F"))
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

package agentstate

import (
	"regexp"
	"time"

	"github.com/stevetosak/booster/internal/oneline"
)

// Shown is what the Operator is shown of an agent. Its Status is what the
// program does, and everything that types prompts or ends sessions goes by that
// one. The two differ where an idle agent is not at rest for the Operator: its
// last text asks them something, so it waits for them, or the background tasks
// of its last turn still run, so the session works.
type Shown struct {
	State State     `json:"state"`
	Since time.Time `json:"since"`
	// Detail is that of a waiting Status; none where only the text asks.
	Detail string `json:"detail,omitempty"`
	// Question is what the agent's last text asks, until the Operator answers.
	Question string `json:"question,omitempty"`
	// Background counts the background tasks of an idle agent that still run.
	Background int `json:"background,omitempty"`
}

// Question is what the text of an agent asks the Operator, and since when.
type Question struct {
	Text  string    `json:"text"`
	Asked time.Time `json:"asked"`
}

// maxQuestion is how many characters of a question are kept; it is shown on one
// line.
const maxQuestion = 300

// asksIn is the question in an agent's last text; the zero Question for none.
func asksIn(text string, now time.Time) Question {
	asks := oneline.Of(QuestionIn(text), maxQuestion)
	if asks == "" {
		return Question{}
	}
	return Question{Text: asks, Asked: now}
}

// ShownOf gives what is shown of an agent with that status. An open question
// wins: only the Operator can go on from there, also while the agent works on a
// prompt that a program typed.
func ShownOf(s Status, asks Question, running int) Shown {
	shown := Shown{State: s.State, Since: s.Since, Detail: s.Detail, Question: asks.Text}
	if s.State == Idle {
		shown.Background = running
	}
	switch {
	case s.State == Waiting:
	case asks.Text != "":
		shown.State, shown.Since = Waiting, asks.Asked
	case shown.Background > 0:
		shown.State = Working
	}
	return shown
}

// Shown is what the Operator is shown of the agent now. ends says that the
// session ends by itself with this turn: no answer can reach the agent then, so
// its question does not count.
func (t *Tracker) Shown(ends bool) Shown {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.update()
	if ends {
		return ShownOf(t.status, Question{}, t.running())
	}
	return t.shown
}

// Question is what the agent's text asks; the zero Question for nothing.
func (t *Tracker) Question() Question {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.question
}

// SetQuestion puts back the question that stood when the last core stopped, or
// takes it away with the zero Question: the Operator says that it needs no
// answer.
func (t *Tracker) SetQuestion(q Question) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.question = q
	t.changed()
}

// Typed says that the core types a prompt and submits it now, or gives it to the
// agent at its start, so the turn or the conversation that begins next is not
// the Operator's answer.
func (t *Tracker) Typed() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.typed, t.typedAt = t.typed+1, t.now()
}

// ProgramsRun says how many of the programs that the agent left running the
// system still shows. It can only take some away: the agent reports new ones.
func (t *Tracker) ProgramsRun(n int) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.ended = max(t.ended, t.programs-n)
	t.changed()
}

// running counts the background tasks that run on, as far as anyone knows.
func (t *Tracker) running() int { return t.background - t.ended }

// began takes what begins a turn or a conversation, and says whether it is the
// Operator's own, and so their answer: it is, unless the program gave it to
// itself or the core typed it.
func (t *Tracker) began(untyped bool) (own bool) {
	if untyped {
		return false
	}
	if t.typed > 0 {
		t.typed--
		return false
	}
	t.question = Question{}
	return true
}

// typedGrace is how long a prompt of the core's may go untaken. One that
// landed inside a turn never begins one.
const typedGrace = 15 * time.Second

// submits takes an Enter of the Operator's: what begins now is theirs, not a
// prompt of the core's that the agent never took.
func (t *Tracker) submits() {
	if t.status.State == Idle && t.now().Sub(t.typedAt) >= typedGrace {
		t.typed = 0
	}
}

// Submits reports whether the input ends with an Enter.
func Submits(input []byte) bool { return enterKey.Match(input) }

// enterKey is an Enter at the end of what was typed, as a terminal sends it and
// as it does with the kitty keyboard protocol on.
var enterKey = regexp.MustCompile(`(\r|\x1b\[13(;1(:1)?)?u)$`)

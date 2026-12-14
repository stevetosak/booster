package cardwork

import (
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/session"
)

// StartState is where a card of Ready is on its way to a session.
type StartState string

const (
	StartGiven  StartState = "given"  // the agent of a session has it
	StartQueued StartState = "queued" // it waits in a session for its turn
	StartLine   StartState = "line"   // it goes to the session after the cards before it
	StartWaits  StartState = "waits"  // its work waits for another card
	StartFailed StartState = "failed" // no session could get it
	// StartElsewhere is for a card that got its yes on another machine: that one
	// starts it.
	StartElsewhere StartState = "elsewhere"
)

// Start says what became of the Operator's yes to a card of Ready that has no
// Task yet.
type Start struct {
	State StartState `json:"state"`
	// Session got the card At that moment; none when it was not given yet. Ended
	// says that the session lives no more.
	Session *cards.Session `json:"session,omitempty"`
	At      time.Time      `json:"at,omitzero"`
	Ended   bool           `json:"ended,omitempty"`
	// Before is how many cards the Agent gets first.
	Before int `json:"before,omitempty"`
	// For is the card that this one waits for since then, and ForName its name.
	For     string    `json:"for,omitempty"`
	ForName string    `json:"forName,omitempty"`
	Since   time.Time `json:"since,omitzero"`
	// Reason is why it waits, or why no session could get it.
	Reason string `json:"reason,omitempty"`
	// Machine is the name of the other machine that starts it.
	Machine string `json:"machine,omitempty"`
}

// Text is the Start in one line.
func (s Start) Text() string {
	switch s.State {
	case StartGiven:
		text := fmt.Sprintf("given to session %s", s.Session.ID)
		if s.Ended {
			text += ", which has ended"
		}
		return text
	case StartQueued:
		return fmt.Sprintf("waits for its turn in session %s", s.Session.ID)
	case StartWaits:
		other := s.For
		if s.ForName != "" {
			other += " (" + s.ForName + ")"
		}
		return fmt.Sprintf("waits for %s: %s", other, s.Reason)
	case StartFailed:
		return "not given: " + s.Reason
	case StartElsewhere:
		if s.Machine == "" {
			return "no machine starts it: give it again to have this one do so"
		}
		return "starts on the machine " + s.Machine
	}
	if s.Before == 1 {
		return "goes to its Agent after the card before it"
	}
	if s.Before > 1 {
		return fmt.Sprintf("goes to its Agent after the %d cards before it", s.Before)
	}
	return "goes to its Agent now"
}

// trouble is why no session could get a card. It is for the card's yes and
// Project of then, and it is forgotten with the core: the next one tries anew.
type trouble struct {
	yes     time.Time
	project string
	reason  string
	// agent is the Project's Agent, "" where none is known. Its main session was
	// then session, "" for none, with that many prompts in the line where it was
	// full.
	agent, session string
	full           int
}

func (t trouble) of(c cards.Card) bool {
	return c.Approved != nil && c.Approved.Equal(t.yes) && c.Project == t.project
}

// book is what the Giver knows of the cards of Ready beside what the store keeps.
// Its maps are never changed, only replaced.
type book struct {
	mu       sync.Mutex
	troubles map[string]trouble
	line     map[string]int // how many cards stand before one
	// asked are the cards that the Operator has given again, with what the card
	// waited for, if it did.
	asked map[string]*cards.Wait
}

func (b *book) read() (map[string]trouble, map[string]int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.troubles, b.line
}

// startOf gives the Start of a card; nil for one that stands elsewhere than in
// Ready, or whose work has begun.
func (n now) startOf(c cards.Card) *Start {
	if c.Column != cards.Ready || c.Closed != nil || c.Task != nil {
		return nil
	}
	if !n.starts.Here(c) {
		return &Start{State: StartElsewhere, Machine: c.ReadyOn}
	}
	s := &Start{State: StartLine}
	if g, ok := n.starts.Given[c.ID]; ok && g.For(c) {
		s.State, s.Session, s.At, s.Ended = StartQueued, &g.Session, g.At, !n.lives(g.Session.ID)
		if g.State == cards.Taken {
			s.State = StartGiven
		}
	}
	if w, ok := n.starts.WaitsOn(c.ID); ok {
		s.State, s.For, s.ForName, s.Since, s.Reason = StartWaits, w.For, n.nameOf(w.For), w.Since, w.Reason
		return s
	}
	if s.Session != nil {
		return s
	}
	if t, ok := n.troubles[c.ID]; ok && t.of(c) {
		s.State, s.Reason = StartFailed, t.reason
		return s
	}
	s.Before = n.line[c.ID]
	return s
}

// nameOf names a card of the Board, also one that booster made.
func (n now) nameOf(id string) string {
	for _, c := range n.stored {
		if c.ID == id {
			return c.Name()
		}
	}
	if project, task, ok := TaskOf(id); ok {
		if t, err := n.tasks.Find(project, task); err == nil {
			return t.Name()
		}
		return kalfa.Task{ID: task}.Name()
	}
	return ""
}

// isThere says that the card that another one waits for has its result, or that
// there is none to come any more.
func (n now) isThere(id string) bool {
	if project, task, ok := TaskOf(id); ok {
		for _, c := range n.stored { // a card may be tied to the Task since
			if c.Closed == nil && c.Task != nil && c.Task.ID == task && strings.EqualFold(c.Task.Project, project) {
				return n.hasResult(c)
			}
		}
		t, err := n.tasks.Find(project, task)
		return errors.Is(err, overview.ErrNoTask) || err == nil && t.Status == kalfa.StatusClosed
	}
	for _, c := range n.stored {
		if c.ID == id {
			return n.hasResult(c)
		}
	}
	return true // it is in the archive, deleted, or taken apart
}

func (n now) hasResult(c cards.Card) bool {
	shown := n.show(c)
	return c.Closed != nil || shown.Work != nil && shown.Work.Result != nil
}

// Wait says that the work of a card of Ready waits for another card, and why.
// The Giver gives it again when that one has its result or is closed.
func (d *Deck) Wait(id, other, reason string) (Card, error) {
	if err := d.own(id); err != nil {
		return Card{}, err
	}
	if _, err := d.Get(other); err != nil {
		return Card{}, fmt.Errorf("the card that it waits for: %w", err)
	}
	n, err := d.now()
	if err != nil {
		return Card{}, err
	}
	if _, holder, ok := d.Store.Part(other); ok {
		other = holder
	}
	if n.isThere(other) {
		return Card{}, fmt.Errorf("%w: %s has its result or is closed, so there is nothing to wait for", cards.ErrInvalid, other)
	}
	return d.shown(d.Store.Wait(id, other, reason))
}

// Unwait takes back that a card waits for another one.
func (d *Deck) Unwait(id string) (Card, error) {
	if err := d.own(id); err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.Unwait(id))
}

// GiveAgain has a card of Ready given once more, as the Operator asks: one whose
// session does nothing with it, one that waits, one that no session could get, and
// one that another machine would start.
func (d *Deck) GiveAgain(id string) (Card, error) {
	if err := d.own(id); err != nil {
		return Card{}, err
	}
	c, err := d.Get(id)
	switch {
	case err != nil:
		return Card{}, err
	case c.Start == nil:
		return Card{}, cards.ErrNotReady
	case c.Start.State == StartLine:
		return Card{}, fmt.Errorf("%w: %s", cards.ErrOnItsWay, c.Start.Text())
	}
	stored, ended, err := d.Store.GiveAgain(id)
	if err != nil {
		return Card{}, err
	}
	d.book.again(id, ended)
	d.wake()
	return d.shown(stored, nil)
}

func (b *book) again(id string, ended *cards.Wait) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.asked = with(b.asked, id, ended)
}

// mainOf is the main session of an Agent that lives.
func mainOf(agent string, sessions []session.Info) (session.Info, bool) {
	for _, s := range sessions {
		if s.KalfaAgent == agent && s.KalfaRole == kalfa.RoleMain {
			return s, true
		}
	}
	return session.Info{}, false
}

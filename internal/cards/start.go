package cards

import (
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
)

// What became of the cards of Ready: which session got each one, and which one
// waits for another. The Giver of package cardwork gives them; here is what
// outlives a core, so that none is given twice and none is forgotten.

var (
	// ErrNotReady refuses what only a card of Ready takes.
	ErrNotReady = errors.New("the card does not stand in Ready")
	// ErrOnItsWay refuses to give a card that a session gets already.
	ErrOnItsWay = errors.New("the card is on its way already")
)

// Given is the prompt by which a session got a card of Ready.
type Given struct {
	Session Session `json:"session"`
	// Project and Yes are the card's Project and its move to Ready then: a card
	// with another one of them has this prompt no more.
	Project string    `json:"project"`
	Yes     time.Time `json:"yes"`
	At      time.Time `json:"at"`
	State   GiveState `json:"state"`
	// Begun says that the card was tied to a Task since, so the yes was used.
	Begun bool `json:"begun,omitempty"`
}

// GiveState is how far a prompt came.
type GiveState string

const (
	// Sending is written before the session's host gets the prompt: a core that
	// stops between the two finds out whether it did.
	Sending GiveState = "sending"
	Queued  GiveState = "queued" // it waits in the session for its turn
	Taken   GiveState = "taken"  // the agent has it
)

// same says that g and o are the same prompt, however far it came.
func (g Given) same(o Given) bool { return g.Session.ID == o.Session.ID && g.At.Equal(o.At) }

// For says that the prompt is for the yes that the card has now.
func (g Given) For(c Card) bool {
	return c.Closed == nil && c.Column == Ready && c.Approved != nil && c.Approved.Equal(g.Yes) && c.Project == g.Project
}

// Wait says that the work of a card of Ready waits for another card.
type Wait struct {
	// For is the id of that card, also of one that booster made from a Task.
	For    string    `json:"for"`
	Reason string    `json:"reason"`
	Since  time.Time `json:"since"`
	// Over says that the other one has its result or is closed: the card is to be
	// given again.
	Over bool `json:"over,omitempty"`
}

// Starts is what became of the cards of Ready, by their ids. A Given stays after
// its card left Ready, until the session was told.
type Starts struct {
	Given map[string]Given
	Waits map[string]Wait
	// Machine is the name of this one: what became of a card that got its yes on
	// another one is known there alone.
	Machine string
	// Waiting are the cards with a change of the Operator's that kalfa has not yet:
	// the yes counts from when it has.
	Waiting map[string]bool
	// Unsure says that not every card can be read now, so that one that is not
	// there may come again.
	Unsure bool
}

func (s Starts) clone() Starts {
	s.Given, s.Waits = maps.Clone(s.Given), maps.Clone(s.Waits)
	return s
}

// Here says that a card of Ready got its yes on this machine, which starts it.
func (s Starts) Here(c Card) bool { return c.ReadyOn == s.Machine }

// Elsewhere says that a card got its yes on another machine.
func (s Starts) Elsewhere(c Card) bool { return c.ReadyOn != "" && !s.Here(c) }

// WaitsOn says whether a card waits for another one now.
func (s Starts) WaitsOn(id string) (Wait, bool) {
	w, ok := s.Waits[id]
	return w, ok && !w.Over
}

// startable finds a card whose work may start: one of Ready with no Task.
func (s *state) startable(id string) (*Card, error) {
	c, err := s.open(id)
	if err == nil && (c.Column != Ready || c.Task != nil) {
		err = ErrNotReady
	}
	return c, err
}

// dropWaits forgets the waits of the cards that do not stand in Ready any more.
func (s *state) dropWaits() {
	maps.DeleteFunc(s.starts.Waits, func(id string, _ Wait) bool {
		_, err := s.startable(id)
		return err != nil && !(s.unsure && errors.Is(err, ErrNotFound))
	})
}

// moveWaits has what waited for one of the cards wait for the one that they
// became.
func (s *state) moveWaits(from []string, to string) {
	for id, w := range s.starts.Waits {
		if slices.Contains(from, w.For) {
			w.For = to
			s.starts.Waits[id] = w
		}
	}
}

// Board gives the cards of the Board in its order, with what became of those of
// Ready, at one moment.
func (s *Store) Board() ([]Card, Starts) {
	s.mu.Lock()
	defer s.mu.Unlock()
	starts := s.state.starts.clone()
	starts.Machine, starts.Unsure, starts.Waiting = s.state.machine, s.state.unsure, s.state.waits
	return s.state.listed(), starts
}

// Give writes down that a session is to get a card, before it does. It is refused
// once the card has another yes than the caller read, or none.
func (s *Store) Give(id string, yes time.Time, to Session) (Given, error) {
	var g Given
	err := s.changeHere(func(st *state) error {
		c, err := st.startable(id)
		if err != nil {
			return err
		}
		if _, given := st.starts.Given[id]; given {
			return ErrOnItsWay
		}
		if _, waits := st.starts.WaitsOn(id); waits || st.waits[id] || c.ReadyOn != st.machine || c.Approved == nil || !c.Approved.Equal(yes) {
			return ErrNotReady
		}
		g = Given{Session: to, Project: c.Project, Yes: yes, At: s.clock(), State: Sending}
		if st.starts.Given == nil {
			st.starts.Given = map[string]Given{}
		}
		st.starts.Given[id] = g
		return nil
	})
	return g, err
}

// Came says how far the prompt g of a card came. With the agent's having it, the
// wait that it ended is over for good.
func (s *Store) Came(id string, g Given, far GiveState) error {
	return s.changeHere(func(st *state) error {
		now, ok := st.starts.Given[id]
		if !ok || !now.same(g) {
			return nil
		}
		now.State = far
		st.starts.Given[id] = now
		if w := st.starts.Waits[id]; far == Taken && w.Over {
			delete(st.starts.Waits, id)
		}
		return nil
	})
}

// Ungive forgets the prompt g of a card: no session has it.
func (s *Store) Ungive(id string, g Given) error {
	return s.changeHere(func(st *state) error {
		if now, ok := st.starts.Given[id]; ok && now.same(g) {
			delete(st.starts.Given, id)
		}
		return nil
	})
}

// GiveAgain has a card of Ready given again that a session had, or that waits for
// another one. One that got its yes on another machine starts here from then on. It
// gives the wait that this ends, if there was one.
func (s *Store) GiveAgain(id string) (c Card, ended *Wait, err error) {
	c, err = s.changeOne(Operator, id, func(st *state) error {
		c, err := st.startable(id)
		if err != nil {
			return err
		}
		if c.ReadyOn == "" && st.where.isNote(st.folderOf(*c)) {
			return fmt.Errorf("%w: kalfa does not say on which machine it got its yes: put it in Inbox, and in Ready again", ErrInvalid)
		}
		c.ReadyOn = st.machine
		if g, ok := st.starts.Given[id]; ok && g.State != Taken {
			return fmt.Errorf("%w: it waits for its turn in the session %s", ErrOnItsWay, g.Session.ID)
		}
		if w, ok := st.starts.WaitsOn(id); ok {
			ended = &w
		}
		delete(st.starts.Given, id)
		delete(st.starts.Waits, id)
		return nil
	})
	return c, ended, err
}

// Wait says that the work of a card of Ready waits for another card, and why.
func (s *Store) Wait(id, other, reason string) (Card, error) {
	if reason = strings.TrimSpace(reason); reason == "" {
		return Card{}, fmt.Errorf("%w: it does not say why the card waits", ErrInvalid)
	}
	return s.waitOne(id, func(st *state) error {
		c, err := st.startable(id)
		if err != nil {
			return err
		}
		if _, h := st.part(other); h != nil { // what becomes of it is its holder's
			other = h.ID
		}
		if c.holds(other) {
			return fmt.Errorf("%w: a card does not wait for itself", ErrInvalid)
		}
		for next, seen := other, 0; seen <= len(st.starts.Waits); seen++ {
			w, waits := st.starts.WaitsOn(next)
			if !waits {
				break
			}
			if next = w.For; next == id {
				return fmt.Errorf("%w: %q waits for this card already, so neither would start", ErrInvalid, other)
			}
		}
		if st.starts.Waits == nil {
			st.starts.Waits = map[string]Wait{}
		}
		st.starts.Waits[id] = Wait{For: other, Reason: reason, Since: s.clock()}
		return nil
	})
}

// Unwait takes back that a card waits; the session that has it goes on with it.
func (s *Store) Unwait(id string) (Card, error) {
	return s.waitOne(id, func(st *state) error {
		if _, err := st.startable(id); err != nil {
			return err
		}
		delete(st.starts.Waits, id)
		return nil
	})
}

// WaitIsOver says that what a card waited for is there, so that it is given
// again.
func (s *Store) WaitIsOver(id string, w Wait) error {
	return s.changeHere(func(st *state) error {
		now, ok := st.starts.WaitsOn(id)
		if !ok || now != w {
			return nil
		}
		now.Over = true
		st.starts.Waits[id] = now
		delete(st.starts.Given, id)
		return nil
	})
}

// changeHere changes what this machine keeps alone of the cards.
func (s *Store) changeHere(edit func(*state) error) error {
	_, err := s.apply(change{edit: edit, quiet: true})
	return err
}

func (s *Store) waitOne(id string, edit func(*state) error) (Card, error) {
	now, err := s.apply(change{edit: edit, quiet: true})
	if err != nil {
		return Card{}, err
	}
	return now.shown(id)
}

// Plans are the Tasks of a Project whose card is a Plan, by their ids, with the
// card's title.
func (s *Store) Plans(project string) map[string]string {
	out := map[string]string{}
	s.eachLinked(project, func(c Card) {
		if c.IsPlan() {
			out[c.Task.ID] = c.Title
		}
	})
	return out
}

package cards

import (
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/notes"
)

// The window's Notes, until the Board takes their place: each card in the form
// of a note, and a card's fault in a note's words.

// note is the card as Notes shows it. However it was closed, it is done there,
// unless it was sent.
func (c Card) note() notes.Note {
	first := c.newest()
	n := notes.Note{ID: c.ID, Project: c.Project, Text: c.text(), Context: first.Context, Created: first.Written}
	switch {
	case c.Closed == nil:
	case c.Closed.How == Sent && c.Closed.Session != nil:
		n.Sent = &notes.Sent{Session: c.Closed.Session.ID, Title: c.Closed.Session.Title, At: c.Closed.At}
	default:
		n.Done = &c.Closed.At
	}
	return n
}

// checkNote refuses a note that was sent or marked done.
func (c Card) checkNote() error {
	switch {
	case c.Closed == nil:
		return nil
	case c.Closed.How == Sent:
		return notes.ErrSent
	}
	return notes.ErrDone
}

// Notes gives the cards of the Board as notes, the oldest first: every open
// one, and the closed ones of Done.
func (s *Store) Notes() []notes.Note {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]notes.Note, 0, len(s.state.board))
	for _, c := range s.state.board {
		out = append(out, c.note())
	}
	slices.SortStableFunc(out, func(a, b notes.Note) int { return a.Created.Compare(b.Created) })
	return out
}

// AddNote keeps a new note.
func (s *Store) AddNote(project, text, context string) (notes.Note, error) {
	return asNote(s.Add(Draft{Project: project, Text: text, Context: context}))
}

// EditNote changes the text and the Project of an open note.
func (s *Store) EditNote(id, project, text string) (notes.Note, error) {
	return asNote(s.changeOne(id, func(st *state) error {
		c, err := st.card(id)
		if err == nil {
			err = c.checkNote()
		}
		if err != nil {
			return err
		}
		return c.edit(Edit{Project: &project, Text: &text})
	}))
}

// MarkDone takes a note out of the open ones without an agent. A second call,
// as a double click makes one, changes nothing.
func (s *Store) MarkDone(id string) (notes.Note, error) {
	return asNote(s.changeOne(id, func(st *state) error {
		c, err := st.card(id)
		switch {
		case err != nil:
			return err
		case c.Closed == nil:
			c.close(Closed{How: ByHand, At: s.now()})
		case c.Closed.How == Sent:
			return notes.ErrSent
		}
		return nil
	}))
}

// Reopen brings back a note that was marked done.
func (s *Store) Reopen(id string) (notes.Note, error) {
	return asNote(s.changeOne(id, func(st *state) error {
		c, err := st.card(id)
		switch {
		case err != nil:
			return err
		case c.Closed == nil:
			return nil
		case c.Closed.How == Sent:
			return notes.ErrSent
		}
		return st.putBack(id)
	}))
}

// Send gives open notes to deliver, all in one and in the order of ids, and
// closes their cards as sent only when deliver succeeds. It is all of them or
// none: a note that is gone, sent or done refuses the rest, and a failed
// delivery leaves every one open, to be sent again.
func (s *Store) Send(ids []string, deliver func([]notes.Note) (notes.Sent, error)) ([]notes.Note, error) {
	s.sending.Lock()
	defer s.sending.Unlock()
	list, err := s.openNotes(ids)
	if err != nil {
		return nil, err
	}
	sent, err := deliver(list)
	if err != nil {
		return nil, err
	}
	for i := range list {
		list[i].Sent = &sent
	}
	return list, s.change(func(st *state) error {
		for _, id := range ids {
			// One that was deleted while it went out stays so; the agent has it.
			if i := indexOf(st.board, id); i >= 0 {
				st.board[i].close(*sentTo(sent))
			}
		}
		return nil
	})
}

// openNotes gives the notes of ids in that order, when each one is open.
func (s *Store) openNotes(ids []string) ([]notes.Note, error) {
	if len(ids) == 0 {
		return nil, fmt.Errorf("%w: none was named", notes.ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	list := make([]notes.Note, 0, len(ids))
	for i, id := range ids {
		if slices.Contains(ids[:i], id) {
			return nil, fmt.Errorf("%w: %q is named twice", notes.ErrInvalid, id)
		}
		c, err := s.state.card(id)
		if err == nil {
			err = c.checkNote()
		} else {
			err = noteFault(err)
		}
		if err != nil && len(ids) > 1 {
			return nil, fmt.Errorf("none of the %d notes went out, since one of them cannot: %w", len(ids), err)
		}
		if err != nil {
			return nil, err
		}
		list = append(list, c.note())
	}
	return list, nil
}

func asNote(c Card, err error) (notes.Note, error) {
	if err != nil {
		return notes.Note{}, noteFault(err)
	}
	return c.note(), nil
}

// noteFault says a card's fault as a note's.
func noteFault(err error) error {
	for _, f := range []struct{ card, note error }{{ErrNotFound, notes.ErrNotFound}, {ErrInvalid, notes.ErrInvalid}} {
		if errors.Is(err, f.card) {
			return fmt.Errorf("%w%s", f.note, strings.TrimPrefix(err.Error(), f.card.Error()))
		}
	}
	return err
}

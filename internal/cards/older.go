package cards

import (
	"crypto/sha256"
	"encoding/hex"
	"time"

	"github.com/stevetosak/booster/internal/notes"
)

// takenNote is what was read of an older booster's note the last time, to see
// what that booster changed since.
type takenNote struct {
	Project string     `json:"project"`
	Text    string     `json:"text"` // its sha256
	Closed  *time.Time `json:"closed,omitempty"`
}

func takenOf(n notes.Note) takenNote {
	t := takenNote{Project: n.Project, Text: hashOf(n.Text)}
	if closed := closingOf(n); closed != nil {
		t.Closed = &closed.At
	}
	return t
}

func hashOf(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

// take brings in the notes of a booster from before the cards and says how many
// were new. The Operator may go back to such a booster for a while, so a note
// that was taken before brings what changed on it since; only its removal there
// does not count, since that booster also drops a closed note after two weeks.
// A card that was deleted here stays so.
func (s *state) take(older []notes.Note) (came int) {
	for _, n := range older {
		before, known := s.taken[n.ID]
		now := takenOf(n)
		if s.taken == nil {
			s.taken = map[string]takenNote{}
		}
		s.taken[n.ID] = now
		c, err := s.card(n.ID)
		switch {
		case err == nil && known:
			s.follow(c, n, before, now)
		case err != nil && !known:
			s.add(fromNote(n))
			came++
		case known:
			s.followPart(n, before, now)
		}
	}
	return came
}

func fromNote(n notes.Note) Card {
	c := Card{ID: n.ID, Project: n.Project, Column: Inbox, Notes: []Note{wordsOf(n)}}
	if closed := closingOf(n); closed != nil {
		c.close(*closed)
	}
	return c
}

func wordsOf(n notes.Note) Note { return Note{Text: n.Text, Written: n.Created, Context: n.Context} }

// closingOf is how a note was closed, nil for an open one.
func closingOf(n notes.Note) *Closed {
	switch {
	case n.Sent != nil:
		return sentTo(*n.Sent)
	case n.Done != nil:
		return &Closed{How: ByHand, At: *n.Done}
	}
	return nil
}

func sentTo(s notes.Sent) *Closed {
	return &Closed{How: Sent, At: s.At, Session: &Session{ID: s.Session, Title: s.Title}}
}

// follow brings to a card what an older booster changed on its note. That
// booster ran after the last change here, so its word is the later one. Where
// both changed the text, both texts stay.
func (s *state) follow(c *Card, n notes.Note, before, now takenNote) {
	if now.Project != before.Project {
		c.Project = n.Project
	}
	if now.Text != before.Text {
		c.followText(n, before)
	}
	switch {
	case sameTime(now.Closed, before.Closed):
	case now.Closed == nil && c.Closed != nil:
		_ = s.putBack(c.ID, Back{}) // it is closed, so there is no fault
	case now.Closed != nil && (c.Closed == nil || sameTime(&c.Closed.At, before.Closed)):
		c.close(*closingOf(n))
	}
}

func (c *Card) followText(n notes.Note, before takenNote) {
	if len(c.Notes) == 1 && hashOf(c.Notes[0].Text) == before.Text {
		c.Notes[0].Text = n.Text
	} else {
		c.Notes = append([]Note{wordsOf(n)}, c.Notes...)
	}
}

// followPart is follow for a note whose card became part of another one: only its
// text still counts, which the other card has too.
func (s *state) followPart(n notes.Note, before, now takenNote) {
	p, holder := s.part(n.ID)
	if p == nil || now.Text == before.Text {
		return
	}
	p.followText(n, before)
	holder.renote()
}

func sameTime(a, b *time.Time) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.Equal(*b)
}

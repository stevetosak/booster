package cards

import (
	"cmp"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
)

// inDone is how long a closed card stays in Done before it goes to the archive.
const inDone = 14 * 24 * time.Hour

// state is every card and topic at one moment.
type state struct {
	// board has the cards of Inbox, Ready and Done. Those of Ready stand in the
	// order in which agents start them.
	board   []Card
	topics  []Topic
	archive []Card // in the order in which they left Done
	// sorted is when the last sort read the cards; the zero time for never.
	sorted time.Time
	// taken is what was taken from an older booster's notes, by the note's id.
	taken map[string]takenNote
	// starts is what became of the cards of Ready.
	starts Starts
	// gone has the cards that one change split, for its answer; it is not kept.
	gone map[string]Card
}

func (s state) clone() state {
	s.board, s.archive = clones(s.board), clones(s.archive)
	s.topics, s.taken, s.starts, s.gone = slices.Clone(s.topics), maps.Clone(s.taken), s.starts.clone(), nil
	for i := range s.topics {
		s.topics[i].Yours = slices.Clone(s.topics[i].Yours)
	}
	return s
}

func clones(list []Card) []Card {
	out := make([]Card, len(list))
	for i, c := range list {
		out[i] = c.clone()
	}
	return out
}

func indexOf(list []Card, id string) int {
	return slices.IndexFunc(list, func(c Card) bool { return c.ID == id })
}

// card finds a card on the Board or in the archive.
func (s *state) card(id string) (*Card, error) {
	if i := indexOf(s.board, id); i >= 0 {
		return &s.board[i], nil
	}
	if i := indexOf(s.archive, id); i >= 0 {
		return &s.archive[i], nil
	}
	return nil, fmt.Errorf("%w: %q", ErrNotFound, id)
}

// open finds a card that is not closed.
func (s *state) open(id string) (*Card, error) {
	c, err := s.card(id)
	if err == nil {
		err = c.checkOpen()
	}
	return c, err
}

// add puts a new card on the Board.
func (s *state) add(c Card) { s.board = append(s.board, c) }

// remove deletes a card for good. A card that was marked as its duplicate says
// something of its own again.
func (s *state) remove(id string) error {
	removed, err := s.card(id)
	if err != nil {
		return err
	}
	gone := removed.clone()
	is := func(c Card) bool { return c.ID == id }
	s.board, s.archive = slices.DeleteFunc(s.board, is), slices.DeleteFunc(s.archive, is)
	for i, c := range s.board {
		if c.Closed == nil && c.Mark != nil && gone.holds(c.Mark.Of) {
			s.board[i].Mark = nil
		}
	}
	return nil
}

// putBack takes a closed card out of Done or the archive, into Inbox.
func (s *state) putBack(id string, b Back) error {
	c, err := s.card(id)
	if err != nil {
		return err
	}
	if c.Closed == nil {
		return fmt.Errorf("%w: it is open", ErrInvalid)
	}
	c.putBack(b)
	if i := indexOf(s.archive, id); i >= 0 {
		s.add(s.archive[i])
		s.archive = slices.Delete(s.archive, i, i+1)
	}
	return nil
}

// archiveDue moves the cards that have left Done to the archive: two weeks
// after they were closed, and at once what the Operator confirmed as a
// duplicate or as built, which tells nothing of what was done lately.
func (s *state) archiveDue(now time.Time) {
	stay := s.board[:0:0]
	for _, c := range s.board {
		if !due(c, now) {
			stay = append(stay, c)
			continue
		}
		c.Archived = &now
		s.archive = append(s.archive, c)
	}
	s.board = stay
}

func due(c Card, now time.Time) bool {
	return c.Closed != nil && (c.Closed.How == Duplicate || c.Closed.How == Built || !c.Closed.At.After(now.Add(-inDone)))
}

// moveBefore puts a card in front of another one of Ready, or with "" at the
// foot.
func (s *state) moveBefore(id, before string) error {
	if i := indexOf(s.board, before); before != "" && (i < 0 || s.board[i].Column != Ready || before == id) {
		return fmt.Errorf("%w: Ready has no other card %q to go before", ErrInvalid, before)
	}
	from := indexOf(s.board, id)
	c := s.board[from]
	s.board = slices.Delete(s.board, from, from+1)
	to := len(s.board)
	if before != "" {
		to = indexOf(s.board, before)
	}
	s.board = slices.Insert(s.board, to, c)
	return nil
}

func (s *state) topic(id string) (*Topic, error) {
	i := slices.IndexFunc(s.topics, func(t Topic) bool { return t.ID == id })
	if i < 0 {
		return nil, fmt.Errorf("%w: %q", ErrNoTopic, id)
	}
	return &s.topics[i], nil
}

// topicNamed finds a topic by its name, in any case; nil when there is none.
func (s *state) topicNamed(name string) *Topic {
	i := slices.IndexFunc(s.topics, func(t Topic) bool { return strings.EqualFold(t.Name, oneLine(name)) })
	if i < 0 {
		return nil
	}
	return &s.topics[i]
}

// addTopic makes a topic with a name that no other has.
func (s *state) addTopic(by By, name, about string) (*Topic, error) {
	s.topics = append(s.topics, Topic{ID: s.newID()})
	t := &s.topics[len(s.topics)-1]
	return t, s.editTopic(by, t, &name, &about)
}

func (s *state) editTopic(by By, t *Topic, name, about *string) error {
	if name != nil {
		if other := s.topicNamed(*name); other != nil && other.ID != t.ID {
			return fmt.Errorf("%w: another topic has that name", ErrInvalid)
		}
		if err := set(by, &t.Yours, PartName, &t.Name, oneLine(*name)); err != nil {
			return err
		}
	}
	if t.Name == "" {
		return fmt.Errorf("%w: the topic has no name", ErrInvalid)
	}
	if about == nil {
		return nil
	}
	return set(by, &t.Yours, PartAbout, &t.About, oneLine(*about))
}

// removeTopic takes a topic away; its cards stay, in no topic.
func (s *state) removeTopic(id string) error {
	if _, err := s.topic(id); err != nil {
		return err
	}
	s.topics = slices.DeleteFunc(s.topics, func(t Topic) bool { return t.ID == id })
	for _, list := range [][]Card{s.board, s.archive} {
		for i := range list {
			list[i].clearTopic(id)
		}
	}
	return nil
}

// newID is an id that no card and no topic has.
func (s *state) newID() string {
	for {
		b := make([]byte, 4)
		_, _ = rand.Read(b)
		id := hex.EncodeToString(b)
		_, cardErr := s.card(id)
		_, topicErr := s.topic(id)
		part, _ := s.part(id)
		if _, taken := s.taken[id]; cardErr != nil && topicErr != nil && part == nil && !taken {
			return id
		}
	}
}

// listed gives the Board's cards column by column: Inbox with the newest note
// first, Ready in the order in which agents start it, and Done with the last
// closed first.
func (s state) listed() []Card {
	order := []Column{Inbox, Ready, Done}
	out := append([]Card{}, s.board...) // in JSON a list is never null
	slices.SortStableFunc(out, func(a, b Card) int {
		if a.Column != b.Column {
			return cmp.Compare(slices.Index(order, a.Column), slices.Index(order, b.Column))
		}
		switch a.Column {
		case Inbox:
			return b.newest().Written.Compare(a.newest().Written)
		case Done:
			return b.closedAt().Compare(a.closedAt())
		}
		return 0
	})
	return out
}

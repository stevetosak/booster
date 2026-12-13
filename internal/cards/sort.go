package cards

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

// The sort of Inbox. An agent reads the cards that are new and says what each
// is and where it belongs; package sorter runs it. What it says fills only what
// is empty, so neither the Operator's hand nor another agent's is undone, and
// no card leaves Inbox by it.

// inNewTopic is how many cards a new topic needs: one card alone takes the same
// row of Inbox under its own name.
const inNewTopic = 2

// Reading is what a sort works on: the open cards at one moment.
type Reading struct {
	At time.Time
	// Fresh are the cards of Inbox that were written or merged since the last
	// sort, the newest first, and Others the other open ones.
	Fresh, Others []Card
	Topics        []Topic
}

// Found is what a sort says of one card; an empty field says nothing.
type Found struct {
	Card     string // its id
	Title    string
	Goal     string
	DoneWhen string
	Topic    string // its name
	Later    bool
	Mark     *Mark
}

// Sorting is what a sort found in a Reading.
type Sorting struct {
	At    time.Time // the Reading's
	Cards []Found
	// About says what topics are about, by their names.
	About map[string]string
}

// Alone says that a card of Inbox is in no group, and that nobody wanted it so:
// a sort may put it in a topic.
func (c Card) Alone() bool {
	return c.waits() && c.Topic == "" && !c.Later && c.Mark == nil && !slices.Contains(c.Yours, PartPlace)
}

// waits says that a card stands in Inbox. One that is tied to a Task does not:
// its work has begun, and shows where it stands.
func (c Card) waits() bool { return c.Column == Inbox && c.Task == nil }

// Read gives what a sort works on. A note that is written from then on is for
// the next one.
func (s *Store) Read() Reading {
	s.mu.Lock()
	defer s.mu.Unlock()
	r := Reading{At: s.now(), Topics: append([]Topic{}, s.state.topics...)}
	for _, c := range s.state.listed() {
		switch {
		case s.state.fresh(c):
			r.Fresh = append(r.Fresh, c)
		case c.Closed == nil:
			r.Others = append(r.Others, c)
		}
	}
	return r
}

// Fresh says how many cards no sort has seen, when the newest of them was
// written, and when the last sort read the cards; the zero time for never.
func (s *Store) Fresh() (count int, newest, sorted time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, c := range s.state.board {
		if !s.state.fresh(c) {
			continue
		}
		count++
		if at := c.since(); at.After(newest) {
			newest = at
		}
	}
	return count, newest, s.state.sorted
}

func (s *state) fresh(c Card) bool {
	return c.waits() && c.since().After(s.sorted)
}

// since is when a card came to be as it is: when its newest note was written, or
// for merged ones when they became one, since no agent has read them so.
func (c Card) since() time.Time {
	if at := c.newest().Written; c.Joined == nil || at.After(c.Joined.At) {
		return at
	}
	return c.Joined.At
}

// Sort takes over what a sort found, all in one write, with the moment at which
// it read the cards. What is refused of it leaves its card as it was and does
// not stop the rest.
func (s *Store) Sort(so Sorting) (refused []error, err error) {
	err = s.change(func(st *state) error {
		refused = nil
		before := slices.Clone(st.topics)
		each := func(edit func(*state) error) {
			next := st.clone()
			if err := edit(&next); err != nil {
				refused = append(refused, err)
				return
			}
			*st = next
		}
		for _, f := range so.Cards {
			each(func(next *state) error { return next.sortCard(f) })
			if f.Mark != nil {
				each(func(next *state) error { return next.sortMark(f.Card, *f.Mark) })
			}
		}
		st.dropSmall(before)
		for _, t := range st.topics {
			if about := strings.TrimSpace(so.About[t.Name]); about != "" && !slices.Contains(t.Yours, PartAbout) {
				each(func(next *state) error { return next.editTopic(Agent, next.topicNamed(t.Name), nil, &about) })
			}
		}
		st.sorted = so.At
		return nil
	})
	return refused, err
}

var errLeftInbox = errors.New("the card is no longer in Inbox")

// inInbox finds a card that a sort may still change: the Operator goes on
// working while it runs.
func (s *state) inInbox(id string) (*Card, error) {
	c, err := s.card(id)
	if err == nil && !c.waits() {
		err = errLeftInbox
	}
	return c, err
}

// sortCard gives a card the words that it does not have, and a place when it
// stands alone.
func (s *state) sortCard(f Found) error {
	c, err := s.inInbox(f.Card)
	if err != nil {
		return err
	}
	sh := Shape{Title: ifEmpty(c.Title, f.Title), Goal: ifEmpty(c.Goal, f.Goal), DoneWhen: ifEmpty(c.DoneWhen, f.DoneWhen)}
	if c.Alone() {
		sh.TopicName = ifEmpty("", f.Topic)
		if f.Later {
			sh.Later = &f.Later
		}
	}
	return s.shape(c, sh)
}

// ifEmpty is value for a field that has nothing yet, else nil.
func ifEmpty(field, value string) *string {
	if field != "" || strings.TrimSpace(value) == "" {
		return nil
	}
	return &value
}

// sortMark marks a card for the Operator to confirm. They may confirm every
// mark at once, so a duplicate names a card that stays.
func (s *state) sortMark(id string, m Mark) error {
	c, err := s.inInbox(id)
	if err != nil || c.Mark != nil {
		return err
	}
	if m.Kind == Duplicate {
		twin, err := s.open(m.Of)
		if err != nil {
			return err
		}
		if twin.Mark != nil {
			return fmt.Errorf("%w: the card that it repeats is marked itself", ErrInvalid)
		}
		if slices.ContainsFunc(s.board, func(o Card) bool { return o.Mark != nil && o.Mark.Of == id }) {
			return fmt.Errorf("%w: another card is marked as its duplicate", ErrInvalid)
		}
	}
	return s.shapeMark(c, Shape{Mark: &m})
}

// dropSmall takes the topics away that were not there before and that show too
// few cards.
func (s *state) dropSmall(before []Topic) {
	for _, t := range slices.Clone(s.topics) {
		if slices.ContainsFunc(before, func(b Topic) bool { return b.ID == t.ID }) {
			continue
		}
		shown := 0
		for _, c := range s.board {
			if c.Topic == t.ID && c.waits() && c.Mark == nil && !c.Later {
				shown++
			}
		}
		if shown < inNewTopic {
			_ = s.removeTopic(t.ID) // it is there
		}
	}
}

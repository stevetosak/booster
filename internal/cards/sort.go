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

// Kind says which cards a sort is for.
type Kind struct {
	// Shared has those that go to the Operator's other machines, and else those that
	// stay here. Each of the two has runs of its own, which see nothing of the other:
	// what a run writes on a card can have a word of all that it read.
	Shared bool
	// ByHand says that the Operator asked for the sort. It also takes the new cards
	// of their other machines, which sort their own by themselves.
	ByHand bool
}

// Reading is what a sort works on: the open cards at one moment.
type Reading struct {
	Kind
	At      time.Time
	machine string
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
	Kind            // the Reading's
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

// Takes says that a sort may change a card of the Reading.
func (r Reading) Takes(c Card) bool { return r.ByHand || c.Machine == r.machine }

// Read gives what a sort works on. A note that is written from then on is for the
// next one.
func (s *Store) Read(k Kind) Reading {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := &s.state
	r := Reading{Kind: k, At: s.clock(), machine: st.machine, Topics: []Topic{}}
	for _, t := range st.topics {
		if st.folderOfTopic(t).Shared == k.Shared {
			r.Topics = append(r.Topics, t)
		}
	}
	for _, c := range st.listed() {
		switch {
		case c.Closed != nil || st.shared(c) != k.Shared:
		case c.Fresh && r.Takes(c):
			r.Fresh = append(r.Fresh, st.ownWords(c))
		default:
			r.Others = append(r.Others, st.ownWords(c))
		}
	}
	return r
}

// ownWords is a card without what its file does not say: of one that goes to the
// other machines a sort sees only that.
func (s *state) ownWords(c Card) Card {
	folder := s.folderOf(c)
	if !folder.Shared {
		return c
	}
	return s.where.card(s.where.cardFile(c, folder, nil), folder, nil)
}

// News says how many cards no sort has seen. Own are those of this machine, which
// it sorts by itself; Newest is when the last of them was written. Sorted is when
// the last sort read the cards, the zero time for never.
type News struct {
	Own, All       int
	Newest, Sorted time.Time
}

// News gives what is new in Inbox.
func (s *Store) News() News {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := News{Sorted: s.state.sorted}
	for _, c := range s.state.board {
		if !s.state.fresh(c) {
			continue
		}
		out.All++
		if c.Machine != s.state.machine {
			continue
		}
		out.Own++
		if at := c.since(); at.After(out.Newest) {
			out.Newest = at
		}
	}
	return out
}

// fresh says that no sort has read a card. The machine on which it was written
// knows that; of a card from another one only its look tells.
func (s *state) fresh(c Card) bool {
	switch {
	case !c.waits():
		return false
	case c.Machine != s.machine:
		return c.Title == "" && c.Alone()
	}
	return s.missed[c.ID] || c.since().After(s.sorted)
}

// sortedNow says that a sort read the cards of one kind at that moment. What was
// new of the other kind then stays so.
func (s *state) sortedNow(shared bool, at time.Time) {
	missed := map[string]bool{}
	for _, c := range s.board {
		if c.Machine == s.machine && s.fresh(c) && !c.since().After(at) && s.shared(c) != shared {
			missed[c.ID] = true
		}
	}
	s.sorted, s.missed = at, missed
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
		before := st.clone()
		each := func(edit func(*state) error) {
			next := st.clone()
			if err := edit(&next); err != nil {
				refused = append(refused, err)
				return
			}
			*st = next
		}
		for _, f := range so.Cards {
			if err := st.ofKind(f.Card, so.Kind); err != nil {
				refused = append(refused, err)
				continue
			}
			each(func(next *state) error { return next.sortCard(f) })
			if f.Mark != nil {
				each(func(next *state) error { return next.sortMark(f.Card, *f.Mark) })
			}
		}
		st.dropSmall(before.topics)
		st.settleTopics(&before, so.At) // so that each topic is of one kind
		for _, t := range st.topics {
			about := strings.TrimSpace(so.About[t.Name])
			if about == "" || slices.Contains(t.Yours, PartAbout) || st.folderOfTopic(t).Shared != so.Shared {
				continue
			}
			each(func(next *state) error {
				t, err := next.topic(t.ID)
				if err != nil {
					return err
				}
				return next.editTopic(Agent, t, nil, &about)
			})
		}
		st.sortedNow(so.Shared, so.At)
		return nil
	})
	return refused, err
}

var (
	errLeftInbox = errors.New("the card is no longer in Inbox")
	errOtherKind = errors.New("the card is not one of those that the sort read")
)

// inInbox finds a card that a sort may still change: the Operator goes on
// working while it runs.
func (s *state) inInbox(id string) (*Card, error) {
	c, err := s.card(id)
	if err == nil && !c.waits() {
		err = errLeftInbox
	}
	return c, err
}

// ofKind refuses a card that the sort is not for, such as one whose Project changed
// in the meantime: what the sort says can have a word of the others.
func (s *state) ofKind(id string, k Kind) error {
	c, err := s.card(id)
	if err == nil && (s.shared(*c) != k.Shared || !k.ByHand && c.Machine != s.machine) {
		return errOtherKind
	}
	return nil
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

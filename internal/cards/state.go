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
	archive []Card
	// where says where the files of all that belong, and at where they lie now, by
	// the ids of the cards and the topics. One that is not in at has none yet.
	where where
	at    map[string]Folder
	// machine is the name of this one.
	machine string
	// sorted is when the last sort read the cards, the zero time for never, and
	// missed the cards that were new then and that it did not get.
	sorted time.Time
	missed map[string]bool
	// taken are the ids of what came in from the files of an older booster.
	taken map[string]bool
	// starts is what became of the cards of Ready.
	starts Starts
	// by says whose change this is the state of.
	by By
	// waits has the cards with a change of the Operator's that kalfa has not yet.
	waits map[string]bool
	// follows is the topic that the Operator lets go to the other machines.
	follows string
	// unsure and problems say what is wrong with the files now.
	unsure   bool
	problems []string
	// gone has the cards that one change split, for its answer; it is not kept.
	gone map[string]Card
}

func (s state) clone() state {
	s.board, s.archive = clones(s.board), clones(s.archive)
	s.topics, s.starts, s.gone = slices.Clone(s.topics), s.starts.clone(), nil
	s.at, s.missed, s.taken = maps.Clone(s.at), maps.Clone(s.missed), maps.Clone(s.taken)
	for i := range s.topics {
		s.topics[i].Yours = slices.Clone(s.topics[i].Yours)
	}
	return s
}

func clones(list []Card) []Card {
	if list == nil {
		return nil
	}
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

// shown is a card as the store gives it.
func (s *state) shown(id string) (Card, error) {
	c, err := s.card(id)
	if err != nil {
		return Card{}, err
	}
	return s.derived(*c), nil
}

// derived gives a card what follows from all the cards and from where they lie.
func (s *state) derived(c Card) Card {
	c.Fresh, c.Shared, c.Personal = s.fresh(c), s.shared(c), s.at[c.ID].Personal
	return c
}

// reach says which cards a topic may have.
func (s *state) reach(t Topic) Reach {
	switch {
	case s.at[t.ID].Personal && s.at[t.ID].Shared:
		return OfShared
	case s.at[t.ID].Personal:
		return OfLocal
	case t.Project == "" && !t.Local:
		return ""
	case s.folderOfTopic(t).Shared:
		return OfShared
	case !t.Local || !s.where.asked || s.where.Forms.any() || !s.holdOf(t).isNone():
		return OfLocal
	case len(s.holders(t.ID)) == 0:
		return ""
	}
	return OfShared // it goes with this change (see release)
}

// shownTopic is a topic as the store gives it.
func (s *state) shownTopic(t Topic) Topic {
	t.Of, t.MayGo = s.reach(t), s.mayGo(t)
	return t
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
func (s *state) add(c Card) {
	if c.Machine == "" {
		c.Machine = s.machine
	}
	s.board = append(s.board, c)
}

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
		s.board = append(s.board, s.archive[i])
		s.archive = slices.Delete(s.archive, i, i+1)
	}
	return nil
}

// archiveDue moves the cards that have left Done to the archive: two weeks
// after they were closed, and at once what the Operator confirmed as a
// duplicate or as built, which tells nothing of what was done lately. That
// follows from the time of the close, so no machine writes it in a file.
func (s *state) archiveDue(now time.Time) {
	stay := s.board[:0:0]
	for _, c := range s.board {
		if c.Closed == nil || now.Before(c.leaves()) {
			stay = append(stay, c)
			continue
		}
		c.Archived = new(c.leaves())
		s.archive = append(s.archive, c)
	}
	s.board = stay
}

// leaves is when a closed card goes from Done to the archive.
func (c Card) leaves() time.Time {
	if c.Closed.How == Duplicate || c.Closed.How == Built {
		return c.Closed.At
	}
	return c.Closed.At.Add(inDone)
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

// topicFor finds the topic of that name, in any case, that a card is or may be in;
// nil when there is none. The cards that go to the other machines have their own
// topics, so a name can be there twice: the one that the card is in comes first, and
// an empty one that any card may be in comes last.
func (s *state) topicFor(c Card, name string) *Topic {
	var found *Topic
	for i := range s.topics {
		t := &s.topics[i]
		switch {
		case !strings.EqualFold(t.Name, oneLine(name)):
		case t.ID == c.Topic:
			return t
		case s.by == Agent && s.reach(*t) == "" && s.where.Forms.any() && s.folderOfTopic(*t).Shared != s.shared(c) && s.at[t.ID] != (Folder{}):
			// An empty one of the other home, which only the Operator takes to this one.
		case s.takes(*t, c) && (found == nil || s.reach(*found) == ""):
			found = t
		}
	}
	return found
}

// addTopic makes a topic for a card, with a name that no other has where the card
// may be; nil is for any card.
func (s *state) addTopic(by By, of *Card, name, about string) (*Topic, error) {
	if of != nil && s.topicFor(*of, name) != nil {
		return nil, errTopicName
	}
	s.topics = append(s.topics, Topic{ID: s.newID()})
	t := &s.topics[len(s.topics)-1]
	if of != nil { // it is compared with no topic of the other cards
		if err := s.nameTopic(by, t, name); err != nil {
			return nil, err
		}
		return t, s.editTopic(by, t, nil, &about)
	}
	return t, s.editTopic(by, t, &name, &about)
}

var errTopicName = fmt.Errorf("%w: another topic has that name", ErrInvalid)

func (s *state) editTopic(by By, t *Topic, name, about *string) error {
	if name != nil {
		for _, o := range s.topics {
			if o.ID != t.ID && strings.EqualFold(o.Name, oneLine(*name)) && s.meet(*t, o) {
				return errTopicName
			}
		}
		if err := s.nameTopic(by, t, *name); err != nil {
			return err
		}
	}
	if about == nil {
		return nil
	}
	return set(by, &t.Yours, PartAbout, &t.About, oneLine(*about))
}

func (s *state) nameTopic(by By, t *Topic, name string) error {
	if name = oneLine(name); name == "" {
		return fmt.Errorf("%w: the topic has no name", ErrInvalid)
	}
	return set(by, &t.Yours, PartName, &t.Name, name)
}

// meet says that a card may be in both topics.
func (s *state) meet(a, b Topic) bool {
	x, y := s.reach(a), s.reach(b)
	return x == "" || y == "" || x == y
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
		if cardErr != nil && topicErr != nil && part == nil && !s.taken[id] {
			return id
		}
	}
}

// lastClosed is the order of closed cards: the last closed first.
func lastClosed(a, b Card) int {
	return cmp.Or(b.closedAt().Compare(a.closedAt()), cmp.Compare(a.ID, b.ID))
}

// listed gives the Board's cards column by column: Inbox with the newest note
// first, Ready in the order in which agents start it, and Done with the last
// closed first. Equal times go by the id, so each start shows one order.
func (s state) listed() []Card {
	order := []Column{Inbox, Ready, Done}
	out := append([]Card{}, s.board...) // in JSON a list is never null
	for i := range out {
		out[i] = s.derived(out[i])
	}
	slices.SortStableFunc(out, func(a, b Card) int {
		if a.Column != b.Column {
			return cmp.Compare(slices.Index(order, a.Column), slices.Index(order, b.Column))
		}
		switch a.Column {
		case Inbox:
			return cmp.Or(b.newest().Written.Compare(a.newest().Written), cmp.Compare(a.ID, b.ID))
		case Done:
			return lastClosed(a, b)
		}
		return 0
	})
	return out
}

package cards

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Several cards as one. The Operator merges cards that are one piece of work, or
// says yes to a whole topic, which is then one Plan with its cards as the steps.
// The one card has every note of the others, so that whoever reads only notes
// misses none, and beside them the cards as they were, so that it can be undone.

// Join is how a card was made of others.
type Join string

const (
	ByMerge Join = "merge" // the Operator put cards together
	ByTopic Join = "topic" // a whole topic went to Ready
)

// Joined is what a card was made of.
type Joined struct {
	How Join `json:"how"`
	// Plan says that the work is one Plan: its steps are the cards, or for merged
	// ones what an agent makes of their words.
	Plan bool      `json:"plan,omitempty"`
	At   time.Time `json:"at"`
	// Cards are the ones it was made of, as they were then. Those of a topic
	// stand in the topic's order, the newest first.
	Cards []Card `json:"cards"`
}

func (j *Joined) clone() *Joined {
	if j == nil {
		return nil
	}
	out := *j
	out.Cards = clones(j.Cards)
	return &out
}

// IsPlan says that the work of the card is one Plan.
func (c Card) IsPlan() bool { return c.Joined != nil && c.Joined.Plan }

func (c Card) isTopic() bool { return c.Joined != nil && c.Joined.How == ByTopic }

// parts are the cards that c was made of; none for a card of its own.
func (c Card) parts() []Card {
	if c.Joined == nil {
		return nil
	}
	return c.Joined.Cards
}

// part finds a card that another one was made of, at any depth, with the card of
// the Board or the archive that holds it; nil when there is none.
func (s *state) part(id string) (part, holder *Card) {
	for _, list := range [][]Card{s.board, s.archive} {
		for i := range list {
			if p := partOf(&list[i], id); p != nil {
				return p, &list[i]
			}
		}
	}
	return nil, nil
}

func partOf(c *Card, id string) *Card {
	for i := range c.parts() {
		p := &c.Joined.Cards[i]
		if p.ID == id {
			return p
		}
		if found := partOf(p, id); found != nil {
			return found
		}
	}
	return nil
}

// notesOf are the notes of every card, the newest first.
func notesOf(list []Card) []Note {
	var out []Note
	for _, c := range list {
		out = append(out, c.Notes...)
	}
	slices.SortStableFunc(out, func(a, b Note) int { return b.Written.Compare(a.Written) })
	return out
}

// bodiesOf are the texts that no note has: of each card its body, and of one without
// a note its title too.
func bodiesOf(list []Card) string {
	var out []string
	for _, c := range list {
		if len(c.Notes) == 0 && c.Title != "" {
			out = append(out, c.Title)
		}
		if c.Body != "" {
			out = append(out, c.Body)
		}
	}
	return strings.Join(out, "\n\n")
}

// takeOff takes cards off the Board, in that order, to become part of another.
func (s *state) takeOff(ids []string) []Card {
	out := make([]Card, 0, len(ids))
	for _, id := range ids {
		out = append(out, s.board[indexOf(s.board, id)])
	}
	s.board = slices.DeleteFunc(s.board, func(c Card) bool { return slices.Contains(ids, c.ID) })
	return out
}

// merge makes one card of several. It stands where the first one stood, in
// Inbox: the yes to one of them was for that one alone.
func (s *state) merge(ids []string, asPlan bool, now time.Time) (string, error) {
	if len(ids) < 2 {
		return "", fmt.Errorf("%w: a merge takes two cards or more", ErrInvalid)
	}
	var first Card
	for i, id := range ids {
		c, err := s.open(id)
		switch {
		case err != nil:
			return "", err
		case slices.Contains(ids[:i], id):
			return "", fmt.Errorf("%w: %q is named twice", ErrInvalid, id)
		case c.Task != nil:
			return "", fmt.Errorf("%w: %q is tied to a Task", ErrInvalid, id)
		case c.isTopic():
			return "", fmt.Errorf("%w: %q is a whole topic", ErrInvalid, id)
		case i == 0:
			first = *c
		case c.Project != first.Project:
			return "", fmt.Errorf("%w: a merge stays in one Project, and these are of %s and %s", ErrInvalid, first.Project, c.Project)
		}
	}
	parts := s.takeOff(ids)
	c := Card{
		ID: s.newID(), Project: first.Project, Column: Inbox, Topic: first.Topic, Later: first.Later, Notes: notesOf(parts),
		Joined: &Joined{How: ByMerge, Plan: asPlan, At: now, Cards: parts},
	}
	if c.Body = bodiesOf(parts); len(c.Notes) == 0 { // no words of the Operator's: it has the first one's title
		c.Title = first.Title
	}
	give(&c.Yours, PartPlace, slices.Contains(first.Yours, PartPlace))
	s.add(c)
	s.moveWaits(ids, c.ID)
	return c.ID, nil
}

// topicToReady makes one card of a topic, with its cards as the steps of one
// Plan, and puts it in Ready: the Operator's yes to all of them. It belongs to
// the Project with the most cards.
func (s *state) topicToReady(id, before string, now time.Time) (string, error) {
	t, err := s.topic(id)
	if err != nil {
		return "", err
	}
	var ids []string
	for _, c := range s.listed() {
		if c.waits() && c.Topic == id && !c.Later && c.Mark == nil {
			ids = append(ids, c.ID)
		}
	}
	if len(ids) == 0 {
		return "", fmt.Errorf("%w: no card of the topic stands in Inbox", ErrInvalid)
	}
	parts := s.takeOff(ids)
	c := Card{
		ID: s.newID(), Project: mostIn(parts), Column: Ready, Approved: &now, ReadyOn: s.machine, Title: t.Name, Topic: id, Notes: notesOf(parts), Body: bodiesOf(parts),
		Joined: &Joined{How: ByTopic, Plan: true, At: now, Cards: parts},
	}
	give(&c.Yours, PartTitle, slices.Contains(t.Yours, PartName))
	s.add(c)
	s.moveWaits(ids, c.ID)
	return c.ID, s.moveBefore(c.ID, before)
}

// mostIn is the Project that the most cards are of, the first of several.
func mostIn(list []Card) string {
	count := map[string]int{}
	for _, c := range list {
		count[c.Project]++
	}
	return slices.MaxFunc(list, func(a, b Card) int { return cmp.Compare(count[a.Project], count[b.Project]) }).Project
}

// split puts the cards back that an open card was made of, as they were, in its
// place.
func (s *state) split(id string) error {
	c, err := s.open(id)
	switch {
	case err != nil:
		return err
	case c.Joined == nil:
		return fmt.Errorf("%w: it was not made of others", ErrInvalid)
	case c.Task != nil:
		return fmt.Errorf("%w: it is tied to a Task", ErrInvalid)
	}
	at := indexOf(s.board, id)
	if s.gone == nil {
		s.gone = map[string]Card{}
	}
	s.gone[id] = s.board[at]
	s.board = slices.Replace(s.board, at, at+1, clones(c.Joined.Cards)...)
	return nil
}

// splitTopics keeps the rule that a topic is one card only from Ready on: one
// that is back in Inbox is its cards again. A Task that it is tied to holds it.
func (s *state) splitTopics() {
	for _, c := range slices.Clone(s.board) {
		if c.isTopic() && c.waits() {
			_ = s.split(c.ID) // it is open and tied to nothing
		}
	}
}

// Merge makes one card of several of one Project: it has every note, and the
// topic and the place of the first one. With asPlan its work is a Plan. yes is the
// Operator's to what would go to other machines with it (see Share): the new card
// lies where its Project's cards do, also when one of the others had stayed behind.
func (s *Store) Merge(ids []string, asPlan bool, yes string) (Card, error) {
	return s.make(func(st *state) (string, error) { return st.merge(ids, asPlan, s.now()) }, yes)
}

// TopicToReady says yes to a whole topic: its cards of Inbox become one card of
// Ready, in front of the card before, or with "" at the foot. yes is as for Merge.
func (s *Store) TopicToReady(id, before, yes string) (Card, error) {
	return s.make(func(st *state) (string, error) { return st.topicToReady(id, before, s.now()) }, yes)
}

// make applies edit and gives the card that it made.
func (s *Store) make(edit func(*state) (string, error), yes string) (Card, error) {
	var id string
	now, err := s.changed(func(st *state) (err error) {
		id, err = edit(st)
		return err
	}, yes)
	if err != nil {
		return Card{}, err
	}
	return now.shown(id)
}

// Split undoes a merge or a topic's Plan before its work starts, and gives the
// cards as they were. yes is the Operator's to what would go to other machines
// with it (see Share).
func (s *Store) Split(id, yes string) ([]Card, error) {
	now, err := s.changed(func(st *state) error { return st.split(id) }, yes)
	if err != nil {
		return nil, err
	}
	return clones(now.gone[id].parts()), nil
}

// Part gives a card that another one was made of, and the id of the card of the
// Board or the archive that holds it.
func (s *Store) Part(id string) (c Card, holder string, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, h := s.state.part(id)
	if p == nil {
		return Card{}, "", false
	}
	return p.clone(), h.ID, true
}

// clearTopic takes a topic's id off a card and what it was made of.
func (c *Card) clearTopic(id string) {
	if c.Topic == id {
		c.Topic = ""
	}
	for i := range c.parts() {
		c.Joined.Cards[i].clearTopic(id)
	}
}

// holds says that the card is the one with that id, or was made of it.
func (c *Card) holds(id string) bool { return c.ID == id || partOf(c, id) != nil }

// Name is the card in one line: its title, or on a raw note the first words of
// the Operator.
func (c Card) Name() string {
	if c.Title != "" {
		return c.Title
	}
	return clip(strings.Join(strings.Fields(c.newest().Text), " "), nameLength)
}

const nameLength = 60

// clip cuts a line at a word.
func clip(line string, most int) string {
	r := []rune(line)
	if len(r) <= most {
		return line
	}
	cut := string(r[:most])
	if i := strings.LastIndex(cut, " "); i > 0 {
		cut = cut[:i]
	}
	return cut + "…"
}

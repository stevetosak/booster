package cards

import (
	"errors"
	"reflect"
	"slices"
	"testing"
	"time"
)

// clocked is a store whose clock the test moves.
func clocked(t *testing.T, dir string) (*Store, *time.Time) {
	t.Helper()
	s := open(t, dir, nil)
	now := time.Now().Round(0)
	s.now = func() time.Time { return now }
	return s, &now
}

func sorted(t *testing.T, s *Store, so Sorting) []error {
	t.Helper()
	refused, err := s.Sort(so)
	if err != nil {
		t.Fatal(err)
	}
	return refused
}

func topicNames(s *Store) []string {
	out := []string{}
	for _, t := range s.Topics() {
		out = append(out, t.Name)
	}
	return out
}

// topicOf is the name of a card's topic.
func topicOf(t *testing.T, s *Store, id string) string {
	t.Helper()
	c := must(t)(s.Get(id))
	for _, topic := range s.Topics() {
		if topic.ID == c.Topic {
			return topic.Name
		}
	}
	return ""
}

// TestWhatIsFresh: a card is new until a sort read it, also in the next core; a
// note written while the sort runs is for the next one.
func TestWhatIsFresh(t *testing.T) {
	s, now := clocked(t, t.TempDir())
	if n, _, at := s.Fresh(); n != 0 || !at.IsZero() {
		t.Fatalf("a store with no card: %d new, sorted %v", n, at)
	}
	first := add(t, s, "the gate sticks")
	ready := add(t, s, "paint the pier")
	must(t)(s.Place(ready.ID, Place{Column: new(Ready)}))
	r := s.Read() // in the same moment as the note, which it has
	if !slices.Equal(ids(r.Fresh), []string{first.ID}) || !slices.Equal(ids(r.Others), []string{ready.ID}) {
		t.Fatalf("read %v new and %v others", ids(r.Fresh), ids(r.Others))
	}
	*now = now.Add(time.Second)
	during := add(t, s, "a bell for fog")
	sorted(t, s, Sorting{At: r.At})
	for name, s := range map[string]*Store{"this core": s, "the next core": again(t, s)} {
		if n, newest, at := s.Fresh(); n != 1 || !newest.Equal(during.Notes[0].Written) || !at.Equal(r.At) {
			t.Errorf("%s: %d new, the newest of %v, sorted %v", name, n, newest, at)
		}
		if r := s.Read(); !slices.Equal(ids(r.Fresh), []string{during.ID}) {
			t.Errorf("%s: the next sort reads %v", name, ids(r.Fresh))
		}
	}
}

// TestSortFillsWhatIsEmpty: a sort gives words and a place to the cards that
// have none, in one change, and nothing that the Operator gave is another.
func TestSortFillsWhatIsEmpty(t *testing.T) {
	s, _ := newStore(t)
	raw, second := add(t, s, "mail says the wrong date"), add(t, s, "mail has no pier number")
	named := must(t)(s.Add(Draft{Project: "harbor", Title: "My own title", Text: "the bell"}))
	placed := add(t, s, "leave me alone")
	must(t)(s.Place(placed.ID, Place{Topic: new("")}))
	mail, err := s.AddTopic(Operator, "Mail", "what guests get")
	if err != nil {
		t.Fatal(err)
	}
	var changes int
	s.onChange = func() { changes++ }
	refused := sorted(t, s, Sorting{At: s.now(), About: map[string]string{"Mail": "other words", "Nowhere": "x"}, Cards: []Found{
		{Card: raw.ID, Title: " The date\nin the mail ", Goal: "It is right", DoneWhen: "A guest sees it", Topic: "mail"},
		{Card: second.ID, Title: "The pier in the mail", Topic: "Mail"},
		{Card: named.ID, Title: "An agent's title", Goal: "It rings", Later: true},
		{Card: placed.ID, Title: "Alone", Topic: "Mail", Later: true},
	}})
	if len(refused) != 0 || changes != 1 {
		t.Errorf("refused %v, in %d changes", refused, changes)
	}
	if c := must(t)(s.Get(raw.ID)); c.Title != "The date in the mail" || c.Goal != "It is right" || c.DoneWhen != "A guest sees it" || c.Topic != mail.ID || c.Column != Inbox || len(c.Yours) != 0 || c.Notes[0].Text != "mail says the wrong date" {
		t.Errorf("a raw card: %+v", c)
	}
	if c := must(t)(s.Get(named.ID)); c.Title != "My own title" || c.Goal != "It rings" || !c.Later {
		t.Errorf("a card with a title of the Operator's: %+v", c)
	}
	if c := must(t)(s.Get(placed.ID)); c.Title != "Alone" || c.Topic != "" || c.Later {
		t.Errorf("a card that the Operator placed alone: %+v", c)
	}
	if got := s.Topics(); len(got) != 1 || got[0].About != "what guests get" {
		t.Errorf("the topics: %+v", got)
	}

	// The same cards again: what they have stays.
	sorted(t, s, Sorting{At: s.now(), Cards: []Found{{Card: raw.ID, Title: "Other", Goal: "Other", DoneWhen: "Other", Topic: "Other", Later: true}, {Card: second.ID, Topic: "Other"}}})
	if c := must(t)(s.Get(raw.ID)); c.Title != "The date in the mail" || c.Goal != "It is right" || c.Topic != mail.ID || c.Later {
		t.Errorf("after a second sort: %+v", c)
	}
}

// TestSortRefusesOneByOne: what cannot be leaves its own card as it was and
// stops nothing else.
func TestSortRefusesOneByOne(t *testing.T) {
	s, _ := newStore(t)
	a, b, gone, ready, begun := add(t, s, "a"), add(t, s, "b"), add(t, s, "gone"), add(t, s, "ready"), add(t, s, "begun")
	at := s.now()
	must(t)(s.Close(gone.ID, Closing{}))
	must(t)(s.Place(ready.ID, Place{Column: new(Ready)}))
	must(t)(s.Link(begun.ID, Links{Task: &Task{Project: "harbor", ID: "feat-gate"}}))
	before := []Card{must(t)(s.Get(gone.ID)), must(t)(s.Get(ready.ID)), must(t)(s.Get(begun.ID))}
	refused := sorted(t, s, Sorting{At: at, Cards: []Found{
		{Card: "nope", Title: "x"},
		{Card: gone.ID, Title: "x"},
		{Card: ready.ID, Title: "x", Mark: &Mark{Kind: Built, Reason: "r", Proof: "p"}},
		{Card: begun.ID, Title: "x", Topic: "x", Later: true},
		{Card: a.ID, Title: "A", Mark: &Mark{Kind: Duplicate, Of: "nope", Reason: "r"}},
		{Card: b.ID, Title: "B", Mark: &Mark{Kind: Built, Reason: "it does", Proof: "PR #4"}},
	}})
	if len(refused) != 6 || !errors.Is(refused[0], ErrNotFound) || !errors.Is(refused[1], errLeftInbox) {
		t.Errorf("refused %v", refused)
	}
	if after := []Card{must(t)(s.Get(gone.ID)), must(t)(s.Get(ready.ID)), must(t)(s.Get(begun.ID))}; !reflect.DeepEqual(after, before) {
		t.Errorf("cards that left Inbox changed: %+v", after)
	}
	if c := must(t)(s.Get(a.ID)); c.Title != "A" || c.Mark != nil {
		t.Errorf("a card whose mark is refused: %+v", c)
	}
	if c := must(t)(s.Get(b.ID)); c.Title != "B" || c.Mark == nil || c.Mark.Proof != "PR #4" || c.Column != Inbox {
		t.Errorf("a marked card: %+v", c)
	}
}

// TestSortMarksOnlyWhatMayGo: the Operator may confirm every mark at once, so
// one card of those that say the same stays, and a mark they refused does not
// come back.
func TestSortMarksOnlyWhatMayGo(t *testing.T) {
	s, _ := newStore(t)
	a, b, c, d := add(t, s, "a"), add(t, s, "b"), add(t, s, "c"), add(t, s, "d")
	twin := func(card, of string) Found {
		return Found{Card: card, Mark: &Mark{Kind: Duplicate, Of: of, Reason: "the same"}}
	}
	if refused := sorted(t, s, Sorting{At: s.now(), Cards: []Found{twin(b.ID, a.ID), twin(a.ID, b.ID), twin(a.ID, d.ID), twin(c.ID, b.ID)}}); len(refused) != 3 {
		t.Errorf("refused %v", refused)
	}
	for id, want := range map[string]bool{a.ID: false, b.ID: true, c.ID: false} {
		if got := must(t)(s.Get(id)).Mark != nil; got != want {
			t.Errorf("the card %s is marked: %v", id, got)
		}
	}
	must(t)(s.RefuseMark(b.ID))
	if refused := sorted(t, s, Sorting{At: s.now(), Cards: []Found{twin(b.ID, a.ID)}}); len(refused) != 1 || !errors.Is(refused[0], ErrYours) {
		t.Errorf("a mark that the Operator refused: %v", refused)
	}
}

// TestANewTopicNeedsTwoCards: a topic of one card takes no less room in Inbox
// than the card, so the card stands alone until another one comes.
func TestANewTopicNeedsTwoCards(t *testing.T) {
	s, _ := newStore(t)
	one, two, old := add(t, s, "one"), add(t, s, "two"), add(t, s, "old")
	if refused := sorted(t, s, Sorting{At: s.now(), About: map[string]string{"Mail": "of guests", "Fog": "bells"}, Cards: []Found{
		{Card: one.ID, Topic: "Mail"}, {Card: two.ID, Topic: "mail"}, {Card: old.ID, Topic: "Fog", Title: "Old"},
	}}); len(refused) != 0 {
		t.Errorf("refused %v", refused)
	}
	if got := topicNames(s); !slices.Equal(got, []string{"Mail"}) || s.Topics()[0].About != "of guests" {
		t.Errorf("the topics: %+v", s.Topics())
	}
	if topicOf(t, s, one.ID) != "Mail" || topicOf(t, s, two.ID) != "Mail" || must(t)(s.Get(old.ID)).Topic != "" || must(t)(s.Get(old.ID)).Title != "Old" {
		t.Errorf("the cards: %+v", s.List())
	}
	if !must(t)(s.Get(old.ID)).Alone() || must(t)(s.Get(one.ID)).Alone() {
		t.Error("Alone does not say which card is in no topic")
	}

	// A later card about the same makes the topic, and the old one joins it.
	late := add(t, s, "late")
	sorted(t, s, Sorting{At: s.now(), About: map[string]string{"Mail": "of owners"}, Cards: []Found{{Card: late.ID, Topic: "Fog"}, {Card: old.ID, Topic: "Fog"}}})
	if topicOf(t, s, late.ID) != "Fog" || topicOf(t, s, old.ID) != "Fog" || s.Topics()[0].About != "of owners" {
		t.Errorf("the topics: %+v", s.Topics())
	}

	// A card that goes to Later or is marked does not show in its topic.
	x, y := add(t, s, "x"), add(t, s, "y")
	sorted(t, s, Sorting{At: s.now(), Cards: []Found{{Card: x.ID, Topic: "Boats"}, {Card: y.ID, Topic: "Boats", Later: true}}})
	if got := topicNames(s); !slices.Equal(got, []string{"Mail", "Fog"}) || !must(t)(s.Get(y.ID)).Later {
		t.Errorf("the topics: %v", got)
	}
}

// TestASortThatIsNotSaved: the disk and the store agree, and the cards are
// still new.
func TestASortThatIsNotSaved(t *testing.T) {
	s, _ := newStore(t)
	c := add(t, s, "a")
	s.disk.write = func(string, any) error { return errors.New("the disk is full") }
	if _, err := s.Sort(Sorting{At: s.now(), Cards: []Found{{Card: c.ID, Title: "A"}}}); err == nil {
		t.Fatal("a write that failed gives no error")
	}
	if n, _, at := s.Fresh(); n != 1 || !at.IsZero() || must(t)(s.Get(c.ID)).Title != "" {
		t.Errorf("%d new, sorted %v, %+v", n, at, must(t)(s.Get(c.ID)))
	}
}

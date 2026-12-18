package cards

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
)

// texts are the notes of a card, in its order.
func texts(c Card) []string {
	out := []string{}
	for _, n := range c.Notes {
		out = append(out, n.Text)
	}
	return out
}

// snapshot is every open card by its id, to compare one state with another.
func snapshot(s *Store) map[string]Card {
	out := map[string]Card{}
	for _, c := range s.List() {
		out[c.ID] = c.clone()
	}
	return out
}

// sameCards compares cards as they are in JSON, where a time has no clock of the
// process.
func sameCards(t *testing.T, when string, got, want map[string]Card) {
	t.Helper()
	if g, w := asJSON(t, got), asJSON(t, want); g != w {
		t.Errorf("%s:\n got %s\nwant %s", when, g, w)
	}
}

// threeCards are a raw one, a shaped one with the Operator's title, and one in
// Ready, of which the first two have a topic.
func threeCards(t *testing.T) (*Store, []string) {
	t.Helper()
	s, _ := newStore(t)
	must := must(t)
	a := add(t, s, "first words")
	b, err := s.Add(Draft{Project: "harbor", Title: "The second", Text: "second words", Context: "the Board"})
	if err != nil {
		t.Fatal(err)
	}
	c := add(t, s, "third words")
	must(s.Shape(a.ID, Shape{TopicName: new("Gates"), Later: new(true)}))
	must(s.Shape(b.ID, Shape{Goal: new("g"), DoneWhen: new("d"), TopicName: new("Gates")}))
	must(s.Place(c.ID, Place{Column: new(Ready)}))
	return s, []string{a.ID, b.ID, c.ID}
}

func TestMergeAndItsUndo(t *testing.T) {
	s, list := threeCards(t)
	before := snapshot(s)
	topic := s.Topics()[0].ID

	m, err := s.Merge([]string{list[0], list[2], list[1]}, false, "")
	if err != nil {
		t.Fatal(err)
	}
	if got := texts(m); !slices.Equal(got, []string{"third words", "second words", "first words"}) {
		t.Errorf("the notes, newest first: %q", got)
	}
	if m.Column != Inbox || m.Project != "harbor" || m.Title != "" || m.Topic != topic || !m.Later || m.IsPlan() || m.Joined.How != ByMerge || len(m.Joined.Cards) != 3 || m.Notes[1].Context != "the Board" {
		t.Errorf("the card: %+v", m)
	}
	if got := ids(s.List()); !slices.Equal(got, []string{m.ID}) {
		t.Errorf("the Board has %v", got)
	}
	if p, holder, ok := s.Part(list[1]); !ok || holder != m.ID || p.Title != "The second" {
		t.Errorf("a part: %+v in %s, %v", p, holder, ok)
	}
	if _, err := s.Edit(m.ID, Edit{Text: new("other words")}); !errors.Is(err, ErrInvalid) {
		t.Errorf("the words of several notes were changed: %v", err)
	}

	next := again(t, s)
	sameCards(t, "after a restart", snapshot(next), map[string]Card{m.ID: m})
	parts, err := next.Split(m.ID, "")
	if err != nil || len(parts) != 3 {
		t.Fatalf("split: %v, %v", ids(parts), err)
	}
	sameCards(t, "undone", snapshot(next), before)
	sameCards(t, "undone, after a restart", snapshot(again(t, next)), before)
	if _, err := next.Split(list[0], ""); !errors.Is(err, ErrInvalid) {
		t.Errorf("split of a card of its own: %v", err)
	}
	if _, err := next.Split(m.ID, ""); !errors.Is(err, ErrNotFound) {
		t.Errorf("a second undo: %v", err)
	}
}

// TestAMergeOfMerges is undone one step at a time.
func TestAMergeOfMerges(t *testing.T) {
	s, list := threeCards(t)
	before := snapshot(s)
	one, err := s.Merge(list[:2], false, "")
	if err != nil {
		t.Fatal(err)
	}
	between := snapshot(s)
	all, err := s.Merge([]string{list[2], one.ID}, true, "")
	if err != nil || !all.IsPlan() || len(all.Notes) != 3 {
		t.Fatalf("%+v, %v", all, err)
	}
	if _, holder, ok := s.Part(list[0]); !ok || holder != all.ID {
		t.Errorf("a part of a part is in %q, %v", holder, ok)
	}
	if _, err := s.Split(all.ID, ""); err != nil {
		t.Fatal(err)
	}
	sameCards(t, "one step back", snapshot(s), between)
	if _, err := s.Split(one.ID, ""); err != nil {
		t.Fatal(err)
	}
	sameCards(t, "both steps back", snapshot(s), before)
}

func TestWhatAMergeRefuses(t *testing.T) {
	s, list := threeCards(t)
	must := must(t)
	other, err := s.Add(Draft{Project: "ledger", Text: "elsewhere"})
	if err != nil {
		t.Fatal(err)
	}
	closed, tied := add(t, s, "closed"), add(t, s, "tied")
	must(s.Close(closed.ID, Closing{}))
	must(s.Link(tied.ID, Links{Task: &Task{ID: "t"}}))
	before := snapshot(s)
	for name, c := range map[string]struct {
		ids  []string
		want error
	}{
		"one":          {list[:1], ErrInvalid},
		"none":         {nil, ErrInvalid},
		"one twice":    {[]string{list[0], list[0]}, ErrInvalid},
		"two Projects": {[]string{list[0], other.ID}, ErrInvalid},
		"a closed one": {[]string{list[0], closed.ID}, ErrClosed},
		"one in work":  {[]string{list[0], tied.ID}, ErrInvalid},
		"one unknown":  {[]string{list[0], "gone"}, ErrNotFound},
	} {
		if _, err := s.Merge(c.ids, false, ""); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
	}
	sameCards(t, "after the refusals", snapshot(s), before)
}

// aTopic is the topic Gates with three cards of two Projects in Inbox, beside
// one for later, one that is marked and one of no topic.
func aTopic(t *testing.T) (s *Store, topic string, inIt []string) {
	t.Helper()
	s, _ = newStore(t)
	must := must(t)
	for i, project := range []string{"ledger", "harbor", "harbor", "harbor", "harbor"} {
		c, err := s.Add(Draft{Project: project, Text: fmt.Sprintf("words %d", i)})
		if err != nil {
			t.Fatal(err)
		}
		sh := Shape{TopicName: new("Gates")}
		switch i {
		case 3:
			sh.Later = new(true)
		case 4:
			sh.Mark = &Mark{Kind: Built, Reason: "r", Proof: "p"}
		default:
			inIt = append(inIt, c.ID)
		}
		must(s.Shape(c.ID, sh))
	}
	add(t, s, "alone")
	return s, s.Topics()[0].ID, inIt
}

func TestATopicIsOnePlan(t *testing.T) {
	s, topic, inIt := aTopic(t)
	first := add(t, s, "in Ready already")
	must(t)(s.Place(first.ID, Place{Column: new(Ready)}))
	before := snapshot(s)

	p, err := s.TopicToReady(topic, first.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if p.Column != Ready || p.Approved == nil || p.Title != "Gates" || len(p.Yours) != 0 || p.Project != "harbor" || !p.IsPlan() || p.Joined.How != ByTopic || p.Topic != topic {
		t.Errorf("the Plan's card: %+v", p)
	}
	slices.Reverse(inIt) // a topic stands with the newest first
	if got := ids(p.Joined.Cards); !slices.Equal(got, inIt) {
		t.Errorf("its steps %v, want %v", got, inIt)
	}
	if got := texts(p); !slices.Equal(got, []string{"words 2", "words 1", "words 0"}) {
		t.Errorf("its notes %q", got)
	}
	ready := slices.DeleteFunc(s.List(), func(c Card) bool { return c.Column != Ready })
	if got := ids(ready); !slices.Equal(got, []string{p.ID, first.ID}) {
		t.Errorf("Ready has %v", got)
	}
	if _, err := s.TopicToReady(topic, "", ""); !errors.Is(err, ErrInvalid) {
		t.Errorf("a topic with no card in Inbox: %v", err)
	}
	if _, err := s.TopicToReady("gone", "", ""); !errors.Is(err, ErrNoTopic) {
		t.Errorf("no such topic: %v", err)
	}
	for name, place := range map[string]Place{"a topic": {Topic: new("")}, "later": {Later: new(true)}} {
		if _, err := s.Place(p.ID, place); !errors.Is(err, ErrInvalid) {
			t.Errorf("a place in %s: %v", name, err)
		}
	}
	if _, err := s.Merge([]string{p.ID, first.ID}, false, ""); !errors.Is(err, ErrInvalid) {
		t.Errorf("a merge with a whole topic: %v", err)
	}

	back, err := again(t, s).Place(p.ID, Place{Column: new(Inbox)})
	if err != nil || back.ID != p.ID || back.Column != Inbox || len(back.Joined.Cards) != 3 {
		t.Errorf("the answer of back to Inbox: %+v, %v", back, err)
	}
	sameCards(t, "back in Inbox", snapshot(again(t, s)), before)
}

func TestTheNameOfATopicThatIsTheOperators(t *testing.T) {
	s, topic, _ := aTopic(t)
	if _, err := s.EditTopic(Operator, topic, new("The gates"), nil); err != nil {
		t.Fatal(err)
	}
	p, err := s.TopicToReady(topic, "", "")
	if err != nil || p.Title != "The gates" || !slices.Equal(p.Yours, []Part{PartTitle}) {
		t.Errorf("%+v, %v", p, err)
	}
}

// TestATopicsCardToTheArchiveAndBack keeps every note, and is the topic again
// only where no Task holds it.
func TestATopicsCardToTheArchiveAndBack(t *testing.T) {
	for _, tied := range []bool{false, true} {
		s, topic, inIt := aTopic(t)
		p, err := s.TopicToReady(topic, "", "")
		if err != nil {
			t.Fatal(err)
		}
		if tied {
			must(t)(s.Link(p.ID, Links{Task: &Task{ID: "plan-gates"}}))
			must(t)(s.Accept(p.ID, Result{Verdict: "holds"}))
		} else {
			must(t)(s.Close(p.ID, Closing{}))
		}
		later(s, inDone+time.Hour)
		if err := s.change(Operator, func(*state) error { return nil }); err != nil {
			t.Fatal(err)
		}
		s = again(t, s)
		old := s.Archive()
		if len(old) != 1 || old[0].ID != p.ID || len(old[0].Notes) != 3 || len(old[0].Joined.Cards) != 3 {
			t.Fatalf("the archive: %+v", old)
		}
		if err := s.DeleteTopic(topic); err != nil {
			t.Fatal(err)
		}
		back, err := s.PutBack(p.ID, Back{})
		if err != nil || back.ID != p.ID {
			t.Fatalf("put back: %+v, %v", back, err)
		}
		_, gone := s.Get(p.ID)
		one, oneErr := s.Get(inIt[0])
		if tied {
			if gone != nil || oneErr == nil {
				t.Errorf("tied to a Task, the card is %v and its first part %v", gone, oneErr)
			}
			// With the link gone it is what it stands for in Inbox.
			must(t)(s.Link(p.ID, Links{Task: &Task{}}))
			one, oneErr = s.Get(inIt[0])
		} else if gone == nil {
			t.Error("a topic stands in Inbox as one card")
		}
		if oneErr != nil || one.Column != Inbox || one.Topic != "" {
			t.Errorf("tied %v: the first part is %+v, %v", tied, one, oneErr)
		}
	}
}

// TestADeletedCardTakesItsPartsAlong, and a mark that names one of them says
// nothing any more.
func TestADeletedCardTakesItsPartsAlong(t *testing.T) {
	s, list := threeCards(t)
	twin := add(t, s, "second words again")
	must(t)(s.Shape(twin.ID, Shape{Mark: &Mark{Kind: Duplicate, Of: list[1], Reason: "the same"}}))
	m, err := s.Merge(list, false, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(m.ID); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Get(twin.ID); c.Mark != nil {
		t.Errorf("marked as the same as a card that is gone: %+v", c.Mark)
	}
	if files := filesIn(t, s.disk.own().Dir); len(files) != 2 || strings.Contains(fmt.Sprint(files), "first words") {
		t.Errorf("the files still have them: %v", files)
	}
}

// TestAStopBetweenTheWritesOfAMerge: whatever write is the last one, the next
// start has each note once, and the merge or its undo is whole or not there.
func TestAStopBetweenTheWritesOfAMerge(t *testing.T) {
	for name, do := range map[string]func(s *Store, ids []string) error{
		"merge": func(s *Store, ids []string) error { _, err := s.Merge(ids, false, ""); return err },
		"undo": func(s *Store, _ []string) error {
			_, err := s.Split(s.List()[0].ID, "")
			return err
		},
		"delete": func(s *Store, _ []string) error { return s.Delete(s.List()[0].ID) },
	} {
		for writes := range 4 {
			s, list := threeCards(t)
			if name != "merge" {
				if _, err := s.Merge(list, false, ""); err != nil {
					t.Fatal(err)
				}
			}
			failAfter(s, writes)
			err := do(s, list)
			now, next := snapshot(s), again(t, s)
			sameCards(t, fmt.Sprintf("%s, stopped after %d writes (%v)", name, writes, err), snapshot(next), now)
			notes := 0
			for _, c := range next.List() {
				notes += len(c.Notes)
			}
			if want := 3; notes != want && (name != "delete" || notes != 0) {
				t.Errorf("%s, stopped after %d writes: %d notes", name, writes, notes)
			}
			// The disk takes writes again: the next change makes the files right.
			s.disk.put = jsonfile.PutBytesDurable
			add(t, s, "one more")
			sameCards(t, name+", then another change", snapshot(again(t, s)), snapshot(s))
		}
	}
}

// TestAMergedCardIsNewToTheSort: no agent has read its notes as one.
func TestAMergedCardIsNewToTheSort(t *testing.T) {
	s, list := threeCards(t)
	if _, err := s.Sort(Sorting{At: time.Now()}); err != nil {
		t.Fatal(err)
	}
	if n := s.News(); n.Own != 0 || n.All != 0 {
		t.Fatalf("%+v after a sort", n)
	}
	m, err := s.Merge(list[:2], false, "")
	if err != nil {
		t.Fatal(err)
	}
	if n := s.News(); n.Own != 1 || !n.Newest.Equal(m.Joined.At) {
		t.Errorf("after a merge: %+v", n)
	}
}

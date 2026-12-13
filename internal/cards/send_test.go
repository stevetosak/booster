package cards

import (
	"errors"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func toSession(id string) func([]Card) (Session, error) {
	return func([]Card) (Session, error) { return Session{ID: id, Title: "harbor"}, nil }
}

func TestACardIsSentOnlyWhenItArrives(t *testing.T) {
	s, _ := newStore(t)
	c := add(t, s, "an idea")
	if _, err := s.Place(c.ID, Place{Column: new(Ready)}); err != nil {
		t.Fatal(err)
	}
	refused := errors.New("the program did not turn on bracketed paste")
	if _, err := s.Send([]string{c.ID}, func([]Card) (Session, error) { return Session{}, refused }); !errors.Is(err, refused) {
		t.Fatalf("Send = %v, want the delivery's error", err)
	}
	if got := s.List()[0]; got.Closed != nil || got.Column != Ready {
		t.Fatalf("a card whose delivery failed: %+v", got)
	}
	sent, err := s.Send([]string{c.ID}, toSession("66d9afb5"))
	if err != nil || len(sent) != 1 || sent[0].Closed == nil || sent[0].Closed.Session.ID != "66d9afb5" || sent[0].Column != Done {
		t.Fatalf("Send = %+v, %v", sent, err)
	}
	if got := again(t, s).List()[0].Closed; got == nil || got.How != Sent || got.Session == nil || *got.Session != (Session{ID: "66d9afb5", Title: "harbor"}) {
		t.Errorf("after a restart the card is not sent: %+v", got)
	}
	called := false
	if _, err := s.Send([]string{c.ID}, func([]Card) (Session, error) { called = true; return Session{}, nil }); !errors.Is(err, ErrClosed) || called {
		t.Errorf("a second Send = %v, delivered %v", err, called)
	}
	if _, err := s.PutBack(c.ID, Back{}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Send([]string{c.ID}, toSession("s")); err != nil {
		t.Errorf("Send of a card that was put back = %v", err)
	}
}

// TestSeveralCardsGoOutTogether: one delivery gets them in the order asked for,
// and all are closed after it, in one write, or none.
func TestSeveralCardsGoOutTogether(t *testing.T) {
	s, changes := newStore(t)
	var all []string
	for _, text := range []string{"one", "two", "three", "not picked"} {
		all = append(all, add(t, s, text).ID)
	}
	picked := []string{all[2], all[0], all[1]}
	closed := func() (texts []string) {
		for _, c := range again(t, s).List() {
			if c.Closed != nil {
				texts = append(texts, c.text())
			}
		}
		slices.Sort(texts)
		return texts
	}
	failed := errors.New("the session ended")
	if _, err := s.Send(picked, func([]Card) (Session, error) { return Session{}, failed }); !errors.Is(err, failed) || closed() != nil {
		t.Fatalf("a failed delivery = %v, closed: %v", err, closed())
	}
	before := changes.Load()
	var got []string
	sent, err := s.Send(picked, func(list []Card) (Session, error) {
		for _, c := range list {
			got = append(got, c.text())
		}
		return Session{ID: "s1"}, nil
	})
	if err != nil || !slices.Equal(ids(sent), picked) || !slices.Equal(got, []string{"three", "one", "two"}) {
		t.Fatalf("Send = %+v, %v; delivered %v", sent, err, got)
	}
	if !slices.Equal(closed(), []string{"one", "three", "two"}) || changes.Load() != before+1 {
		t.Errorf("closed: %v in %d writes, want the three in one", closed(), changes.Load()-before)
	}
}

// TestOneCardThatCannotGoKeepsTheOthers: a card that was closed or deleted since
// the pick refuses the whole send before anything is delivered.
func TestOneCardThatCannotGoKeepsTheOthers(t *testing.T) {
	for _, c := range []struct {
		name string
		do   func(s *Store, id string) error
		want error
	}{
		{"sent", func(s *Store, id string) error { _, err := s.Send([]string{id}, toSession("other")); return err }, ErrClosed},
		{"done", func(s *Store, id string) error { _, err := s.Close(id, Closing{}); return err }, ErrClosed},
		{"deleted", (*Store).Delete, ErrNotFound},
	} {
		s, _ := newStore(t)
		open, gone := add(t, s, "still open"), add(t, s, "private words")
		if err := c.do(s, gone.ID); err != nil {
			t.Fatal(err)
		}
		delivered := false
		_, err := s.Send([]string{open.ID, gone.ID}, func([]Card) (Session, error) { delivered = true; return Session{}, nil })
		if kept, _ := s.Get(open.ID); !errors.Is(err, c.want) || delivered || kept.Closed != nil {
			t.Errorf("%s: Send = %v, delivered %v, the open one: %+v", c.name, err, delivered, kept)
		}
		if err == nil || !strings.HasPrefix(err.Error(), "none of the 2 cards went out") || strings.Contains(err.Error(), "private") {
			t.Errorf("%s: the message is %q", c.name, err)
		}
	}
	s, _ := newStore(t)
	c := add(t, s, "an idea")
	for _, ids := range [][]string{nil, {c.ID, c.ID}} {
		if _, err := s.Send(ids, toSession("s")); !errors.Is(err, ErrInvalid) {
			t.Errorf("Send(%v) = %v, want ErrInvalid", ids, err)
		}
	}
}

func TestACardGoesOutOnce(t *testing.T) {
	s, _ := newStore(t)
	c := add(t, s, "an idea")
	var deliveries atomic.Int32
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			_, _ = s.Send([]string{c.ID}, func([]Card) (Session, error) {
				deliveries.Add(1)
				time.Sleep(5 * time.Millisecond)
				return Session{ID: "s"}, nil
			})
		})
	}
	wg.Wait()
	if deliveries.Load() != 1 {
		t.Errorf("delivered %d times, want 1", deliveries.Load())
	}
}

func TestPrompt(t *testing.T) {
	card := func(project, context, text string) Card {
		return Card{Project: project, Notes: []Note{{Text: text, Context: context}}}
	}
	c := card("booster", `the session "booster" (Claude Code, ~/Projects/Active/booster)`, "- tab titles get cut")
	want := "The Operator's note, written in booster while the window showed the session \"booster\" (Claude Code, ~/Projects/Active/booster):\n\n- tab titles get cut"
	if got := Prompt(c); got != want {
		t.Errorf("Prompt = %q", got)
	}
	c.Notes[0].Context = ""
	if got := Prompt(c); !strings.HasPrefix(got, "The Operator's note, written in booster:\n\n") {
		t.Errorf("Prompt without a context = %q", got)
	}
	c.Title = c.text() // it was written as a title alone
	if got := Prompt(c); strings.Contains(got, "Title") {
		t.Errorf("Prompt says a title twice: %q", got)
	}

	shaped := card("kalfa", "", "count the Sections")
	shaped.Title, shaped.Goal, shaped.DoneWhen = "A count of the Sections", "The list says how many", "It shows 3 for a Task with 3"
	want = `The Operator's 2 notes, written in booster.

Note 1 of 2, for the Project booster, written while the window showed the Board:

- tab titles get cut
- and wrap

Note 2 of 2, for the Project kalfa, written:

count the Sections

Its card on booster's Board says:
Title: A count of the Sections
Goal: The list says how many
Done when: It shows 3 for a Task with 3`
	if got := Prompt(card("booster", "the Board", "- tab titles get cut\n- and wrap"), shaped); got != want {
		t.Errorf("Prompt of two = %q", got)
	}
}

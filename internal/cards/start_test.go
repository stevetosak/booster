package cards

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

func asJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// ready is a new card that stands in Ready.
func ready(t *testing.T, s *Store, text string) Card {
	t.Helper()
	return must(t)(s.Place(add(t, s, text).ID, Place{Column: new(Ready)}))
}

func given(s *Store, id string) (Given, bool) {
	_, starts := s.Board()
	g, ok := starts.Given[id]
	return g, ok
}

func TestACardIsGivenOnce(t *testing.T) {
	s, _ := newStore(t)
	c := ready(t, s, "open the gate")
	g, err := s.Give(c.ID, *c.Approved, Session{ID: "m1"})
	if err != nil || g.State != Sending || g.Project != "harbor" || !g.For(c) {
		t.Fatalf("give: %+v, %v", g, err)
	}
	if _, err := s.Give(c.ID, *c.Approved, Session{ID: "m2"}); !errors.Is(err, ErrOnItsWay) {
		t.Errorf("a second time: %v", err)
	}
	if _, _, err := s.GiveAgain(c.ID); !errors.Is(err, ErrOnItsWay) {
		t.Errorf("again while it is on its way: %v", err)
	}
	if err := s.Came(c.ID, g, Queued); err != nil {
		t.Fatal(err)
	}
	s = again(t, s)
	if now, ok := given(s, c.ID); !ok || now.State != Queued || !now.same(g) {
		t.Errorf("after a restart: %+v, %v", now, ok)
	}
	if err := s.Came(c.ID, Given{Session: Session{ID: "m1"}, At: g.At.Add(1)}, Taken); err != nil {
		t.Fatal(err)
	}
	if now, _ := given(s, c.ID); now.State != Queued {
		t.Error("another prompt's news changed it")
	}
	if err := s.Came(c.ID, g, Taken); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Give(c.ID, *c.Approved, Session{ID: "m2"}); !errors.Is(err, ErrOnItsWay) {
		t.Errorf("once the agent has it: %v", err)
	}
	if _, _, err := s.GiveAgain(c.ID); err != nil {
		t.Errorf("again by the Operator: %v", err)
	}
	if _, ok := given(s, c.ID); ok {
		t.Error("it is still given")
	}
}

// TestAYesIsForOneMove: a card that came back to Ready has another yes, and the
// prompt of the one before is not for it.
func TestAYesIsForOneMove(t *testing.T) {
	s, _ := newStore(t)
	c := ready(t, s, "open the gate")
	g, err := s.Give(c.ID, *c.Approved, Session{ID: "m1"})
	if err != nil {
		t.Fatal(err)
	}
	back := must(t)(s.Place(c.ID, Place{Column: new(Inbox)}))
	if g.For(back) {
		t.Error("a card of Inbox has the prompt")
	}
	if _, ok := given(s, c.ID); !ok {
		t.Error("the prompt is forgotten before the session was told")
	}
	if _, err := s.Give(c.ID, *c.Approved, Session{ID: "m1"}); !errors.Is(err, ErrNotReady) {
		t.Errorf("give with no yes: %v", err)
	}
	later(s, time.Second)
	yes := must(t)(s.Place(c.ID, Place{Column: new(Ready)}))
	if g.For(yes) {
		t.Error("the old prompt counts for the new yes")
	}
	if err := s.Ungive(c.ID, g); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Give(c.ID, *c.Approved, Session{ID: "m1"}); !errors.Is(err, ErrNotReady) {
		t.Errorf("give for the yes before: %v", err)
	}
	if _, err := s.Give(c.ID, *yes.Approved, Session{ID: "m1"}); err != nil {
		t.Error(err)
	}
	moved := must(t)(s.Edit(c.ID, Edit{Project: new("ledger")}))
	if now, _ := given(s, c.ID); now.For(moved) {
		t.Error("the prompt counts for another Project")
	}
}

func TestALinkSaysThatTheYesWasUsed(t *testing.T) {
	s, _ := newStore(t)
	c := ready(t, s, "open the gate")
	g, err := s.Give(c.ID, *c.Approved, Session{ID: "m1"})
	if err != nil {
		t.Fatal(err)
	}
	must(t)(s.Link(c.ID, Links{Task: &Task{ID: "feat-gate"}}))
	if now, _ := given(s, c.ID); !now.Begun || !now.same(g) {
		t.Errorf("%+v", now)
	}
	if _, _, err := s.GiveAgain(c.ID); !errors.Is(err, ErrNotReady) {
		t.Errorf("given again in work: %v", err)
	}
	must(t)(s.Link(c.ID, Links{Task: &Task{}}))
	if now, ok := given(s, c.ID); !ok || now.Begun {
		t.Errorf("with the link gone: %+v, %v", now, ok)
	}
}

func TestACardWaitsForAnother(t *testing.T) {
	s, _ := newStore(t)
	a, b, c := ready(t, s, "one"), ready(t, s, "two"), ready(t, s, "three")
	g, err := s.Give(a.ID, *a.Approved, Session{ID: "m1"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Came(a.ID, g, Taken); err != nil {
		t.Fatal(err)
	}
	must(t)(s.Wait(a.ID, b.ID, " the same files "))
	must(t)(s.Wait(b.ID, c.ID, "its result"))
	inbox := add(t, s, "in Inbox")
	for name, w := range map[string]struct {
		id, other, reason string
		want              error
	}{
		"itself":         {a.ID, a.ID, "r", ErrInvalid},
		"a ring of two":  {b.ID, a.ID, "r", ErrInvalid},
		"a ring":         {c.ID, a.ID, "r", ErrInvalid},
		"with no reason": {c.ID, inbox.ID, " ", ErrInvalid},
		"in Inbox":       {inbox.ID, a.ID, "r", ErrNotReady},
		"unknown":        {"gone", a.ID, "r", ErrNotFound},
	} {
		if _, err := s.Wait(w.id, w.other, w.reason); !errors.Is(err, w.want) {
			t.Errorf("%s: %v, want %v", name, err, w.want)
		}
	}

	s = again(t, s)
	_, starts := s.Board()
	w, ok := starts.WaitsOn(a.ID)
	if !ok || w.For != b.ID || w.Reason != "the same files" || w.Since.IsZero() {
		t.Fatalf("the wait: %+v, %v", w, ok)
	}
	if _, err := s.Give(b.ID, *b.Approved, Session{ID: "m1"}); !errors.Is(err, ErrNotReady) {
		t.Errorf("a card that waits was given: %v", err)
	}
	if err := s.WaitIsOver(a.ID, w); err != nil {
		t.Fatal(err)
	}
	_, starts = s.Board()
	if _, waits := starts.WaitsOn(a.ID); waits || starts.Waits[a.ID].For != b.ID || len(starts.Given) != 0 {
		t.Errorf("once it is over: %+v", starts)
	}
	if g, err = s.Give(a.ID, *a.Approved, Session{ID: "m1"}); err != nil {
		t.Fatal(err)
	}
	if err := s.Came(a.ID, g, Taken); err != nil {
		t.Fatal(err)
	}
	if _, starts = s.Board(); len(starts.Waits) != 1 {
		t.Errorf("the agent has it, and it still says what it waited for: %+v", starts.Waits)
	}

	// The Operator gives one again although it waits.
	if _, ended, err := s.GiveAgain(b.ID); err != nil || ended == nil || ended.For != c.ID {
		t.Errorf("given again: %+v, %v", ended, err)
	}
	must(t)(s.Wait(b.ID, c.ID, "its result"))
	must(t)(s.Unwait(b.ID))
	if _, starts = s.Board(); len(starts.Waits) != 0 {
		t.Errorf("taken back: %+v", starts.Waits)
	}
}

// TestAWaitGoesWithItsCards: it ends when its card leaves Ready or its work
// begins, and follows the other card into a merge.
func TestAWaitGoesWithItsCards(t *testing.T) {
	for name, end := range map[string]func(*Store, string) error{
		"back to Inbox": func(s *Store, id string) error { _, err := s.Place(id, Place{Column: new(Inbox)}); return err },
		"closed":        func(s *Store, id string) error { _, err := s.Close(id, Closing{}); return err },
		"deleted":       func(s *Store, id string) error { return s.Delete(id) },
		"tied":          func(s *Store, id string) error { _, err := s.Link(id, Links{Task: &Task{ID: "t"}}); return err },
	} {
		s, _ := newStore(t)
		a, b := ready(t, s, "one"), ready(t, s, "two")
		must(t)(s.Wait(a.ID, b.ID, "r"))
		if err := end(s, a.ID); err != nil {
			t.Fatal(err)
		}
		if _, starts := s.Board(); len(starts.Waits) != 0 {
			t.Errorf("%s: %+v", name, starts.Waits)
		}
	}

	s, _ := newStore(t)
	a, b, c := ready(t, s, "one"), ready(t, s, "two"), ready(t, s, "three")
	must(t)(s.Wait(a.ID, b.ID, "r"))
	m, err := s.Merge([]string{b.ID, c.ID}, false, "")
	if err != nil {
		t.Fatal(err)
	}
	if _, starts := s.Board(); starts.Waits[a.ID].For != m.ID {
		t.Errorf("it waits for %+v, want %s", starts.Waits, m.ID)
	}
	must(t)(s.Unwait(a.ID))
	must(t)(s.Wait(a.ID, c.ID, "r")) // a part by its own id
	if _, starts := s.Board(); starts.Waits[a.ID].For != m.ID {
		t.Errorf("for a part it waits for %+v, want %s", starts.Waits, m.ID)
	}
}

// TestTheStartsAreNotInTheCardsFile, which goes to other machines: a session is
// of this one.
func TestTheStartsAreNotInTheCardsFile(t *testing.T) {
	s, _ := newStore(t)
	c := ready(t, s, "open the gate")
	if _, err := s.Give(c.ID, *c.Approved, Session{ID: "m1"}); err != nil {
		t.Fatal(err)
	}
	if b := fmt.Sprint(filesIn(t, s.disk.own().Dir)); strings.Contains(b, "m1") || !strings.Contains(b, "gate") {
		t.Error(b)
	}
	if b := string(contents(t, s.disk.path(startsName))); !strings.Contains(b, "m1") || strings.Contains(b, "gate") {
		t.Errorf("%s: %s", startsName, b)
	}
}

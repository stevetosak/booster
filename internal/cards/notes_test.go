package cards

import (
	"errors"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/notes"
)

// These are the tests that the notes had before they became cards: the window's
// Notes get the same answers.

func toSession(id string) func([]notes.Note) (notes.Sent, error) {
	return func([]notes.Note) (notes.Sent, error) {
		return notes.Sent{Session: id, Title: "harbor", At: time.Now()}, nil
	}
}

func addNote(t *testing.T, s *Store, project, text string) notes.Note {
	t.Helper()
	n, err := s.AddNote(project, text, "")
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func TestANoteIsKeptAsWrittenAndOutlivesTheStore(t *testing.T) {
	s, changes := newStore(t)
	n, err := s.AddNote("harbor", "  tab titles get cut\n\nshow the full name  \n", "the Board")
	if err != nil {
		t.Fatal(err)
	}
	if n.Text != "tab titles get cut\n\nshow the full name" || n.Project != "harbor" || n.Context != "the Board" || n.ID == "" || n.Sent != nil || n.Done != nil {
		t.Fatalf("AddNote = %+v", n)
	}
	if changes.Load() != 1 {
		t.Errorf("changes = %d, want 1", changes.Load())
	}
	if got := again(t, s).Notes(); len(got) != 1 || got[0].ID != n.ID || got[0].Text != n.Text || !got[0].Created.Equal(n.Created) {
		t.Errorf("after a restart: %+v", got)
	}
}

func TestAnEmptyNoteIsRefused(t *testing.T) {
	s, changes := newStore(t)
	for _, c := range []struct{ project, text string }{{"harbor", " \n\t"}, {"", "an idea"}} {
		if _, err := s.AddNote(c.project, c.text, ""); !errors.Is(err, notes.ErrInvalid) {
			t.Errorf("AddNote(%q, %q) = %v, want ErrInvalid", c.project, c.text, err)
		}
	}
	if len(s.Notes()) != 0 || changes.Load() != 0 {
		t.Errorf("notes %v, changes %d", s.Notes(), changes.Load())
	}
}

func TestEditANoteAndRemoveIt(t *testing.T) {
	s, _ := newStore(t)
	n, other := addNote(t, s, "harbor", "one"), addNote(t, s, "ledger", "two")
	edited, err := s.EditNote(n.ID, "ledger", " one, better ")
	if err != nil || edited.Text != "one, better" || edited.Project != "ledger" || !edited.Created.Equal(n.Created) {
		t.Fatalf("EditNote = %+v, %v", edited, err)
	}
	if _, err := s.EditNote(n.ID, "ledger", ""); !errors.Is(err, notes.ErrInvalid) {
		t.Errorf("EditNote to no text = %v", err)
	}
	if _, err := s.EditNote("nope", "ledger", "x"); !errors.Is(err, notes.ErrNotFound) || !strings.HasPrefix(err.Error(), "no such note") {
		t.Errorf("EditNote of an unknown note = %v", err)
	}
	if err := s.Delete(other.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(other.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("second Delete = %v", err)
	}
	if got := again(t, s).Notes(); len(got) != 1 || got[0].Text != "one, better" {
		t.Errorf("after a restart: %+v", got)
	}
}

func TestANoteIsSentOnlyWhenItArrives(t *testing.T) {
	s, _ := newStore(t)
	n := addNote(t, s, "harbor", "an idea")
	refused := errors.New("the program did not turn on bracketed paste")
	if _, err := s.Send([]string{n.ID}, func([]notes.Note) (notes.Sent, error) { return notes.Sent{}, refused }); !errors.Is(err, refused) {
		t.Fatalf("Send = %v, want the delivery's error", err)
	}
	if s.Notes()[0].Sent != nil {
		t.Fatal("a note whose delivery failed is marked sent")
	}
	sent, err := s.Send([]string{n.ID}, toSession("66d9afb5"))
	if err != nil || len(sent) != 1 || sent[0].Sent == nil || sent[0].Sent.Session != "66d9afb5" {
		t.Fatalf("Send = %+v, %v", sent, err)
	}
	if got := again(t, s).Notes()[0].Sent; got == nil || got.Session != "66d9afb5" || got.Title != "harbor" {
		t.Errorf("after a restart the note is not sent: %+v", got)
	}
	called := false
	if _, err := s.Send([]string{n.ID}, func([]notes.Note) (notes.Sent, error) { called = true; return notes.Sent{}, nil }); !errors.Is(err, notes.ErrSent) || called {
		t.Errorf("a second Send = %v, delivered %v", err, called)
	}
	if _, err := s.EditNote(n.ID, "harbor", "changed"); !errors.Is(err, notes.ErrSent) {
		t.Errorf("EditNote of a sent note = %v", err)
	}
}

// TestSeveralNotesGoOutTogether: one delivery gets them in the order asked
// for, and all are marked sent after it, in one write, or none.
func TestSeveralNotesGoOutTogether(t *testing.T) {
	s, changes := newStore(t)
	var ids []string
	for _, text := range []string{"one", "two", "three", "not picked"} {
		ids = append(ids, addNote(t, s, "harbor", text).ID)
	}
	picked := []string{ids[2], ids[0], ids[1]}
	marked := func() (texts []string) {
		for _, n := range again(t, s).Notes() {
			if n.Sent != nil {
				texts = append(texts, n.Text)
			}
		}
		return texts
	}
	failed := errors.New("the session ended")
	if _, err := s.Send(picked, func([]notes.Note) (notes.Sent, error) { return notes.Sent{}, failed }); !errors.Is(err, failed) || marked() != nil {
		t.Fatalf("a failed delivery = %v, marked sent: %v", err, marked())
	}
	before := changes.Load()
	var got []string
	sent, err := s.Send(picked, func(list []notes.Note) (notes.Sent, error) {
		for _, n := range list {
			got = append(got, n.Text)
		}
		return notes.Sent{Session: "s1", At: time.Now()}, nil
	})
	if err != nil || len(sent) != 3 || !slices.Equal(got, []string{"three", "one", "two"}) {
		t.Fatalf("Send = %+v, %v; delivered %v", sent, err, got)
	}
	if !slices.Equal(marked(), []string{"one", "two", "three"}) || changes.Load() != before+1 {
		t.Errorf("marked sent: %v in %d writes, want the three in one", marked(), changes.Load()-before)
	}
}

// TestOneNoteThatCannotGoKeepsTheOthers: a note that was sent, marked done or
// removed since the pick refuses the whole send before anything is delivered.
func TestOneNoteThatCannotGoKeepsTheOthers(t *testing.T) {
	for _, c := range []struct {
		name string
		do   func(s *Store, id string) error
		want error
	}{
		{"sent", func(s *Store, id string) error { _, err := s.Send([]string{id}, toSession("other")); return err }, notes.ErrSent},
		{"done", func(s *Store, id string) error { _, err := s.MarkDone(id); return err }, notes.ErrDone},
		{"removed", (*Store).Delete, notes.ErrNotFound},
	} {
		s, _ := newStore(t)
		open, gone := addNote(t, s, "harbor", "still open"), addNote(t, s, "harbor", "private words")
		if err := c.do(s, gone.ID); err != nil {
			t.Fatal(err)
		}
		delivered := false
		_, err := s.Send([]string{open.ID, gone.ID}, func([]notes.Note) (notes.Sent, error) { delivered = true; return notes.Sent{}, nil })
		if !errors.Is(err, c.want) || delivered || s.Notes()[0].Sent != nil {
			t.Errorf("%s: Send = %v, delivered %v, the open one: %+v", c.name, err, delivered, s.Notes()[0])
		}
		if err == nil || !strings.HasPrefix(err.Error(), "none of the 2 notes went out") || strings.Contains(err.Error(), "private") {
			t.Errorf("%s: the message is %q", c.name, err)
		}
	}
	s, _ := newStore(t)
	n := addNote(t, s, "harbor", "an idea")
	for _, ids := range [][]string{nil, {n.ID, n.ID}} {
		if _, err := s.Send(ids, toSession("s")); !errors.Is(err, notes.ErrInvalid) {
			t.Errorf("Send(%v) = %v, want ErrInvalid", ids, err)
		}
	}
}

func TestANoteGoesOutOnce(t *testing.T) {
	s, _ := newStore(t)
	n := addNote(t, s, "harbor", "an idea")
	var deliveries atomic.Int32
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			_, _ = s.Send([]string{n.ID}, func([]notes.Note) (notes.Sent, error) {
				deliveries.Add(1)
				time.Sleep(5 * time.Millisecond)
				return notes.Sent{Session: "s", At: time.Now()}, nil
			})
		})
	}
	wg.Wait()
	if deliveries.Load() != 1 {
		t.Errorf("delivered %d times, want 1", deliveries.Load())
	}
}

// TestDoneHasAWayBack: a note marked done stays, and comes back as it was.
func TestDoneHasAWayBack(t *testing.T) {
	s, _ := newStore(t)
	n, _ := s.AddNote("harbor", "an idea", "the Board")
	if done, err := s.MarkDone(n.ID); err != nil || done.Done == nil || done.Text != n.Text {
		t.Fatalf("MarkDone = %+v, %v", done, err)
	}
	if _, err := s.EditNote(n.ID, "harbor", "changed"); !errors.Is(err, notes.ErrDone) {
		t.Errorf("EditNote of a done note = %v", err)
	}
	if twice, err := s.MarkDone(n.ID); err != nil || !twice.Done.Equal(*s.Notes()[0].Done) {
		t.Errorf("a second MarkDone = %+v, %v", twice, err)
	}
	next := again(t, s)
	if got := next.Notes(); len(got) != 1 || got[0].Done == nil {
		t.Fatalf("after a restart: %+v", got)
	}
	back, err := next.Reopen(n.ID)
	if err != nil || back.Done != nil || back.Text != n.Text || back.Context != n.Context || !back.Created.Equal(n.Created) {
		t.Fatalf("Reopen = %+v, %v", back, err)
	}
	if _, err := next.Send([]string{n.ID}, toSession("s")); err != nil {
		t.Fatalf("Send after Reopen = %v", err)
	}
	if _, err := next.Reopen(n.ID); !errors.Is(err, notes.ErrSent) {
		t.Errorf("Reopen of a sent note = %v", err)
	}
	if _, err := next.MarkDone(n.ID); !errors.Is(err, notes.ErrSent) {
		t.Errorf("MarkDone of a sent note = %v", err)
	}
	if _, err := next.MarkDone("nope"); !errors.Is(err, notes.ErrNotFound) {
		t.Errorf("MarkDone of an unknown note = %v", err)
	}
}

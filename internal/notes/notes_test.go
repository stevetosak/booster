package notes

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func open(t *testing.T, path string) (*Store, *atomic.Int32) {
	t.Helper()
	var changes atomic.Int32
	s, err := Open(path, func() { changes.Add(1) })
	if err != nil {
		t.Fatal(err)
	}
	return s, &changes
}

func newStore(t *testing.T) (*Store, string, *atomic.Int32) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "notes.json")
	s, changes := open(t, path)
	return s, path, changes
}

func toSession(id string) func(Note) (Sent, error) {
	return func(Note) (Sent, error) { return Sent{Session: id, Title: "booster", At: time.Now()}, nil }
}

func TestANoteIsKeptAsWrittenAndOutlivesTheStore(t *testing.T) {
	s, path, changes := newStore(t)
	n, err := s.Add("booster", "  tab titles get cut\n\nshow the full name  \n", "the Board")
	if err != nil {
		t.Fatal(err)
	}
	if n.Text != "tab titles get cut\n\nshow the full name" || n.Project != "booster" || n.Context != "the Board" || n.ID == "" || n.Sent != nil {
		t.Fatalf("Add = %+v", n)
	}
	if changes.Load() != 1 {
		t.Errorf("changes = %d, want 1", changes.Load())
	}
	again, _ := open(t, path)
	if got := again.List(); len(got) != 1 || got[0].ID != n.ID || got[0].Text != n.Text {
		t.Errorf("after Open: %+v", got)
	}
}

func TestAnEmptyNoteIsRefused(t *testing.T) {
	s, _, changes := newStore(t)
	for _, c := range []struct{ project, text string }{{"booster", " \n\t"}, {"", "an idea"}} {
		if _, err := s.Add(c.project, c.text, ""); !errors.Is(err, ErrInvalid) {
			t.Errorf("Add(%q, %q) = %v, want ErrInvalid", c.project, c.text, err)
		}
	}
	if len(s.List()) != 0 || changes.Load() != 0 {
		t.Errorf("list %v, changes %d", s.List(), changes.Load())
	}
}

func TestEditAndRemove(t *testing.T) {
	s, path, _ := newStore(t)
	n, _ := s.Add("booster", "one", "")
	other, _ := s.Add("kalfa", "two", "")
	edited, err := s.Edit(n.ID, "kalfa", " one, better ")
	if err != nil || edited.Text != "one, better" || edited.Project != "kalfa" || edited.Created != n.Created {
		t.Fatalf("Edit = %+v, %v", edited, err)
	}
	if _, err := s.Edit(n.ID, "kalfa", ""); !errors.Is(err, ErrInvalid) {
		t.Errorf("Edit to no text = %v", err)
	}
	if _, err := s.Edit("nope", "kalfa", "x"); !errors.Is(err, ErrNotFound) {
		t.Errorf("Edit of an unknown note = %v", err)
	}
	if err := s.Remove(other.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Remove(other.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("second Remove = %v", err)
	}
	again, _ := open(t, path)
	if got := again.List(); len(got) != 1 || got[0].Text != "one, better" {
		t.Errorf("after Open: %+v", got)
	}
}

func TestANoteIsSentOnlyWhenItArrives(t *testing.T) {
	s, path, _ := newStore(t)
	n, _ := s.Add("booster", "an idea", "")
	refused := errors.New("the program did not turn on bracketed paste")
	if _, err := s.Send(n.ID, func(Note) (Sent, error) { return Sent{}, refused }); !errors.Is(err, refused) {
		t.Fatalf("Send = %v, want the delivery's error", err)
	}
	if s.List()[0].Sent != nil {
		t.Fatal("a note whose delivery failed is marked sent")
	}
	sent, err := s.Send(n.ID, toSession("66d9afb5"))
	if err != nil || sent.Sent == nil || sent.Sent.Session != "66d9afb5" {
		t.Fatalf("Send = %+v, %v", sent, err)
	}
	again, _ := open(t, path)
	if got := again.List()[0].Sent; got == nil || got.Session != "66d9afb5" {
		t.Errorf("after Open the note is not sent: %+v", got)
	}
	called := false
	if _, err := s.Send(n.ID, func(Note) (Sent, error) { called = true; return Sent{}, nil }); !errors.Is(err, ErrSent) || called {
		t.Errorf("a second Send = %v, delivered %v", err, called)
	}
	if _, err := s.Edit(n.ID, "booster", "changed"); !errors.Is(err, ErrSent) {
		t.Errorf("Edit of a sent note = %v", err)
	}
}

func TestANoteGoesOutOnce(t *testing.T) {
	s, _, _ := newStore(t)
	n, _ := s.Add("booster", "an idea", "")
	var deliveries atomic.Int32
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = s.Send(n.ID, func(Note) (Sent, error) {
				deliveries.Add(1)
				time.Sleep(5 * time.Millisecond)
				return Sent{Session: "s", At: time.Now()}, nil
			})
		}()
	}
	wg.Wait()
	if deliveries.Load() != 1 {
		t.Errorf("delivered %d times, want 1", deliveries.Load())
	}
}

func TestASentNoteLeavesAfterTwoWeeks(t *testing.T) {
	s, _, _ := newStore(t)
	now := time.Now()
	s.now = func() time.Time { return now }
	still, _ := s.Add("booster", "still open", "")
	old, _ := s.Add("booster", "sent long ago", "")
	if _, err := s.Send(old.ID, toSession("s")); err != nil {
		t.Fatal(err)
	}
	s.now = func() time.Time { return time.Now().Add(keepSent + time.Hour) }
	if got := s.List(); len(got) != 1 || got[0].ID != still.ID {
		t.Errorf("List = %+v, want only the open note", got)
	}
}

func TestABrokenFileIsKeptAside(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "notes.json")
	if err := os.WriteFile(path, []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	s, _ := open(t, path)
	if len(s.List()) != 0 {
		t.Errorf("List = %+v", s.List())
	}
	kept, _ := filepath.Glob(path + ".bad-*")
	if len(kept) != 1 {
		t.Fatalf("kept files: %v", kept)
	}
	if b, _ := os.ReadFile(kept[0]); string(b) != "{not json" {
		t.Errorf("the kept file holds %q", b)
	}
}

func TestPrompt(t *testing.T) {
	n := Note{Text: "- tab titles get cut", Context: `the session "booster" (Claude Code, ~/Projects/Active/booster)`}
	want := "The Operator's note, written in booster while the window showed the session \"booster\" (Claude Code, ~/Projects/Active/booster):\n\n- tab titles get cut"
	if got := Prompt(n); got != want {
		t.Errorf("Prompt = %q", got)
	}
	n.Context = ""
	if got := Prompt(n); !strings.HasPrefix(got, "The Operator's note, written in booster:\n\n") {
		t.Errorf("Prompt without a context = %q", got)
	}
}

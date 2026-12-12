package notes

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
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

func toSession(id string) func([]Note) (Sent, error) {
	return func([]Note) (Sent, error) { return Sent{Session: id, Title: "booster", At: time.Now()}, nil }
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
	if _, err := s.Send([]string{n.ID}, func([]Note) (Sent, error) { return Sent{}, refused }); !errors.Is(err, refused) {
		t.Fatalf("Send = %v, want the delivery's error", err)
	}
	if s.List()[0].Sent != nil {
		t.Fatal("a note whose delivery failed is marked sent")
	}
	sent, err := s.Send([]string{n.ID}, toSession("66d9afb5"))
	if err != nil || len(sent) != 1 || sent[0].Sent == nil || sent[0].Sent.Session != "66d9afb5" {
		t.Fatalf("Send = %+v, %v", sent, err)
	}
	again, _ := open(t, path)
	if got := again.List()[0].Sent; got == nil || got.Session != "66d9afb5" {
		t.Errorf("after Open the note is not sent: %+v", got)
	}
	called := false
	if _, err := s.Send([]string{n.ID}, func([]Note) (Sent, error) { called = true; return Sent{}, nil }); !errors.Is(err, ErrSent) || called {
		t.Errorf("a second Send = %v, delivered %v", err, called)
	}
	if _, err := s.Edit(n.ID, "booster", "changed"); !errors.Is(err, ErrSent) {
		t.Errorf("Edit of a sent note = %v", err)
	}
}

// TestSeveralNotesGoOutTogether: one delivery gets them in the order asked
// for, and all are marked sent after it, in one write, or none.
func TestSeveralNotesGoOutTogether(t *testing.T) {
	s, path, changes := newStore(t)
	var ids []string
	for _, text := range []string{"one", "two", "three", "not picked"} {
		n, _ := s.Add("booster", text, "")
		ids = append(ids, n.ID)
	}
	picked := []string{ids[2], ids[0], ids[1]}
	marked := func() (texts []string) {
		again, _ := open(t, path)
		for _, n := range again.List() {
			if n.Sent != nil {
				texts = append(texts, n.Text)
			}
		}
		return texts
	}
	failed := errors.New("the session ended")
	if _, err := s.Send(picked, func([]Note) (Sent, error) { return Sent{}, failed }); !errors.Is(err, failed) || marked() != nil {
		t.Fatalf("a failed delivery = %v, marked sent: %v", err, marked())
	}
	before := changes.Load()
	var got []string
	sent, err := s.Send(picked, func(list []Note) (Sent, error) {
		for _, n := range list {
			got = append(got, n.Text)
		}
		return Sent{Session: "s1", At: time.Now()}, nil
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
		{"sent", func(s *Store, id string) error { _, err := s.Send([]string{id}, toSession("other")); return err }, ErrSent},
		{"done", func(s *Store, id string) error { _, err := s.MarkDone(id); return err }, ErrDone},
		{"removed", (*Store).Remove, ErrNotFound},
	} {
		s, _, _ := newStore(t)
		open, _ := s.Add("booster", "still open", "")
		gone, _ := s.Add("booster", "private words", "")
		if err := c.do(s, gone.ID); err != nil {
			t.Fatal(err)
		}
		delivered := false
		_, err := s.Send([]string{open.ID, gone.ID}, func([]Note) (Sent, error) { delivered = true; return Sent{}, nil })
		if !errors.Is(err, c.want) || delivered || s.List()[0].Sent != nil {
			t.Errorf("%s: Send = %v, delivered %v, the open one: %+v", c.name, err, delivered, s.List()[0])
		}
		if err == nil || !strings.HasPrefix(err.Error(), "none of the 2 notes went out") || strings.Contains(err.Error(), "private") {
			t.Errorf("%s: the message is %q", c.name, err)
		}
	}
	s, _, _ := newStore(t)
	n, _ := s.Add("booster", "an idea", "")
	for _, ids := range [][]string{nil, {n.ID, n.ID}} {
		if _, err := s.Send(ids, toSession("s")); !errors.Is(err, ErrInvalid) {
			t.Errorf("Send(%v) = %v, want ErrInvalid", ids, err)
		}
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
			_, _ = s.Send([]string{n.ID}, func([]Note) (Sent, error) {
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

// TestDoneHasAWayBack: a note marked done stays in the file, and comes back as
// it was.
func TestDoneHasAWayBack(t *testing.T) {
	s, path, _ := newStore(t)
	n, _ := s.Add("booster", "an idea", "the Board")
	if done, err := s.MarkDone(n.ID); err != nil || done.Done == nil || done.Text != n.Text {
		t.Fatalf("MarkDone = %+v, %v", done, err)
	}
	if _, err := s.Edit(n.ID, "booster", "changed"); !errors.Is(err, ErrDone) {
		t.Errorf("Edit of a done note = %v", err)
	}
	if twice, err := s.MarkDone(n.ID); err != nil || !twice.Done.Equal(*s.List()[0].Done) {
		t.Errorf("a second MarkDone = %+v, %v", twice, err)
	}
	again, _ := open(t, path)
	if got := again.List(); len(got) != 1 || got[0].Done == nil {
		t.Fatalf("after Open: %+v", got)
	}
	back, err := again.Reopen(n.ID)
	if err != nil || back.Done != nil || back.Text != n.Text || back.Context != n.Context || !back.Created.Equal(n.Created) {
		t.Fatalf("Reopen = %+v, %v", back, err)
	}
	if _, err := again.Send([]string{n.ID}, toSession("s")); err != nil {
		t.Fatalf("Send after Reopen = %v", err)
	}
	if _, err := again.Reopen(n.ID); !errors.Is(err, ErrSent) {
		t.Errorf("Reopen of a sent note = %v", err)
	}
	if _, err := again.MarkDone(n.ID); !errors.Is(err, ErrSent) {
		t.Errorf("MarkDone of a sent note = %v", err)
	}
	if _, err := again.MarkDone("nope"); !errors.Is(err, ErrNotFound) {
		t.Errorf("MarkDone of an unknown note = %v", err)
	}
}

func TestASentOrDoneNoteLeavesAfterTwoWeeks(t *testing.T) {
	s, _, _ := newStore(t)
	still, _ := s.Add("booster", "still open", "")
	sent, _ := s.Add("booster", "sent long ago", "")
	done, _ := s.Add("booster", "done long ago", "")
	if _, err := s.Send([]string{sent.ID}, toSession("s")); err != nil {
		t.Fatal(err)
	}
	if _, err := s.MarkDone(done.ID); err != nil {
		t.Fatal(err)
	}
	s.now = func() time.Time { return time.Now().Add(keepClosed - time.Hour) }
	if got := s.List(); len(got) != 3 {
		t.Errorf("List after 13 days = %+v", got)
	}
	s.now = func() time.Time { return time.Now().Add(keepClosed + time.Hour) }
	if got := s.List(); len(got) != 1 || got[0].ID != still.ID {
		t.Errorf("List = %+v, want only the open note", got)
	}
}

// TestTheFileAnOlderBuildWrote reads as it is, and one that a build with done
// notes wrote still has every field that an older one reads.
func TestTheFileAnOlderBuildWrote(t *testing.T) {
	at := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	path := filepath.Join(t.TempDir(), "notes.json")
	old := `{"notes":[{"id":"a1","project":"booster","text":"open","context":"the Board","created":"` + at + `"},
		{"id":"a2","project":"booster","text":"sent","created":"` + at + `","sent":{"session":"s","title":"booster","at":"` + at + `"}}]}`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	s, _ := open(t, path)
	if got := s.List(); len(got) != 2 || got[0].Context != "the Board" || got[1].Sent == nil {
		t.Fatalf("List = %+v", got)
	}
	if _, err := s.MarkDone("a1"); err != nil {
		t.Fatal(err)
	}
	var older struct {
		Notes []struct {
			ID, Project, Text, Context string
			Created                    time.Time
			Sent                       *struct{ Session, Title string }
		}
	}
	b, _ := os.ReadFile(path)
	if err := json.Unmarshal(b, &older); err != nil || len(older.Notes) != 2 || older.Notes[0].Text != "open" || older.Notes[0].Sent != nil {
		t.Errorf("an older build reads %+v, %v", older, err)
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

	several := []Note{
		{Project: "booster", Text: "- tab titles get cut\n- and wrap", Context: "the Board"},
		{Project: "kalfa", Text: "count the Sections"},
	}
	want = `The Operator's 2 notes, written in booster.

Note 1 of 2, for the Project booster, written while the window showed the Board:

- tab titles get cut
- and wrap

Note 2 of 2, for the Project kalfa, written:

count the Sections`
	if got := Prompt(several...); got != want {
		t.Errorf("Prompt of two = %q", got)
	}
}

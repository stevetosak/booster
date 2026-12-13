package cards

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/notes"
)

// olderFile writes notes.json as a booster from before the cards does, and
// gives what is in it then.
func olderFile(t *testing.T, dir string, list ...notes.Note) []byte {
	t.Helper()
	path := filepath.Join(dir, notesName)
	if err := jsonfile.Write(path, map[string][]notes.Note{"notes": list}); err != nil {
		t.Fatal(err)
	}
	return contents(t, path)
}

func contents(t *testing.T, path string) []byte {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// older are an open, a done and a sent note, and one closed a month ago.
func older() []notes.Note {
	at := func(d time.Duration) time.Time { return time.Now().Add(-d).Truncate(time.Millisecond) }
	done, long := at(time.Hour), at(30*24*time.Hour)
	return []notes.Note{
		{ID: "a1", Project: "harbor", Text: "open", Context: "the Board", Created: at(5 * time.Hour)},
		{ID: "a2", Project: "ledger", Text: "done", Created: at(4 * time.Hour), Done: &done},
		{ID: "a3", Project: "harbor", Text: "sent", Created: at(3 * time.Hour), Sent: &notes.Sent{Session: "s1", Title: "harbor", At: at(2 * time.Hour)}},
		{ID: "a4", Project: "harbor", Text: "done long ago", Created: long.Add(-time.Hour), Done: &long},
	}
}

// places says where each card of the store is, by its id, and fails when one
// is there twice.
func places(t *testing.T, s *Store) map[string]string {
	t.Helper()
	out := map[string]string{}
	for where, list := range map[string][]Card{"board": s.List(), "archive": s.Archive()} {
		for _, c := range list {
			if out[c.ID] != "" {
				t.Errorf("the card %s is on the Board and in the archive", c.ID)
			}
			out[c.ID] = where + " " + string(c.Column)
		}
	}
	return out
}

func samePlaces(t *testing.T, when string, s *Store, want map[string]string) {
	t.Helper()
	if got := places(t, s); fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("%s: the cards are in %v, want %v", when, got, want)
	}
}

// TestTheFirstStartTakesEveryNote: the open, the done and the sent ones come in
// as they were, the old file stays as it is and a copy of it is kept.
func TestTheFirstStartTakesEveryNote(t *testing.T) {
	dir, list := t.TempDir(), older()
	file := olderFile(t, dir, list...)
	s := open(t, dir, nil)
	samePlaces(t, "the first start", s, map[string]string{"a1": "board inbox", "a2": "board done", "a3": "board done", "a4": "archive done"})
	for _, n := range list {
		c, err := s.Get(n.ID)
		if err != nil {
			t.Fatal(err)
		}
		first := c.Notes[0]
		if len(c.Notes) != 1 || first.Text != n.Text || c.Project != n.Project || first.Context != n.Context || !first.Written.Equal(n.Created) {
			t.Errorf("the note %+v came in as %+v", n, c)
		}
		switch end := c.Closed; {
		case n.Sent != nil:
			if end == nil || !end.At.Equal(n.Sent.At) || end.Session == nil || *end.Session != (Session{ID: n.Sent.Session, Title: n.Sent.Title}) {
				t.Errorf("the sent note %+v is closed as %+v", n, end)
			}
		case n.Done != nil:
			if end == nil || !end.At.Equal(*n.Done) {
				t.Errorf("the done note %+v is closed as %+v", n, end)
			}
		case end != nil:
			t.Errorf("the open note %+v is closed as %+v", n, end)
		}
	}
	if c, _ := s.Get("a3"); c.Closed.How != Sent {
		t.Errorf("a sent note is closed as %q", c.Closed.How)
	}
	if c, _ := s.Get("a2"); c.Closed.How != ByHand {
		t.Errorf("a done note is closed as %q", c.Closed.How)
	}
	add(t, s, "a new card")
	if !bytes.Equal(contents(t, filepath.Join(dir, notesName)), file) || !bytes.Equal(contents(t, filepath.Join(dir, copyName)), file) {
		t.Error("notes.json changed, or its copy is not the same")
	}
}

// TestBackFromAnOlderBooster: what an older booster did with the notes in
// between comes in, and no card that was deleted here comes back.
func TestBackFromAnOlderBooster(t *testing.T) {
	dir, list := t.TempDir(), older()
	first := olderFile(t, dir, list...)
	s := open(t, dir, nil)
	own := add(t, s, "a card that the older booster does not know")
	if err := s.Delete("a2"); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	list[0].Text, list[0].Project, list[0].Done = "open, then changed and done there", "ledger", &now // a1
	list[1].Text = "changed there after it was deleted here"                                          // a2
	// a4 is gone: that booster drops what was closed two weeks ago.
	olderFile(t, dir, list[0], list[1], list[2], notes.Note{ID: "b1", Project: "harbor", Text: "written there", Created: now})

	want := map[string]string{own.ID: "board inbox", "a1": "board done", "a3": "board done", "a4": "archive done", "b1": "board inbox"}
	s = again(t, s)
	samePlaces(t, "the start after it", s, want)
	if c, _ := s.Get("a1"); c.Notes[0].Text != list[0].Text || c.Project != "ledger" || !c.Closed.At.Equal(now) {
		t.Errorf("a1 = %+v", c)
	}
	samePlaces(t, "one more start", again(t, s), want)
	if !bytes.Equal(contents(t, filepath.Join(dir, copyName)), first) {
		t.Error("the copy of the first start changed")
	}

	list[0].Done = nil // and taken back there
	olderFile(t, dir, list[0], list[1], list[2])
	want["a1"] = "board inbox"
	samePlaces(t, "a note opened again there", again(t, s), want)
}

// TestBothBoostersChangedTheText: the Operator's words of both stay.
func TestBothBoostersChangedTheText(t *testing.T) {
	dir, list := t.TempDir(), older()
	olderFile(t, dir, list...)
	s := open(t, dir, nil)
	must(t)(s.Edit("a1", Edit{Text: new("changed here")}))
	s = again(t, s)
	if c, _ := s.Get("a1"); len(c.Notes) != 1 || c.Notes[0].Text != "changed here" {
		t.Errorf("a start with the same notes.json = %+v", c.Notes)
	}
	list[0].Text = "changed there"
	olderFile(t, dir, list...)
	if c, _ := again(t, s).Get("a1"); len(c.Notes) != 2 || c.Notes[0].Text != "changed there" || c.Notes[1].Text != "changed here" {
		t.Errorf("the notes = %+v", c.Notes)
	}
}

// TestTheArchive: a closed card leaves Done after two weeks with all that it
// says, and is put back or deleted from the archive by the Operator's hand.
func TestTheArchive(t *testing.T) {
	s, changes := newStore(t)
	must := must(t)
	open, closed, gone := add(t, s, "open"), add(t, s, "closed"), add(t, s, "to delete")
	must(s.Link(closed.ID, Links{Task: &Task{ID: "feat-gate"}, PullRequest: new("https://github.com/harbor/app/pull/4")}))
	want := must(s.Close(closed.ID, Closing{Result: "merged"}))
	must(s.Close(gone.ID, Closing{}))
	tick := func(d time.Duration) {
		later(s, d)
		if err := s.change(func(*state) error { return nil }); err != nil {
			t.Fatal(err)
		}
	}
	before := changes.Load()
	tick(inDone - time.Minute)
	samePlaces(t, "before two weeks", s, map[string]string{open.ID: "board inbox", closed.ID: "board done", gone.ID: "board done"})
	if changes.Load() != before {
		t.Error("a look that moves nothing is a change")
	}
	tick(inDone + time.Minute)
	archived := map[string]string{open.ID: "board inbox", closed.ID: "archive done", gone.ID: "archive done"}
	samePlaces(t, "after two weeks", s, archived)
	if changes.Load() != before+1 || len(s.List()) != 1 {
		t.Errorf("changes %d, cards %+v", changes.Load()-before, s.List())
	}
	next := again(t, s)
	samePlaces(t, "after a restart", next, archived)
	got, _ := next.Get(closed.ID)
	if got.Archived == nil || got.Closed.Result != "merged" || !got.Closed.At.Equal(want.Closed.At) || got.Task == nil || got.PullRequest != want.PullRequest || got.Notes[0].Text != "closed" {
		t.Errorf("in the archive: %+v", got)
	}
	if err := next.Delete(gone.ID); err != nil {
		t.Fatal(err)
	}
	if back := must(next.PutBack(closed.ID, Back{})); back.Column != Inbox || back.Archived != nil || back.PullRequest == "" || back.Notes[0].Text != "closed" {
		t.Errorf("PutBack = %+v", back)
	}
	after := map[string]string{open.ID: "board inbox", closed.ID: "board inbox"}
	samePlaces(t, "put back and deleted", next, after)
	samePlaces(t, "and after a restart", again(t, next), after)
}

var errStopped = errors.New("the core stopped here")

// failAfter lets the disk take n more writes.
func failAfter(s *Store, n int) {
	s.disk.write = func(path string, v any) error {
		if n--; n < 0 {
			return errStopped
		}
		return jsonfile.WriteDurable(path, v)
	}
}

// TestAStopBetweenTwoWrites: whatever write of a change is the last one, the
// next start has each card once.
func TestAStopBetweenTwoWrites(t *testing.T) {
	every := []string{"a1", "a2", "a3", "a4"}
	for name, do := range map[string]func(*Store) error{
		"the move to the archive": func(s *Store) error { later(s, inDone+time.Hour); return s.change(func(*state) error { return nil }) },
		"put back":                func(s *Store) error { _, err := s.PutBack("a4", Back{}); return err },
		"put back, and a move":    func(s *Store) error { later(s, inDone+time.Hour); _, err := s.PutBack("a4", Back{}); return err },
	} {
		for writes := range 3 {
			dir := t.TempDir()
			olderFile(t, dir, older()...)
			s := open(t, dir, nil)
			failAfter(s, writes)
			err := do(s)
			check := func(when string, s *Store) {
				got := places(t, s)
				for _, id := range every {
					if got[id] == "" {
						t.Errorf("%s, stopped after %d writes (%v): %s has no card %s", name, writes, err, when, id)
					}
				}
			}
			check("the store", s)
			check("the next start", again(t, s))

			// The disk takes writes again: a change of another card keeps both
			// files right, also where the last one was cut short.
			s.disk.write = jsonfile.WriteDurable
			if _, err := s.Edit("a1", Edit{Text: new("changed")}); err != nil && !errors.Is(err, ErrClosed) {
				t.Fatal(err)
			}
			if err := s.Delete("a2"); err != nil {
				t.Fatal(err)
			}
			if got, want := places(t, again(t, s)), places(t, s); len(got) != 3 || fmt.Sprint(got) != fmt.Sprint(want) {
				t.Errorf("%s, stopped after %d writes: the next start has %v, the store %v", name, writes, got, want)
			}
		}
	}

	// The first start, stopped before and between its writes.
	for writes := range 2 {
		dir := t.TempDir()
		file := olderFile(t, dir, older()...)
		s := New(dir, nil)
		failAfter(s, writes)
		if err := s.Load(); !errors.Is(err, errStopped) {
			t.Fatalf("Load after %d writes = %v", writes, err)
		}
		samePlaces(t, "the start after a first one that was cut short", open(t, dir, nil), map[string]string{"a1": "board inbox", "a2": "board done", "a3": "board done", "a4": "archive done"})
		if !bytes.Equal(contents(t, filepath.Join(dir, copyName)), file) {
			t.Error("the copy is not the old file")
		}
	}
}

// TestADeletedCardStaysDeleted: also when the card was on its way to or from the
// archive, and the disk took only a part of that.
func TestADeletedCardStaysDeleted(t *testing.T) {
	for name, move := range map[string]func(*Store, string){
		"to the archive":   func(s *Store, _ string) { later(s, inDone+time.Hour); _ = s.change(func(*state) error { return nil }) },
		"from the archive": func(s *Store, id string) { _, _ = s.PutBack(id, Back{}) },
	} {
		for writes := range 3 {
			s, _ := newStore(t)
			c := add(t, s, "an idea")
			must(t)(s.Close(c.ID, Closing{}))
			if name == "from the archive" {
				later(s, inDone+time.Hour)
				if err := s.change(func(*state) error { return nil }); err != nil {
					t.Fatal(err)
				}
			}
			failAfter(s, writes)
			move(s, c.ID)
			s.disk.write = jsonfile.WriteDurable
			if err := s.Delete(c.ID); err != nil {
				t.Fatal(err)
			}
			samePlaces(t, fmt.Sprintf("%s, stopped after %d writes, then deleted", name, writes), again(t, s), map[string]string{})
		}
	}
}

// TestAFailedWriteChangesNothing: the store says what is on the disk.
func TestAFailedWriteChangesNothing(t *testing.T) {
	s, changes := newStore(t)
	c := add(t, s, "an idea")
	before := changes.Load()
	s.disk.write = func(string, any) error { return errors.New("no space left") }
	if _, err := s.Close(c.ID, Closing{}); err == nil {
		t.Error("Close with a full disk: no error")
	}
	if got, _ := s.Get(c.ID); got.Closed != nil || changes.Load() != before {
		t.Errorf("after it: %+v, %d changes", got, changes.Load()-before)
	}
}

// TestABrokenFileIsKeptAside: the core still starts, the notes come in from
// notes.json again, and the log has no word of a card.
func TestABrokenFileIsKeptAside(t *testing.T) {
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	for name, broken := range map[string]string{
		"no JSON":       `{"cards":[{"id":"a1","notes":[{"text":"quicksilver`,
		"another type":  `{"cards":[{"id":"a1","project":"harbor","notes":"quicksilver"}]}`,
		"no such time":  `{"cards":[{"id":"a1","notes":[{"text":"x","written":"quicksilver"}]}]}`,
		"half is right": `{"cards":[{"id":"z9","project":"harbor","column":"inbox"}],"topics":"quicksilver"}`,
	} {
		dir := t.TempDir()
		olderFile(t, dir, older()...)
		s := open(t, dir, nil)
		first := contents(t, filepath.Join(dir, copyName))
		olderFile(t, dir, older()[:3]...) // as an older booster leaves it
		if err := os.WriteFile(filepath.Join(dir, boardName), []byte(broken), 0o600); err != nil {
			t.Fatal(err)
		}
		samePlaces(t, name, again(t, s), map[string]string{"a1": "board inbox", "a2": "board done", "a3": "board done", "a4": "archive done"})
		kept, _ := filepath.Glob(filepath.Join(dir, boardName+".bad-*"))
		if len(kept) != 1 || string(contents(t, kept[0])) != broken {
			t.Errorf("%s: kept files %v", name, kept)
		}
		if !bytes.Equal(contents(t, filepath.Join(dir, copyName)), first) {
			t.Errorf("%s: the copy of the notes changed", name)
		}
	}
	// A broken notes.json stays where it is, for the older booster to find.
	dir := t.TempDir()
	path := filepath.Join(dir, notesName)
	if err := os.WriteFile(path, []byte(`{"notes":[{"id":"a1","created":"quicksilver"}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if s := open(t, dir, nil); len(s.List()) != 0 {
		t.Errorf("List = %+v", s.List())
	}
	if _, err := os.Stat(filepath.Join(dir, copyName)); err == nil || len(contents(t, path)) == 0 {
		t.Error("a broken notes.json was copied or changed")
	}
	if strings.Contains(logged.String(), "quicksilver") || !strings.Contains(logged.String(), "cannot be read") {
		t.Errorf("the log:\n%s", logged.String())
	}
}

// TestTheFilesForm holds the names of the JSON that the window and the agents
// read, and that the next version must still read.
func TestTheFilesForm(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	c, _ := s.Add(Draft{Project: "harbor", Title: "The gate", Text: "which gate?", Context: "the Board"})
	must(s.Shape(c.ID, Shape{Goal: new("g"), DoneWhen: new("d"), TopicName: new("Mail"), TopicAbout: new("a"), Later: new(true)}))
	must(s.Link(c.ID, Links{Task: &Task{ID: "t"}, PullRequest: new("https://github.com/harbor/app/pull/4")}))
	must(s.Close(c.ID, Closing{Result: "r"}))
	keys := func(v any) []string {
		b, _ := json.Marshal(v)
		var m map[string]any
		_ = json.Unmarshal(b, &m)
		out := []string{}
		for k := range m {
			out = append(out, k)
		}
		slices.Sort(out)
		return out
	}
	if got, want := keys(s.List()[0]), strings.Fields("closed column doneWhen goal id later notes project pullRequest task title topic yours"); !slices.Equal(got, want) {
		t.Errorf("a card has %v, want %v", got, want)
	}
	if got, want := keys(s.Topics()[0]), strings.Fields("about id name"); !slices.Equal(got, want) {
		t.Errorf("a topic has %v, want %v", got, want)
	}
}

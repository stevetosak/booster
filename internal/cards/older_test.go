package cards

import (
	"bytes"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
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

// olderNotes are an open, a done and a sent note, and one closed a month ago.
func olderNotes() []notes.Note {
	at := func(d time.Duration) time.Time { return time.Now().Add(-d).Truncate(time.Millisecond) }
	done, long := at(time.Hour), at(30*24*time.Hour)
	return []notes.Note{
		{ID: "a1", Project: "harbor", Text: "open", Context: "the Board", Created: at(5 * time.Hour)},
		{ID: "a2", Project: "ledger", Text: "done", Created: at(4 * time.Hour), Done: &done},
		{ID: "a3", Project: "harbor", Text: "sent", Created: at(3 * time.Hour), Sent: &notes.Sent{Session: "s1", Title: "harbor", At: at(2 * time.Hour)}},
		{ID: "a4", Project: "harbor", Text: "done long ago", Created: long.Add(-time.Hour), Done: &long},
	}
}

// TestTheFirstStartTakesEveryNote: the open, the done and the sent ones come in
// as they were, the old file stays as it is and a copy of it is kept.
func TestTheFirstStartTakesEveryNote(t *testing.T) {
	dir, list := t.TempDir(), olderNotes()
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
	if !bytes.Equal(contents(t, filepath.Join(dir, notesName)), file) || !bytes.Equal(contents(t, filepath.Join(dir, notesName+notesCopy)), file) {
		t.Error("notes.json changed, or its copy is not the same")
	}
}

// TestBackFromAnOlderBooster: only what that booster added comes in. A card that is
// here keeps what it says, and one that was deleted here stays so.
func TestBackFromAnOlderBooster(t *testing.T) {
	dir, list := t.TempDir(), olderNotes()
	first := olderFile(t, dir, list...)
	s := open(t, dir, nil)
	own := add(t, s, "a card that the older booster does not know")
	must(t)(s.Edit("a1", Edit{Text: new("changed here")}))
	if err := s.Delete("a2"); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	list[0].Text, list[0].Project, list[0].Done = "changed and done there", "ledger", &now
	list[1].Text = "changed there after it was deleted here"
	// a4 is gone: that booster drops what was closed two weeks ago.
	olderFile(t, dir, list[0], list[1], list[2], notes.Note{ID: "b1", Project: "harbor", Text: "written there", Created: now})

	want := map[string]string{own.ID: "board inbox", "a1": "board inbox", "a3": "board done", "a4": "archive done", "b1": "board inbox"}
	s = again(t, s)
	samePlaces(t, "the start after it", s, want)
	if c := must(t)(s.Get("a1")); c.Notes[0].Text != "changed here" || c.Project != "harbor" {
		t.Errorf("a1 = %+v", c)
	}
	samePlaces(t, "one more start", again(t, s), want)
	if !bytes.Equal(contents(t, filepath.Join(dir, notesName+notesCopy)), first) {
		t.Error("the copy of the first start changed")
	}
}

// olderBoard writes the three files of a booster from before each card had its
// own, with what cards it has by now, and gives the cards as its Board has them.
func olderBoard(t *testing.T, dir string) (cards []Card, topics []Topic) {
	t.Helper()
	at := func(d time.Duration) time.Time { return time.Now().Add(-d).Truncate(time.Millisecond) }
	note := func(d time.Duration, text string) []Note {
		return []Note{{Text: text, Written: at(d), Context: "the Board"}}
	}
	part := func(id string, d time.Duration, text string) Card {
		return Card{ID: id, Project: "harbor", Column: Inbox, Notes: note(d, text), Topic: "70a1"}
	}
	plan := &Joined{How: ByTopic, Plan: true, At: at(time.Minute), Cards: []Card{part("a8", time.Hour, "step one"), part("a9", 2*time.Hour, "step two")}}
	cards = []Card{
		{ID: "a2", Project: "harbor", Column: Ready, Approved: new(at(time.Minute)), Notes: note(3*time.Hour, "the second of Ready"), Yours: []Part{PartPlace}},
		{ID: "a1", Project: "ledger", Column: Ready, Approved: new(at(time.Hour)), Notes: note(4*time.Hour, "the third of Ready")},
		{ID: "a3", Project: "harbor", Column: Inbox, Notes: note(5*time.Hour, "in a topic"), Topic: "70a1", Title: "In a topic", Goal: "g"},
		{ID: "a4", Project: "harbor", Column: Inbox, Notes: note(6*time.Hour, "twice"), Mark: &Mark{Kind: Duplicate, Of: "a3", Reason: "the same"}},
		{ID: "a5", Project: "ledger", Column: Done, Notes: note(7*time.Hour, "done"), Task: &Task{Project: "harbor", ID: "feat-gate"}, Closed: &Closed{How: Accepted, At: at(time.Hour), Verdict: "holds", Result: "the proof", Done: "the work"}},
		{ID: "a7", Project: "harbor", Column: Ready, Approved: new(at(time.Minute)), Title: "Gates", Notes: notesOf(plan.Cards), Topic: "70a1"},
	}
	// The Plan stands first in Ready.
	cards = append([]Card{cards[5]}, cards[:5]...)
	topics = []Topic{{ID: "70a1", Name: "Gates", About: "of the pier", Yours: []Part{PartName}}}
	old := Card{ID: "a6", Project: "harbor", Column: Done, Notes: note(40*24*time.Hour, "long ago"), Closed: &Closed{How: ByHand, At: at(30 * 24 * time.Hour)}, Archived: new(at(16 * 24 * time.Hour))}
	for name, v := range map[string]any{
		boardName:   map[string]any{"cards": cards, "topics": topics, "sorted": at(4 * time.Hour), "taken": map[string]any{"a1": map[string]string{"project": "ledger"}, "dead": map[string]string{}}},
		archiveName: map[string]any{"cards": []Card{old, cards[1]}}, // a2 was on its way back
		joinedName:  map[string]any{"joined": map[string]*Joined{"a7": plan, "gone": plan}},
	} {
		if err := jsonfile.Write(filepath.Join(dir, name), v); err != nil {
			t.Fatal(err)
		}
	}
	cards[0].Joined = plan
	return append(cards, old), topics
}

// sameAsOlder checks that a store has each card of the older one once, with all
// that it said.
func sameAsOlder(t *testing.T, when string, s *Store, cards []Card, topics []Topic) {
	t.Helper()
	got, want := map[string]Card{}, map[string]Card{}
	for _, c := range append(s.List(), s.Archive()...) {
		c.Fresh, c.Archived = false, nil
		got[c.ID] = c
	}
	for _, c := range cards {
		c.Archived = nil
		want[c.ID] = c
	}
	sameCards(t, when, got, want)
	have := s.Topics()
	for i := range have {
		have[i].Of = "" // as that booster has them
	}
	if got := have; len(got) != len(topics) || asJSON(t, got) != asJSON(t, topics) {
		t.Errorf("%s: the topics %+v, want %+v", when, got, topics)
	}
	var ready []string
	for _, c := range s.List() {
		if c.Column == Ready {
			ready = append(ready, c.ID)
		}
	}
	if fmt.Sprint(ready) != "[a7 a2 a1]" {
		t.Errorf("%s: Ready stands as %v", when, ready)
	}
}

// TestTheCardsOfAnOlderBoosterComeIn, each with all that it says, also after a
// start that was stopped at any write.
func TestTheCardsOfAnOlderBoosterComeIn(t *testing.T) {
	for writes := -1; writes < 12; writes++ {
		dir := t.TempDir()
		cards, topics := olderBoard(t, dir)
		before := map[string]string{}
		for _, name := range []string{boardName, archiveName, joinedName} {
			before[name] = string(contents(t, filepath.Join(dir, name)))
		}
		when := fmt.Sprintf("a start that was stopped after %d writes, and the next one", writes)
		if writes >= 0 {
			s := New(dir, nil, nil)
			failAfter(s, writes)
			if err := s.Load(); err != nil && !errors.Is(err, errStopped) {
				t.Fatal(err)
			}
		}
		s := open(t, dir, nil)
		sameAsOlder(t, when, s, cards, topics)
		sameAsOlder(t, when+", and one more", again(t, s), cards, topics)
		for name, b := range before {
			if string(contents(t, filepath.Join(dir, name))) != b || string(contents(t, filepath.Join(dir, name+boardCopy))) != b {
				t.Errorf("%s changed, or its copy is not the same", name)
			}
		}
		if n := s.News(); n.Own != 0 && !n.Sorted.Before(time.Now()) {
			t.Errorf("the last sort is forgotten: %+v", n)
		}
		if c := must(t)(s.Get("a2")); c.Machine == "" || c.ReadyOn != c.Machine {
			t.Errorf("a card that came in is of the machine %q and starts on %q", c.Machine, c.ReadyOn)
		}
	}
}

// TestOnlyNewCardsComeFromAnOlderBoard: that booster ran again, and changed,
// merged, deleted and wrote cards.
func TestOnlyNewCardsComeFromAnOlderBoard(t *testing.T) {
	dir := t.TempDir()
	olderBoard(t, dir)
	s := open(t, dir, nil)
	if err := s.Delete("a4"); err != nil {
		t.Fatal(err)
	}
	must(t)(s.Edit("a3", Edit{Title: new("Changed here")}))
	want := snapshot(s)

	note := func(text string) []Note { return []Note{{Text: text, Written: time.Now()}} }
	merged := &Joined{How: ByMerge, At: time.Now(), Cards: []Card{{ID: "a3", Project: "harbor", Column: Inbox, Notes: note("in a topic, as it was")}, {ID: "b2", Project: "harbor", Column: Inbox, Notes: note("new in a merge")}}}
	file := boardFile{Cards: []Card{
		{ID: "a1", Project: "ledger", Column: Inbox, Notes: note("changed there")},
		{ID: "a4", Project: "harbor", Column: Inbox, Notes: note("twice")},
		{ID: "b1", Project: "harbor", Column: Inbox, Notes: note("written there")},
		{ID: "b3", Project: "harbor", Column: Inbox, Notes: notesOf(merged.Cards)},
	}}
	if err := errors.Join(jsonfile.Write(filepath.Join(dir, boardName), file), jsonfile.Write(filepath.Join(dir, joinedName), joinedFile{Joined: map[string]*Joined{"b3": merged}})); err != nil {
		t.Fatal(err)
	}
	s = again(t, s)
	got := snapshot(s)
	for _, id := range []string{"b1", "b2"} {
		if got[id].ID != id {
			t.Errorf("the card %s did not come in", id)
		}
		delete(got, id)
	}
	sameCards(t, "what was here", got, want)
}

// TestAnOlderFileThatCannotBeRead stays where it is, for the older booster to
// find, and the log has no word of it.
func TestAnOlderFileThatCannotBeRead(t *testing.T) {
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	for name, broken := range map[string]string{
		"no JSON":      `{"cards":[{"id":"a1","notes":[{"text":"quicksilver`,
		"another type": `{"cards":[{"id":"a1","project":"harbor","notes":"quicksilver"}]}`,
		"no such time": `{"cards":[{"id":"a1","notes":[{"text":"x","written":"quicksilver"}]}]}`,
	} {
		dir := t.TempDir()
		olderFile(t, dir, olderNotes()...)
		path := filepath.Join(dir, boardName)
		if err := os.WriteFile(path, []byte(broken), 0o600); err != nil {
			t.Fatal(err)
		}
		samePlaces(t, name, open(t, dir, nil), map[string]string{"a1": "board inbox", "a2": "board done", "a3": "board done", "a4": "archive done"})
		if string(contents(t, path)) != broken {
			t.Errorf("%s: the file changed", name)
		}
		if _, err := os.Stat(path + boardCopy); err == nil {
			t.Errorf("%s: a file that cannot be read has a copy as if it came in", name)
		}
	}
	if strings.Contains(logged.String(), "quicksilver") || !strings.Contains(logged.String(), "cannot be read") {
		t.Errorf("the log:\n%s", logged.String())
	}
}

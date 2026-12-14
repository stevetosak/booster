package cards

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
)

func contents(t *testing.T, path string) []byte {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// filesIn has what the files of a folder say, by their names.
func filesIn(t *testing.T, dir string) map[string]string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, e := range entries {
		out[e.Name()] = string(contents(t, filepath.Join(dir, e.Name())))
	}
	return out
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
		if _, err := s.apply(change{}); err != nil {
			t.Fatal(err)
		}
	}
	before, files := changes.Load(), filesIn(t, s.disk.own().Dir)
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
	if now := filesIn(t, s.disk.own().Dir); !maps.Equal(now, files) {
		t.Errorf("the time that passed is written: %v, want %v", now, files)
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
	s.disk.put = func(path string, b []byte) error {
		if n--; n < 0 {
			return errStopped
		}
		return jsonfile.PutBytesDurable(path, b)
	}
}

// TestAFailedWriteChangesNothing: the store says what is on the disk.
func TestAFailedWriteChangesNothing(t *testing.T) {
	s, changes := newStore(t)
	c := add(t, s, "an idea")
	before := changes.Load()
	s.disk.put = func(string, []byte) error { return errors.New("no space left") }
	if _, err := s.Close(c.ID, Closing{}); err == nil {
		t.Error("Close with a full disk: no error")
	}
	if got, _ := s.Get(c.ID); got.Closed != nil || changes.Load() != before {
		t.Errorf("after it: %+v, %d changes", got, changes.Load()-before)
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
	if got, want := keys(s.Topics()[0]), strings.Fields("about id name of"); !slices.Equal(got, want) {
		t.Errorf("a topic has %v, want %v", got, want)
	}
}

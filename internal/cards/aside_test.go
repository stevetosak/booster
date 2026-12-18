package cards

import (
	"strings"
	"testing"
	"time"
)

// TestWhatACardHasBesideItsFile stays on this machine, and is not lost, when the Project
// that it is of goes to the other machines: in this core, in the next ones, and after a
// change of the card.
func TestWhatACardHasBesideItsFile(t *testing.T) {
	const word = "Words of the ledger"
	must := func(c Card, err error) Card {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	for _, change := range []string{"none", "an edit", "a merge"} {
		t.Run(change, func(t *testing.T) {
			h := newHomes(t)
			s := h.store("state")
			add := func(text string) string {
				return must(s.Add(Draft{Project: "beacon", Text: text, Context: word, Of: "ledger"})).ID
			}
			task := Task{Project: "ledger", ID: "words-of-ledger"}
			desk := Session{ID: "m1", Title: word, Project: "ledger"}
			open, done, sent, other := add("Coil the rope"), add("Light the lamp"), add("Mend the net"), add("Paint the buoy")
			must(s.Link(done, Links{Task: &task, PullRequest: new("https://github.com/desk/ledger/pull/7")}))
			must(s.SendBack(sent, "It has a hole", desk, task))
			must(s.Accept(done, Result{Verdict: "holds", Proof: word, Done: word}))
			if change == "a merge" {
				open = must(s.Merge([]string{open, other}, false, "")).ID
			}

			right := func(when string, s *Store) {
				t.Helper()
				for _, n := range must(s.Get(open)).Notes {
					if n.Context != word || n.Of != "ledger" {
						t.Errorf("%s: the window showed %q of %q", when, n.Context, n.Of)
					}
				}
				c := must(s.Get(done))
				if c.Notes[0].Context != word || c.Task == nil || *c.Task != task || c.PullRequest == "" || c.Closed.Result != word || c.Closed.Done != word {
					t.Errorf("%s: the closed card is %+v, %+v", when, c, c.Closed)
				}
				if b := must(s.Get(sent)).SentBack; b.Session.Title != word || b.Task != task {
					t.Errorf("%s: what was sent back is %+v", when, b)
				}
				for path, text := range h.sharedFiles() {
					if strings.Contains(text, word) {
						t.Errorf("%s: %s has words that nobody was asked about", when, path)
					}
				}
			}
			right("at first", s)
			h.syncAdd("ledger", nil)
			look(t, s)
			right("after it went", s)
			if change == "an edit" {
				must(s.Edit(open, Edit{Title: new("The rope")}))
				right("after the edit", s)
			}
			s.asked.at = time.Time{}
			look(t, s)
			right("with another answer", s)
			s = again(t, s)
			right("in the next core", s)
			right("in the one after it", again(t, s))
		})
	}
}

// TestAStateFolderThatStillHasIt: ledger went while no core ran, or while nobody said the
// places, so the state folder has the context still. The next core shows it and keeps it.
func TestAStateFolderThatStillHasIt(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	h.add(s, "beacon", "The folder is there")
	c, err := s.Add(Draft{Project: "beacon", Text: "Coil the rope", Context: "Words of the ledger", Of: "ledger"})
	if err != nil {
		t.Fatal(err)
	}
	h.syncAdd("ledger", nil)
	for _, when := range []string{"the next core", "the one after it"} {
		s = again(t, s)
		look(t, s)
		if n := s.List()[indexOf(s.List(), c.ID)].Notes[0]; n.Context != "Words of the ledger" || n.Of != "ledger" {
			t.Errorf("%s: the window showed %q of %q", when, n.Context, n.Of)
		}
		if a := s.disk.here.Asides[c.ID]; len(a.Contexts) != 1 {
			t.Errorf("%s: the state folder has %+v", when, a)
		}
	}
}

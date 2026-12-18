package cardwork

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/cards"
)

// What the Operator changes in the moment of `kalfa planner note migrate --back`: kalfa
// refuses it, since the home has no Notes any more, and its card is a file then.

// intoTheWayBack has kalfa take the Notes back right before it gets the next change. It
// refuses a new note then. A change of one that was there it would have made anew, so
// with isHeld that run ends as one that cannot take the lock.
func (h *realHome) intoTheWayBack(isHeld bool) {
	marker, held := filepath.Join(h.dir, "went-back"), ""
	if isHeld {
		held = "; cat >/dev/null; echo 'Memory home: this change was not written, because the lock cannot be taken' >&2; exit 1"
	}
	h.write("before", fmt.Sprintf(onApply, "if [ ! -f '"+marker+"' ]; then : > '"+marker+"'; ( cd /; '"+h.client.Command+"' planner note migrate --back </dev/null ) >/dev/null 2>&1"+held+"; fi"))
}

// goBack is the way back as the Operator runs it.
func (h *realHome) goBack() error {
	cmd := exec.Command(h.client.Command, "planner", "note", "migrate", "--back")
	cmd.Dir, cmd.Env = "/", h.client.Env
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("the way back: %w: %s", err, out)
	}
	return nil
}

func (h *realHome) waits() map[string]any {
	h.t.Helper()
	out := map[string]any{}
	b, err := os.ReadFile(filepath.Join(h.state(), "cards-waiting.json"))
	if os.IsNotExist(err) {
		return out
	}
	if err != nil {
		h.t.Fatal(err)
	}
	if err := json.Unmarshal(b, &out); err != nil {
		h.t.Fatal(err)
	}
	return out
}

// cardFiles are the paths of the files in the form from before the Notes with that name.
func (h *realHome) cardFiles(name string) (paths []string) {
	h.t.Helper()
	for path, form := range h.files() {
		if filepath.Base(path) == name+".json" && form == 1 {
			paths = append(paths, path)
		}
	}
	return paths
}

// timesOf counts the cards with a note of these words, and gives when it was written.
func timesOf(s *cards.Store, text string) (n int, written time.Time) {
	for _, c := range s.List() {
		for _, note := range c.Notes {
			if note.Text == text {
				n, written = n+1, note.Written
			}
		}
	}
	return n, written
}

// TestWhatWaitsIsAFileAfterTheWayBack: a note, an edit, a topic and a deletion that met
// the way back are in the files with no further move, and stay so after another change,
// in the next core, and after the move again.
func TestWhatWaitsIsAFileAfterTheWayBack(t *testing.T) {
	for _, next := range []string{"another change", "the next core"} {
		for _, project := range []string{"harbor", "ledger", "scratch"} {
			for _, what := range []string{"a note", "an edit", "a topic", "a deletion", "a merge"} {
				if project != "harbor" && (next == "the next core" || what != "a note" && what != "an edit") {
					continue // the place alone differs
				}
				t.Run(next+"/"+project+"/"+what, func(t *testing.T) {
					t.Parallel()
					h := newRealHome(t, newKalfaEnv)
					h.keepCards(true, true)
					s := h.store()
					h.move()
					s = h.store()
					add := func(text string) cards.Card {
						t.Helper()
						return must(s.Add(cards.Draft{Project: project, Text: text}))(t)
					}
					old, other := add("It was there"), add("It is another one")

					h.intoTheWayBack(what != "a note" && what != "a topic")
					var made cards.Card
					var topic cards.Topic
					met := false
					switch what {
					case "a note":
						made = add("Open the gate")
					case "an edit":
						must(s.Edit(old.ID, cards.Edit{Goal: new("It is seen")}))(t)
					case "a topic":
						topic = must(s.AddTopic(cards.Operator, old.ID, "Gates", "what opens"))(t)
						met = len(h.waits()) > 0 // the next change has kalfa asked again
						must(s.Place(old.ID, cards.Place{Topic: &topic.ID}))(t)
					case "a deletion":
						if err := s.Delete(old.ID); err != nil {
							t.Fatal(err)
						}
					case "a merge":
						made = must(s.Merge([]string{old.ID, other.ID}, false, ""))(t)
					}
					if what != "a topic" {
						met = len(h.waits()) > 0
					}
					if !met {
						t.Fatal("the change did not meet the way back")
					}

					right := func(when string, s *cards.Store, inFiles bool) {
						t.Helper()
						once := func(id, text string, at time.Time) {
							t.Helper()
							if n, written := timesOf(s, text); n != 1 || !written.Equal(at) {
								t.Errorf("%s: %q is there %d times, written %s, want once, %s", when, text, n, written, at)
							}
							if got := h.cardFiles(id); inFiles && len(got) != 1 {
								t.Errorf("%s: the card %s has the files %v", when, id, got)
							}
						}
						switch what {
						case "a note":
							once(made.ID, "Open the gate", made.Notes[0].Written)
						case "an edit":
							once(old.ID, "It was there", old.Notes[0].Written)
							if c := must(s.Get(old.ID))(t); c.Goal != "It is seen" || !slices.Contains(c.Yours, cards.PartGoal) {
								t.Errorf("%s: the edit is gone: %+v", when, c)
							}
						case "a topic":
							once(old.ID, "It was there", old.Notes[0].Written)
							list := s.Topics()
							if len(list) != 1 || list[0].Name != "Gates" || list[0].About != "what opens" || must(s.Get(old.ID))(t).Topic != topic.ID {
								t.Errorf("%s: the topics are %+v", when, list)
							}
							if got := h.cardFiles("topic-" + topic.ID); inFiles && len(got) != 1 {
								t.Errorf("%s: the topic has the files %v", when, got)
							}
						case "a deletion":
							if _, err := s.Get(old.ID); err == nil || inFiles && len(h.cardFiles(old.ID)) > 0 {
								t.Errorf("%s: the deleted card is there", when)
							}
						case "a merge":
							once(made.ID, "It was there", old.Notes[0].Written)
							once(made.ID, "It is another one", other.Notes[0].Written)
							if inFiles && len(h.cardFiles(old.ID))+len(h.cardFiles(other.ID)) > 0 {
								t.Errorf("%s: the merged cards have files of their own", when)
							}
						}
						if what != "a merge" {
							once(other.ID, "It is another one", other.Notes[0].Written)
						}
						for _, id := range []string{"aaaaaaaa", "bbbbbbbb"} {
							if _, err := s.Get(id); err != nil {
								t.Errorf("%s: %v", when, err)
							}
						}
					}
					settled := func(s *cards.Store) func() bool {
						return func() bool { return len(h.waits()) == 0 && len(s.Problems()) == 0 }
					}

					if next == "the next core" {
						s = h.store()
						right("in the next core", s, true)
						if w := h.waits(); len(w) > 0 {
							t.Errorf("in the next core %d changes wait", len(w))
						}
						h.follow(s)
					} else {
						h.follow(s)
						within(t, 5*time.Second, "what waited has its file", settled(s))
						right("after the way back", s, true)
					}
					if again := add("Coil the rope"); len(h.cardFiles(again.ID)) != 1 {
						t.Error("the next note has no file")
					}
					right("after another change", s, true)
					right("in a core after it", h.store(), true)
					h.kalfa("", "", "planner", "note", "migrate", "--yes")
					within(t, 5*time.Second, "the Notes show", func() bool { c, _ := s.Get("aaaaaaaa"); return !c.Added.IsZero() && len(s.Problems()) == 0 })
					right("after the move again", s, false)
					right("in a core after the move again", h.store(), false)
					if n, _ := timesOf(s, "Coil the rope"); n != 1 {
						t.Errorf("the next note is there %d times", n)
					}
				})
			}
		}
	}
}

// TestAWaitingChangeOfADeferredItem: what kalfa takes back to a deferred item has no card
// file. A change of it waits for the move again.
func TestAWaitingChangeOfADeferredItem(t *testing.T) {
	for _, what := range []string{"an edit", "a deletion"} {
		t.Run(what, func(t *testing.T) {
			t.Parallel()
			h := newRealHome(t, newKalfaEnv)
			h.keepCards(true, true)
			h.store()
			h.move()
			h.kalfa("harbor", "It drips", "planner", "note", "add", "--title", "Mend the tap", "--state", "deferred", "--when", "the pier is dry")
			s := h.store()
			i := slices.IndexFunc(s.List(), func(c cards.Card) bool { return c.Title == "Mend the tap" })
			if i < 0 {
				t.Fatalf("the item does not show: %+v", s.List())
			}
			id := s.List()[i].ID
			h.intoTheWayBack(true)
			if what == "an edit" {
				must(s.Edit(id, cards.Edit{Goal: new("It is dry")}))(t)
			} else if err := s.Delete(id); err != nil {
				t.Fatal(err)
			}
			h.follow(s)
			within(t, 5*time.Second, "the cards are files", func() bool { c, _ := s.Get("aaaaaaaa"); return c.Added.IsZero() })
			right := func(when string, s *cards.Store) {
				t.Helper()
				c, err := s.Get(id)
				if what == "a deletion" {
					if err == nil {
						t.Errorf("%s: the deleted item is there", when)
					}
				} else if err != nil || c.Goal != "It is dry" || c.Title != "Mend the tap" {
					t.Errorf("%s: the item is %+v, %v", when, c, err)
				}
			}
			right("after the way back", s)
			must(s.Add(cards.Draft{Project: "harbor", Text: "Coil the rope"}))(t)
			if what == "an edit" {
				must(s.Edit(id, cards.Edit{DoneWhen: new("No drop falls")}))(t)
			}
			right("after another change", s)
			right("in the next core", h.store())
			if got := h.cardFiles(id); len(got) > 0 {
				t.Errorf("the item has the card files %v", got)
			}
			if p := s.Problems(); len(p) != 1 || !strings.Contains(p[0], "nothing is lost") {
				t.Errorf("the Operator is told %q", p)
			}
			h.kalfa("", "", "planner", "note", "migrate", "--yes")
			within(t, 10*time.Second, "kalfa has what waited", func() bool { return len(h.waits()) == 0 && len(s.Problems()) == 0 })
			right("after the move again", s)
			right("in a core after it", h.store())
			if n := h.note(id); (n == nil) != (what == "a deletion") {
				t.Errorf("kalfa has the Note %v", n)
			}
		})
	}
}

// TestNotesAroundTheWayBack sends notes at many moments around the way back, each with
// another change after it, while the store runs. Each one is there once. kalfa refuses
// those that reach it while it holds the lock: they are sent soon after it starts.
func TestNotesAroundTheWayBack(t *testing.T) {
	const homes, rounds = 4, 10
	for part := range homes {
		t.Run(fmt.Sprint("home ", part), func(t *testing.T) {
			t.Parallel()
			notesAroundTheWayBack(t, rounds, func(round int) time.Duration {
				return time.Duration(round*homes+part) * 3 * time.Millisecond
			})
		})
	}
}

func notesAroundTheWayBack(t *testing.T, rounds int, after func(round int) time.Duration) {
	h := newRealHome(t, newKalfaEnv)
	h.keepCards(true, true)
	h.store()
	h.move()
	s := h.store()
	h.follow(s)
	written := map[string]time.Time{}
	add := func(text string) {
		t.Helper()
		c := must(s.Add(cards.Draft{Project: []string{"harbor", "ledger", "scratch"}[len(written)%3], Text: text}))(t)
		written[text] = c.Notes[0].Written
	}
	isNotes := func(is bool) func() bool {
		return func() bool { c, _ := s.Get("aaaaaaaa"); return c.Added.IsZero() != is && len(s.Problems()) == 0 }
	}
	met, again := 0, 0
	for i := range rounds {
		within(t, 10*time.Second, "the Notes show", isNotes(true))
		ended := make(chan error, 1)
		go func() { ended <- h.goBack() }()
		time.Sleep(after(i))
		add(fmt.Sprintf("the note %d", i))
		if len(h.waits()) > 0 {
			met++
		}
		add(fmt.Sprintf("the change after %d", i))
		// kalfa checks what it wrote, and takes a card that booster wrote in that moment for a
		// fault of its own: the Operator runs it again.
		if err := <-ended; err != nil {
			if !strings.Contains(err.Error(), "does not hold the same work as before") {
				t.Fatal(err)
			}
			again++
			if err := h.goBack(); err != nil {
				t.Fatalf("the second run: %v", err)
			}
		}
		within(t, 10*time.Second, "the cards are files", isNotes(false))
		for text, at := range written {
			if n, was := timesOf(s, text); n != 1 || !was.Equal(at) {
				t.Errorf("round %d: %q is there %d times", i, text, n)
			}
		}
		h.kalfa("", "", "planner", "note", "migrate", "--yes")
	}
	within(t, 10*time.Second, "the Notes show", isNotes(true))
	last := h.store()
	once := 0
	for text, at := range written {
		a, when := timesOf(s, text)
		b, _ := timesOf(last, text)
		if a == 1 && b == 1 && when.Equal(at) {
			once++
		} else {
			t.Errorf("at the end %q is there %d times, and %d in the next core", text, a, b)
		}
	}
	t.Logf("%d notes in %d ways back, %d of them waited for kalfa, %d are there once; kalfa ran %d times more", len(written), rounds, met, once, again)
}

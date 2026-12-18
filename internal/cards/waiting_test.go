package cards

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
)

// awayKalfa lists the Notes of the homes that have them, and takes no change.
type awayKalfa struct {
	h     *homes
	forms Forms
	notes []kalfa.Note
}

func (k *awayKalfa) ListNotes(context.Context) (kalfa.NoteList, error) {
	form := func(isNote bool) int {
		if isNote {
			return kalfa.FormNote
		}
		return 1
	}
	out := kalfa.NoteList{Machine: "laptop", Places: []kalfa.NotePlace{{Layer: kalfa.LayerMachine, Dir: k.h.rest().Dir, Form: form(k.forms.Local)}}}
	for _, p := range k.h.projects {
		if p.key != "" {
			is := p.shared && k.forms.Shared || !p.shared && k.forms.Local
			out.Places = append(out.Places, kalfa.NotePlace{Layer: kalfa.LayerProject, Key: p.key, Shared: p.shared, Dir: k.h.of(p.name).Dir, Form: form(is)})
		}
	}
	for _, n := range k.notes {
		if n.Shared && k.forms.Shared || !n.Shared && k.forms.Local {
			out.Notes = append(out.Notes, n)
		}
	}
	return out, nil
}

func (k *awayKalfa) ApplyNotes(context.Context, bool, []kalfa.Change) (kalfa.NoteList, error) {
	return kalfa.NoteList{}, errors.New("the lock cannot be taken")
}

// waitingHomes is a core whose homes have Notes: gate of harbor, which goes to the other
// machines, and tree of ledger, which stays. kalfa takes no change of them.
func waitingHomes(t *testing.T) (*homes, *awayKalfa, *Store) {
	t.Helper()
	h := newHomes(t)
	k := &awayKalfa{h: h, forms: Forms{Shared: true, Local: true}}
	for _, n := range []struct{ id, text, project string }{{"gate", "Open the gate", "harbor"}, {"tree", "Count the trees", "ledger"}} {
		at := h.of(n.project)
		b, err := json.Marshal(map[string]any{
			"id": n.id, "version": "1", "layer": "project", "key": at.Key, "shared": at.Shared, "state": "inbox",
			"words": []any{map[string]any{"text": n.text, "written": "2026-01-05T09:12:44.123456789Z"}}, "made": map[string]any{"at": "2026-01-05T09:12:44.123456789Z", "machine": "laptop"},
		})
		if err != nil {
			t.Fatal(err)
		}
		note, err := kalfa.ReadNote(b)
		if err != nil {
			t.Fatal(err)
		}
		k.notes = append(k.notes, note)
	}
	return h, k, h.waitingStore(k)
}

func (h *homes) waitingStore(k *awayKalfa) *Store {
	h.t.Helper()
	s := New(filepath.Join(h.dir, "state"), h, nil)
	s.disk.put = putQuick
	s.UseNotes(k)
	ahead := time.Duration(0)
	s.now = func() time.Time { ahead += time.Minute; return time.Now().Add(ahead) } // no wait before kalfa is asked again
	if err := s.Load(); err != nil {
		h.t.Fatal(err)
	}
	return s
}

// back has kalfa keep these homes as files again.
func (k *awayKalfa) back(t *testing.T, forms Forms) {
	t.Helper()
	for _, n := range k.notes {
		if n.Shared && k.forms.Shared && !forms.Shared || !n.Shared && k.forms.Local && !forms.Local {
			for _, p := range k.h.projects {
				if p.key == n.Key {
					text := n.Fields["words"].([]any)[0].(map[string]any)["text"].(string)
					path := filepath.Join(k.h.place(p.key, n.Shared).Dir, n.ID+".json")
					if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
						t.Fatal(err)
					}
					if err := putQuick(path, []byte(`{"schema":1,"id":"`+n.ID+`","machine":"laptop","column":"inbox","goal":"From kalfa","notes":[{"text":"`+text+`","written":"2026-01-05T09:12:44.123456789Z"}]}`)); err != nil {
						t.Fatal(err)
					}
				}
			}
		}
	}
	k.forms = forms
}

func edited(t *testing.T, s *Store, id string, e Edit) Card {
	t.Helper()
	c, err := s.Edit(id, e)
	var share *ShareError
	if errors.As(err, &share) {
		e.Share = share.Share.Yes
		c, err = s.Edit(id, e)
	}
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func waitingNames(s *Store) []string { return slices.Sorted(maps.Keys(s.disk.kalfa.waiting)) }

// TestOneHomeGoesBack: what waits for the home with files gets its file, what waits for
// the other one goes on waiting, and a card between the two is where the Operator put it.
func TestOneHomeGoesBack(t *testing.T) {
	t.Run("what stays in its home", func(t *testing.T) {
		h, k, s := waitingHomes(t)
		page, rope := h.add(s, "ledger", "Number the pages"), h.add(s, "harbor", "Coil the rope")
		edited(t, s, "tree", Edit{Title: new("The trees")})
		k.back(t, Forms{Shared: true})
		look(t, s)
		h.lies("after it", nameOfCard(page.ID), h.of("ledger"))
		if got := waitingNames(s); !slices.Equal(got, []string{rope.ID}) {
			t.Errorf("%v wait, want the rope", got)
		}
		if c, err := s.Get("tree"); err != nil || c.Title != "The trees" || c.Goal != "From kalfa" {
			t.Errorf("the edit and what the file had: %+v, %v", c, err)
		}
		sameCards(t, "the next core", snapshot(h.waitingStore(k)), snapshot(s))
	})
	t.Run("out of the home with Notes", func(t *testing.T) {
		h, k, s := waitingHomes(t)
		edited(t, s, "gate", Edit{Project: new("ledger")})
		k.back(t, Forms{Shared: true})
		look(t, s)
		h.lies("after it", "gate.json", h.of("ledger"))
		if p, waits := s.disk.kalfa.waiting["gate"]; !waits || p.Doc != nil || !p.Folder.Shared {
			t.Errorf("the Note that it left is not to go: %+v", p)
		}
		h.add(s, "ledger", "Number the pages")
		k.back(t, Forms{})
		look(t, s)
		h.lies("after the other home went back", "gate.json", h.of("ledger"))
		if c, err := s.Get("gate"); err != nil || c.Project != "ledger" || len(waitingNames(s)) > 0 {
			t.Errorf("the gate: %+v, %v, and %v wait", c, err, waitingNames(s))
		}
	})
	t.Run("to the home with Notes", func(t *testing.T) {
		h, k, s := waitingHomes(t)
		edited(t, s, "tree", Edit{Project: new("harbor")})
		k.back(t, Forms{Shared: true})
		look(t, s)
		h.add(s, "ledger", "Number the pages")
		for path := range h.all() {
			if filepath.Base(path) == "tree.json" {
				t.Errorf("the file %s would be there beside the Note", path)
			}
		}
		if p := s.disk.kalfa.waiting["tree"]; p.Doc == nil || !p.Folder.Shared || p.Doc["goal"] != "From kalfa" {
			t.Errorf("what waits for the Note: %+v", p)
		}
		if c, err := s.Get("tree"); err != nil || c.Project != "harbor" {
			t.Errorf("the tree: %+v, %v", c, err)
		}
	})
}

// TestTheWayBackWhileNobodyKnowsThePlaces: with no answer to where the cards lie nothing
// gets a file, and nothing is lost by what comes then.
func TestTheWayBackWhileNobodyKnowsThePlaces(t *testing.T) {
	h, k, s := waitingHomes(t)
	page := h.add(s, "ledger", "Number the pages")
	edited(t, s, "gate", Edit{Title: new("The gate")})
	if err := s.Delete("tree"); err != nil {
		t.Fatal(err)
	}
	h.err = errors.New("no answer")
	k.back(t, Forms{})
	look(t, s)
	right := func(when string, s *Store) {
		t.Helper()
		if _, err := s.Get("tree"); err == nil {
			t.Errorf("%s: the deleted card is there", when)
		}
		if c, err := s.Get("gate"); err != nil || c.Title != "The gate" {
			t.Errorf("%s: the gate is %+v, %v", when, c, err)
		}
		if c, err := s.Get(page.ID); err != nil || !c.Notes[0].Written.Equal(page.Notes[0].Written) {
			t.Errorf("%s: the page is %+v, %v", when, c, err)
		}
	}
	right("after it", s)
	if got := waitingNames(s); len(got) != 2 {
		t.Errorf("%v wait, want the page and the gate", got)
	}
	if p := strings.Join(s.Problems(), "\n"); !strings.Contains(p, "nothing is lost") {
		t.Errorf("the Operator is told %q", p)
	}
	if _, err := s.Shape("gate", Shape{Goal: new("It opens")}); !errors.Is(err, ErrWaits) {
		t.Errorf("an agent changes what waits: %v", err)
	}
	h.add(s, "ledger", "Count the rows")
	right("after another change", s)
	s = h.waitingStore(k)
	right("in the next core", s)
	edited(t, s, "gate", Edit{DoneWhen: new("It stands open")})
	h.err = nil
	s.asked.at = time.Time{}
	look(t, s)
	look(t, s)
	right("with an answer", s)
	h.lies("with an answer", nameOfCard(page.ID), h.of("ledger"))
	h.lies("with an answer", "gate.json", h.of("harbor"))
	if c, _ := s.Get("gate"); c.DoneWhen != "It stands open" || len(waitingNames(s)) > 0 {
		t.Errorf("the gate is %+v, and %v wait", c, waitingNames(s))
	}
}

// TestAWaitingEditOfAProjectThatWent: the Operator wrote on a card of this machine, and
// its file is in the Shared home when the edit can be made. Their words go there only
// when they change it again.
func TestAWaitingEditOfAProjectThatWent(t *testing.T) {
	h, k, s := waitingHomes(t)
	edited(t, s, "tree", Edit{Title: new("Words of this machine")})
	page := h.add(s, "ledger", "Number the pages")
	h.share("ledger")
	k.notes[1].Shared = true
	k.back(t, Forms{})
	look(t, s)
	sent := func() bool {
		return slices.ContainsFunc(slices.Collect(maps.Values(h.sharedFiles())), func(text string) bool {
			return strings.Contains(text, "Words of this machine") || strings.Contains(text, "Number the pages")
		})
	}
	h.add(s, "harbor", "Coil the rope")
	if sent() {
		t.Error("the words went to the other machines")
	}
	h.lies("after it", nameOfCard(page.ID), h.rest())
	for _, s := range []*Store{s, h.waitingStore(k)} {
		if c, err := s.Get("tree"); err != nil || c.Title != "Words of this machine" {
			t.Errorf("the edit is lost: %+v, %v", c, err)
		}
		if p := strings.Join(s.Problems(), "\n"); !strings.Contains(p, "goes to your other machines now") {
			t.Errorf("the Operator is told %q", p)
		}
		if sent() {
			t.Error("the words went to the other machines with the next core")
		}
	}
	edited(t, s, "tree", Edit{Title: new("The trees")})
	look(t, s)
	if c, err := s.Get("tree"); err != nil || c.Title != "The trees" || len(waitingNames(s)) > 0 {
		t.Errorf("changed again: %+v, %v, and %v wait", c, err, waitingNames(s))
	}
}

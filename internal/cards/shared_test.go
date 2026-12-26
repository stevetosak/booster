package cards

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/kalfa"
)

// takingKalfa is an awayKalfa that takes changes, but while it is away.
type takingKalfa struct {
	*awayKalfa
	away bool
	t    *testing.T
}

func (k *takingKalfa) ApplyNotes(_ context.Context, _ bool, doc []kalfa.Change) (kalfa.NoteList, error) {
	if k.away {
		return kalfa.NoteList{}, errors.New("the lock cannot be taken")
	}
	var out kalfa.NoteList
	for _, c := range doc {
		at := slices.IndexFunc(k.notes, func(n kalfa.Note) bool { return n.ID == c.Name() })
		fields := map[string]any{"id": c.Name(), "layer": "project"}
		if at >= 0 {
			fields = maps.Clone(k.notes[at].Fields)
			k.notes = slices.Delete(k.notes, at, at+1)
		}
		if c["remove"] != nil {
			continue
		}
		set, _ := c["set"].(object)
		if add, ok := c["add"].(object); ok {
			set = add
		}
		maps.Copy(fields, set)
		i := slices.IndexFunc(k.h.projects, func(p homeProject) bool { return p.key == fields["key"] })
		fields["shared"], fields["version"] = k.h.projects[i].shared, "after"
		b, err := json.Marshal(fields)
		if err != nil {
			k.t.Error(err)
		}
		n, err := kalfa.ReadNote(b)
		if err != nil {
			k.t.Error(err)
		}
		k.notes, out.Notes = append(k.notes, n), append(out.Notes, n)
	}
	return out, nil
}

// TestWhatGoesToTheOtherMachines: a store tells of what booster changed there, once for
// each change, and never of what came from there.
func TestWhatGoesToTheOtherMachines(t *testing.T) {
	kinds := map[string]func(t *testing.T) (*homes, *takingKalfa, *Store){
		"files": func(t *testing.T) (*homes, *takingKalfa, *Store) {
			h := newHomes(t)
			return h, nil, h.store("state")
		},
		"Notes": func(t *testing.T) (*homes, *takingKalfa, *Store) {
			h, away, s := waitingHomes(t)
			k := &takingKalfa{awayKalfa: away, t: t}
			s.UseNotes(k)
			return h, k, s
		},
	}
	for kind, start := range kinds {
		t.Run(kind, func(t *testing.T) {
			h, k, s := start(t)
			told := 0
			s.OnShared(func() { told++ })
			want := func(what string, n int) {
				t.Helper()
				if told != n {
					t.Errorf("%s: told %d times, want %d", what, told, n)
				}
				told = 0
			}
			mine := h.add(s, "harbor", "Coil the rope")
			want("a card of a Project that goes there", 1)
			must(t)(s.Edit(mine.ID, Edit{Title: new("The rope")}))
			want("its title", 1)
			look(t, s)
			want("a look after it", 0)
			local := h.add(s, "ledger", "Number the pages")
			must(t)(s.Edit(local.ID, Edit{Title: new("The pages")}))
			must(t)(s.Edit(local.ID, Edit{Project: new("orchard")}))
			want("a card that stays here", 0)
			must(t)(s.Edit(mine.ID, Edit{Project: new("ledger")}))
			want("a card that leaves them", 1)
			edited(t, s, mine.ID, Edit{Project: new("beacon")})
			want("a card that goes to them", 1)
			if err := s.Delete(mine.ID); err != nil {
				t.Fatal(err)
			}
			want("a card that is deleted", 1)

			if k == nil {
				other := h.store("other machine")
				theirs := h.add(other, "harbor", "Wash the deck")
				look(t, s)
				must(t)(other.Edit(theirs.ID, Edit{Title: new("The deck")}))
				look(t, s)
				if c := must(t)(s.Get(theirs.ID)); c.Title != "The deck" {
					t.Fatalf("what the other machine wrote: %+v", c)
				}
				want("what the other machine wrote", 0)
				// A move that was cut short there leaves the card in two folders.
				name := nameOfCard(theirs.ID)
				if err := putQuick(filepath.Join(h.of("ledger").Dir, name), contents(t, filepath.Join(h.of("harbor").Dir, name))); err != nil {
					t.Fatal(err)
				}
				look(t, s)
				h.lies("after the repair", name, h.of("harbor"))
				want("a repair", 0)
				// A mark from there that names a card of this machine alone goes off here.
				file := filepath.Join(h.of("harbor").Dir, name)
				var doc map[string]any
				if err := json.Unmarshal(contents(t, file), &doc); err != nil {
					t.Fatal(err)
				}
				doc["mark"] = map[string]any{"kind": Duplicate, "of": local.ID, "reason": "the same"}
				b, err := json.Marshal(doc)
				if err != nil {
					t.Fatal(err)
				}
				if err := putQuick(file, b); err != nil {
					t.Fatal(err)
				}
				look(t, s)
				if strings.Contains(string(contents(t, file)), local.ID) {
					t.Fatal("the mark is still in the file, so this look wrote nothing")
				}
				want("a mark that goes off", 0)
				return
			}

			k.notes[0].Version, k.notes[0].Fields["title"] = "theirs", "The gate"
			s.disk.kalfa.listed = false
			look(t, s)
			if c := must(t)(s.Get(k.notes[0].ID)); c.Title != "The gate" {
				t.Fatalf("what the other machine wrote: %+v", c)
			}
			want("what the other machine wrote", 0)
			k.away = true
			must(t)(s.Edit("gate", Edit{Goal: new("It opens")}))
			want("a change that waits for kalfa", 0)
			k.away = false
			look(t, s)
			if got := waitingNames(s); len(got) != 0 {
				t.Fatalf("%v wait", got)
			}
			want("once kalfa took it", 1)
		})
	}
}

package cardwork

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"testing"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

// TestPlaces: the places that kalfa names become the layout of the cards.
func TestPlaces(t *testing.T) {
	at := func(home, key string) kalfa.NotesPlace {
		return kalfa.NotesPlace{Key: key, Dir: "/" + home + "/" + key + "/notes", Shared: home == "shared"}
	}
	rest := kalfa.NotesPlace{Dir: "/local/notes"}
	harbor, ledger, old, gone := at("shared", "host/pier/harbor"), at("local", "host/desk/ledger"), at("local", "host/pier/harbor"), at("shared", "host/pier/gone")
	list := []project.Project{{Name: "harbor", Dir: "/src/harbor"}, {Name: "ledger", Dir: "/src/ledger"}, {Name: "scratch", Dir: "/src/scratch"}}
	var fault error
	p := Places{
		Projects: func() ([]project.Project, error) { return list, nil },
		List:     func(context.Context, ...string) (kalfa.NoteList, error) { return kalfa.NoteList{}, kalfa.ErrNoFolders },
		Notes: func(_ context.Context, folders ...string) ([]kalfa.NotesPlace, []string, error) {
			if !slices.Equal(folders, []string{"/", "/src/harbor", "/src/ledger", "/src/scratch"}) {
				t.Errorf("asked for %v", folders)
			}
			return []kalfa.NotesPlace{rest, harbor, ledger, rest}, []string{"left behind"}, fault
		},
		All: func(context.Context) ([]kalfa.NotesPlace, []string, error) {
			return []kalfa.NotesPlace{old, at("local", "host/pier/gone"), harbor, gone, rest}, []string{"left behind", "another"}, nil
		},
	}
	got, err := p.Ask(context.Background())
	want := cards.Answer{Problems: []string{"left behind", "another"}, Layout: cards.Layout{
		Homes: []cards.Home{
			{Project: "harbor", Key: harbor.Key, Folder: folderOf(harbor)},
			{Project: "ledger", Key: ledger.Key, Folder: folderOf(ledger)},
			{Project: "scratch", Folder: folderOf(rest)},
			{Project: gone.Key, Key: gone.Key, Folder: folderOf(gone)},
		},
		Rest:   folderOf(rest),
		Behind: []cards.Folder{folderOf(old), {Key: gone.Key, Dir: "/local/host/pier/gone/notes"}},
	}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("Ask: %v\n got %+v\nwant %+v", err, got, want)
	}
	before := p.Version()
	list[0].Name = "pier"
	if p.Version() == before {
		t.Error("another name is the same version")
	}
	fault = errors.New("kalfa: no such command")
	if _, err := p.Ask(context.Background()); !errors.Is(err, fault) {
		t.Errorf("Ask with an older kalfa: %v", err)
	}
	fault, rest.Shared = nil, true
	if _, err := p.Ask(context.Background()); err == nil {
		t.Error("a shared place for what has no Project: no error")
	}
}

// TestPlacesWithTheNotes: a kalfa that names the place of each folder with its Notes is
// asked once, for both.
func TestPlacesWithTheNotes(t *testing.T) {
	at := func(home, key string, folders ...string) kalfa.NotePlace {
		return kalfa.NotePlace{Layer: kalfa.LayerProject, Key: key, Dir: "/" + home + "/" + key + "/notes", Shared: home == "shared", Folders: folders}
	}
	harbor, old := at("shared", "host/pier/harbor", "/src/harbor"), at("local", "host/pier/harbor")
	ledger, gone := at("local", "host/desk/ledger", "/src/ledger"), at("shared", "host/pier/gone")
	rest := kalfa.NotePlace{Layer: kalfa.LayerMachine, Dir: "/local/notes", Folders: []string{"/", "/src/scratch"}}
	notes := kalfa.NoteList{
		Notes: []kalfa.Note{{ID: "aa"}}, Problems: []string{"left behind"},
		Places: []kalfa.NotePlace{{Layer: kalfa.LayerPersonal, Dir: "/shared/personal/notes", Shared: true}, old, harbor, ledger, gone, rest},
	}
	var fault error
	p := Places{
		Projects: func() ([]project.Project, error) {
			return []project.Project{{Name: "harbor", Dir: "/src/harbor/"}, {Name: "ledger", Dir: "/src/ledger"}, {Name: "scratch", Dir: "/src/scratch"}}, nil
		},
		List: func(_ context.Context, folders ...string) (kalfa.NoteList, error) {
			if !slices.Equal(folders, []string{"/", "/src/harbor/", "/src/ledger", "/src/scratch"}) {
				t.Errorf("asked for %v", folders)
			}
			return notes, fault
		},
		Notes: func(context.Context, ...string) ([]kalfa.NotesPlace, []string, error) {
			t.Error("kalfa notes is asked")
			return nil, nil, nil
		},
	}
	got, err := p.Ask(context.Background())
	folder := func(p kalfa.NotePlace) cards.Folder { return folderOf(notesPlaceOf(p)) }
	want := cards.Answer{Notes: &notes, Layout: cards.Layout{
		Homes: []cards.Home{
			{Project: "harbor", Key: harbor.Key, Folder: folder(harbor)},
			{Project: "ledger", Key: ledger.Key, Folder: folder(ledger)},
			{Project: "scratch", Folder: folder(rest)},
			{Project: gone.Key, Key: gone.Key, Folder: folder(gone)},
		},
		Rest:   folder(rest),
		Behind: []cards.Folder{folder(old)},
	}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("Ask: %v\n got %+v\nwant %+v", err, got, want)
	}
	fault = errors.New("the lock cannot be taken")
	if _, err := p.Ask(context.Background()); !errors.Is(err, fault) {
		t.Errorf("a list that failed: %v", err)
	}
	fault, notes.Places = nil, notes.Places[:5]
	if _, err := p.Ask(context.Background()); err == nil {
		t.Error("a folder without a place: no error")
	}
}

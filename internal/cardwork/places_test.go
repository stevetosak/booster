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

package cardwork

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

// noRepository is a folder in no repository: kalfa names the place of what has no
// Project for it.
const noRepository = "/"

// Places asks kalfa where the cards of the registered Projects lie.
type Places struct {
	Projects func() ([]project.Project, error)
	// List gives the Notes and, in the same answer, the place of the Project in each
	// folder. A kalfa that cannot do that gives kalfa.ErrNoFolders, and then the other
	// two tell the places.
	List func(ctx context.Context, folders ...string) (kalfa.NoteList, error)
	// Notes are the places of the Projects in these folders, in their order, and
	// All every place that holds something now (see kalfa.Client).
	Notes func(ctx context.Context, folders ...string) ([]kalfa.NotesPlace, []string, error)
	All   func(ctx context.Context) ([]kalfa.NotesPlace, []string, error)
}

// Version names the list of the Projects as it is now.
func (p Places) Version() string {
	list, err := p.Projects()
	if err != nil {
		return "no list"
	}
	var out []byte
	for _, p := range list {
		out = append(out, p.Name+"\x00"+p.Dir+"\x00"...) // no name and no path has a zero
	}
	return string(out)
}

// Ask has kalfa say where the cards lie.
func (p Places) Ask(ctx context.Context) (cards.Answer, error) {
	list, err := p.Projects()
	if err != nil {
		return cards.Answer{}, err
	}
	folders := []string{noRepository}
	for _, project := range list {
		folders = append(folders, project.Dir)
	}
	notes, err := p.List(ctx, folders...)
	switch {
	case errors.Is(err, kalfa.ErrNoFolders):
		return p.askApart(ctx, list, folders)
	case err != nil:
		return cards.Answer{}, err
	}
	var places, all []kalfa.NotesPlace
	for _, folder := range folders {
		place, ok := notes.PlaceOf(folder)
		if !ok {
			return cards.Answer{}, fmt.Errorf("kalfa named no place for the Notes of %s", folder)
		}
		places = append(places, notesPlaceOf(place))
	}
	for _, place := range notes.Places {
		if place.Layer == kalfa.LayerProject {
			all = append(all, notesPlaceOf(place))
		}
	}
	layout, err := layoutOf(list, places, all)
	return cards.Answer{Layout: layout, Notes: &notes}, err
}

func notesPlaceOf(p kalfa.NotePlace) kalfa.NotesPlace {
	return kalfa.NotesPlace{Key: p.Key, Dir: p.Dir, Shared: p.Shared}
}

// askApart asks a kalfa that does not name the places with its Notes.
func (p Places) askApart(ctx context.Context, list []project.Project, folders []string) (cards.Answer, error) {
	places, problems, err := p.Notes(ctx, folders...)
	if err != nil {
		return cards.Answer{}, err
	}
	all, more, err := p.All(ctx)
	if err != nil {
		return cards.Answer{}, err
	}
	for _, text := range more {
		if !slices.Contains(problems, text) {
			problems = append(problems, text)
		}
	}
	layout, err := layoutOf(list, places, all)
	return cards.Answer{Layout: layout, Problems: problems}, err
}

// layoutOf makes the layout of kalfa's answers: places has the one of what has no
// Project and then one for each Project, and all the places of Projects that kalfa
// knows of, at least each one that holds something.
func layoutOf(list []project.Project, places, all []kalfa.NotesPlace) (cards.Layout, error) {
	if places[0].Shared || places[0].Key != "" {
		return cards.Layout{}, errors.New("kalfa names a Project's place for what has no Project")
	}
	out := cards.Layout{Rest: folderOf(places[0])}
	for i, project := range list {
		place := places[i+1]
		out.Homes = append(out.Homes, cards.Home{Project: project.Name, Key: place.Key, Folder: folderOf(place)})
	}
	// A key can have two places: its home, and the one that it has left. The shared
	// one is the home of a key that no Project here has.
	slices.SortStableFunc(all, func(a, b kalfa.NotesPlace) int {
		switch {
		case a.Shared == b.Shared:
			return 0
		case a.Shared:
			return -1
		}
		return 1
	})
	for _, place := range all {
		folder := folderOf(place)
		i := slices.IndexFunc(out.Homes, func(h cards.Home) bool { return h.Key == place.Key })
		switch {
		case place.Key == "":
		case i < 0:
			out.Homes = append(out.Homes, cards.Home{Project: place.Key, Key: place.Key, Folder: folder})
		case out.Homes[i].Folder.Dir != folder.Dir:
			out.Behind = append(out.Behind, folder)
		}
	}
	return out, nil
}

func folderOf(p kalfa.NotesPlace) cards.Folder {
	return cards.Folder{Dir: p.Dir, Key: p.Key, Shared: p.Shared}
}

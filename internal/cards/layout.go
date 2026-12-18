package cards

import (
	"context"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/kalfa"
)

// Folder is one in which cards lie, one file each.
type Folder struct {
	Dir string `json:"dir"`
	// Key is the key of the Project in whose layer the folder is; none for a
	// place of this machine alone, which holds cards of any Project.
	Key string `json:"key,omitempty"`
	// Shared says that the other machines of the Operator get the folder too.
	Shared bool `json:"shared,omitempty"`
	// Personal says that it is kalfa's place for what is true everywhere. What lies
	// there is of no Project and stays there until the Operator gives it one.
	Personal bool `json:"personal,omitempty"`
}

// Home says where the cards of one Project lie.
type Home struct {
	// Project is its name on this machine, or its key when no Project here has
	// that one.
	Project string `json:"project"`
	Key     string `json:"key,omitempty"` // none for a folder in no repository
	Folder  Folder `json:"folder"`
}

// Layout is where the cards of every Project lie, as kalfa names it. A path in it
// is never made up here.
type Layout struct {
	Homes []Home `json:"homes"`
	// Rest is the place for what has no Project, and for what joins several
	// Projects of this machine. It is never shared.
	Rest Folder `json:"rest"`
	// Behind are the folders that a Project has left and that still hold cards.
	Behind []Folder `json:"behind,omitempty"`
	// Personal are kalfa's places for what is true everywhere, and Forms says in which
	// homes the cards are kalfa's Notes. Both are as kalfa said last.
	Personal []Folder `json:"personal,omitempty"`
	Forms    Forms    `json:"forms,omitzero"`
}

// Answer is what a Places says.
type Answer struct {
	Layout
	// Problems are texts for the Operator, beside those of the Notes.
	Problems []string
	// Notes are kalfa's, where it gives them in the same answer, so that they and the
	// layout are of one moment; nil where they are a question of their own.
	Notes *kalfa.NoteList
}

// Places says where the cards lie.
type Places interface {
	// Version names the list of the Projects as it is now: after a change of it,
	// Ask has another answer. It is asked often, so it must be quick.
	Version() string
	Ask(ctx context.Context) (Answer, error)
}

// where is the layout that the cards lie by now.
type where struct {
	Layout
	// own is the folder in the state folder of the instance. Cards lie there for
	// as long as nobody names another place for them.
	own Folder
	// asked says that the layout is an answer of now. An earlier one tells where
	// cards lie, and nothing new goes there.
	asked bool
}

// home finds where a Project's cards lie, by its name, or by its key where no
// Project here has it.
func (w where) home(project string) (Home, bool) {
	if i := slices.IndexFunc(w.Homes, func(h Home) bool { return strings.EqualFold(h.Project, project) }); i >= 0 {
		return w.Homes[i], true
	}
	if i := slices.IndexFunc(w.Homes, func(h Home) bool { return h.Key != "" && h.Key == project }); i >= 0 {
		return Home{Project: project, Key: project, Folder: w.Homes[i].Folder}, true
	}
	return Home{Project: project}, false
}

// remembers gives a new layout what the one before knows of a Project whose folder
// is gone or no repository any more. kalfa names the place with no Project for it,
// and what it has lies where its key says: that stays there, and stays its own.
func (l Layout) remembers(before Layout) Layout {
	for i, h := range l.Homes {
		if h.Key != "" {
			continue
		}
		k := slices.IndexFunc(before.Homes, func(o Home) bool { return o.Key != "" && strings.EqualFold(o.Project, h.Project) })
		if k < 0 {
			continue
		}
		l.Homes[i].Key = before.Homes[k].Key
		for _, o := range l.Homes {
			if o.Project == o.Key && o.Key == l.Homes[i].Key {
				l.Behind = append(l.Behind, o.Folder)
			}
		}
	}
	l.Personal, l.Forms = before.Personal, before.Forms
	// A key that has a name here needs no home of its own.
	l.Homes = slices.DeleteFunc(l.Homes, func(h Home) bool {
		return h.Project == h.Key && slices.ContainsFunc(l.Homes, func(o Home) bool { return o.Key == h.Key && o.Project != h.Project })
	})
	return l
}

// named is the Project of a key as it is called here. Where several have it, the
// name that the file gives decides; a name that is not known here shows as the
// key.
func (w where) named(key, name string) string {
	var of []Home
	for _, h := range w.Homes {
		if h.Key == key {
			of = append(of, h)
		}
	}
	for _, h := range of {
		if strings.EqualFold(h.Project, name) {
			return h.Project
		}
	}
	if len(of) == 1 {
		return of[0].Project
	}
	return key
}

// sharesKey says that another Project here has the key too, so that only a name
// tells them apart.
func (w where) sharesKey(h Home) bool {
	return h.Key != "" && slices.ContainsFunc(w.Homes, func(o Home) bool { return o.Key == h.Key && !strings.EqualFold(o.Project, h.Project) })
}

// shared says that the other machines have the Project.
func (w where) shared(project string) bool {
	h, _ := w.home(project)
	return h.Folder.Shared || h.Key != "" && slices.ContainsFunc(w.Behind, func(f Folder) bool { return f.Shared && f.Key == h.Key })
}

// kin says that a file of the Project a may have a word of the Project b: they
// are the same one, or both go to the same machines. All other files stay free of
// it, also those that lie on this machine alone: kalfa takes a Project's files to
// the shared home as they are.
func (w where) kin(a, b string) bool {
	return strings.EqualFold(a, b) || w.shared(a) && w.shared(b)
}

// folders are those that hold cards, each once.
func (w where) folders() []Folder {
	list := slices.Concat([]Folder{w.own, w.Rest}, w.Behind, w.Personal)
	for _, h := range w.Homes {
		list = append(list, h.Folder)
	}
	var out []Folder
	for _, p := range list {
		if p.Dir != "" && !slices.ContainsFunc(out, func(o Folder) bool { return o.Dir == p.Dir }) {
			out = append(out, p)
		}
	}
	return out
}

// weight says which of two files with the same card lies where it belongs.
func (w where) weight(p Folder) int {
	switch {
	case p.Shared:
		return 4
	case p.Key != "" && !slices.Contains(w.Behind, p):
		return 3
	case p.Key != "":
		return 2
	case p.Dir == w.Rest.Dir:
		return 1
	}
	return 0
}

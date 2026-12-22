// Package offers brings the repositories of kalfa's Agents to this machine.
// kalfa's Agent registry comes with its memory sync and names each repository;
// booster's Project list stays on its machine, since the paths differ. What the
// registry names and the list does not have is an offer: booster adds the
// checkout that is there, or clones one, and makes it a Project.
//
// Nothing here starts by itself: each add and each clone is one call of Take,
// which the core lets only the window make. The offers themselves cost no run of
// git or kalfa, so the feed can have them; the checkouts on the disk and the
// addresses are looked for when a window asks for the Plan of one.
package offers

import (
	"cmp"
	"fmt"
	"log"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

// Offer is a repository of the registry that no Project here has.
type Offer struct {
	Key    string   `json:"key"`    // host/owner/name
	Agents []string `json:"agents"` // the ones that own it, in the registry's order
	// Away says that the Operator put the offer away on this machine.
	Away bool `json:"away,omitempty"`
	// Clone is the one that runs, or the last one that failed.
	Clone *Clone `json:"clone,omitempty"`
}

// Clone is how a clone goes.
type Clone struct {
	Address string    `json:"address"`
	Dir     string    `json:"dir"` // where the checkout is to be
	Started time.Time `json:"started"`
	// Progress is the last line of git's own; "" before the first one.
	Progress string `json:"progress,omitempty"`
	// Failed says why it ended with no Project; "" while it runs.
	Failed string `json:"failed,omitempty"`
}

// Options are what the offers are made from.
type Options struct {
	// File keeps which offers are put away.
	File string
	// Agents are the registry's as they were read last; it must run nothing.
	Agents   func() []kalfa.Agent
	Projects *project.Registry
	// Home is the folder for a clone while there are no Projects.
	Home string
	// Env is git's environment; nil is the process's own.
	Env []string
	// OnChange runs after the offers may have changed, and OnAdded after one
	// became a Project. They must not block.
	OnChange, OnAdded func()
}

// Offers knows what is put away and what is cloned now. Its methods may run side
// by side.
type Offers struct {
	opts Options

	mu      sync.Mutex
	away    map[string]bool
	clones  map[string]*cloning // by key
	stopped bool

	slots   chan struct{}
	folders sync.Mutex
	made    map[string]bool // folders that clones made, by path; folders guards it
}

const clonesAtOnce = 3

// file is how Options.File is written.
type file struct {
	Version int      `json:"version"`
	Away    []string `json:"away"`
}

// fileVersion is the version this booster reads and writes.
const fileVersion = 1

// Open reads what is put away.
func Open(opts Options) (*Offers, error) {
	f := file{Version: fileVersion}
	if _, err := jsonfile.Read(opts.File, &f); err != nil {
		return nil, err
	}
	if f.Version != fileVersion {
		return nil, fmt.Errorf("%s: version %d, this booster reads version %d", opts.File, f.Version, fileVersion)
	}
	o := &Offers{opts: opts, away: map[string]bool{}, clones: map[string]*cloning{}, slots: make(chan struct{}, clonesAtOnce), made: map[string]bool{}}
	for _, key := range f.Away {
		o.away[key] = true
	}
	return o, nil
}

// List gives the offers, by the registry as it was read last and by the Projects.
func (o *Offers) List(projects []project.Detail) []Offer {
	out := missing(o.opts.Agents(), projects)
	o.mu.Lock()
	defer o.mu.Unlock()
	for key, c := range o.clones {
		// The Projects of before the end of a clone do not have it yet.
		if _, here := project.WithKey(key, projects); here && c.ended {
			delete(o.clones, key)
		}
	}
	for i := range out {
		out[i].Away = o.away[out[i].Key]
		if c := o.clones[out[i].Key]; c != nil {
			state := c.state
			out[i].Clone = &state
		}
	}
	return out
}

// missing are the repositories of the Agents that no Project has, in the
// registry's order, each one once. What is no plain key is left out.
func missing(agents []kalfa.Agent, projects []project.Detail) []Offer {
	out := []Offer{}
	for _, a := range agents {
		for _, key := range slices.Compact(append([]string{a.Store}, a.Repositories...)) {
			repo, ok := project.ParseKey(key)
			if !ok || has(projects, key, repo) {
				continue
			}
			i := slices.IndexFunc(out, func(x Offer) bool { return x.Key == key })
			if i < 0 {
				out, i = append(out, Offer{Key: key}), len(out)
			}
			if !slices.Contains(out[i].Agents, a.Name) {
				out[i].Agents = append(out[i].Agents, a.Name)
			}
		}
	}
	return out
}

// has tells whether a Project has the repository. A Project that git cannot read
// has no key now, as one on a disk that is away; its folder's name then says it.
func has(projects []project.Detail, key string, repo project.Repository) bool {
	if _, ok := project.WithKey(key, projects); ok {
		return true
	}
	return slices.ContainsFunc(projects, func(p project.Detail) bool {
		return p.Error != "" && filepath.Base(p.Dir) == repo.Name
	})
}

// PutAway puts the offer of a repository away on this machine, or takes it back.
// Its last failed clone is forgotten then.
func (o *Offers) PutAway(key string, away bool) error {
	if _, ok := project.ParseKey(key); !ok {
		return notPlain(key)
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	if c := o.clones[key]; away && c != nil && !c.ended {
		return fmt.Errorf("%w: %s is cloned now", project.ErrConflict, key)
	}
	next := file{Version: fileVersion, Away: []string{}}
	for k := range o.away {
		if k != key {
			next.Away = append(next.Away, k)
		}
	}
	if away {
		next.Away = append(next.Away, key)
	}
	slices.Sort(next.Away)
	if err := jsonfile.Write(o.opts.File, next); err != nil {
		return err
	}
	if away {
		o.away[key] = true
		delete(o.clones, key)
	} else {
		delete(o.away, key)
	}
	o.changed()
	return nil
}

// changed calls OnChange, and added OnAdded.
func (o *Offers) changed() {
	if o.opts.OnChange != nil {
		o.opts.OnChange()
	}
}

func (o *Offers) added() {
	if o.opts.OnAdded != nil {
		o.opts.OnAdded()
	}
}

func notPlain(key string) error {
	return fmt.Errorf("%w: %q is no plain key of a repository, as host/owner/name", project.ErrInvalid, key)
}

// Taking is the Operator's yes to an offer, with what the window said that it
// does.
type Taking struct {
	Key   string        `json:"key"`
	Way   Way           `json:"way"`
	Dir   string        `json:"dir"`
	Reach project.Reach `json:"reach"`
}

// Take does what the Operator said yes to. It adds a checkout at once and gives
// its Project; a clone only starts, and List tells how it goes.
func (o *Offers) Take(t Taking) (*project.Project, error) {
	overview, err := o.opts.Projects.Overview()
	if err != nil {
		return nil, err
	}
	if !slices.ContainsFunc(missing(o.opts.Agents(), overview.Projects), func(x Offer) bool { return x.Key == t.Key }) {
		return nil, fmt.Errorf("%w: no Agent of kalfa's registry has a repository %q that is not here", project.ErrNotFound, t.Key)
	}
	if t.Dir == "" {
		return nil, fmt.Errorf("%w: a folder is needed", project.ErrInvalid)
	}
	plan, err := o.plan(t.Key, t.Dir, t.Reach, overview.Projects)
	switch {
	case err != nil:
		return nil, err
	case plan.Refused != "":
		return nil, fmt.Errorf("%w: %s", project.ErrInvalid, plan.Refused)
	case plan.Way != t.Way:
		return nil, fmt.Errorf("%w: what is at %s changed since the window said what it does", project.ErrConflict, plan.Dir)
	case plan.Way == WayClone:
		return nil, o.begin(plan)
	}
	p, err := o.opts.Projects.Add(plan.Dir, "")
	if err != nil {
		return nil, err
	}
	log.Printf("offers: %s is the Project %s now, the checkout at %s", t.Key, p.Name, p.Dir)
	o.mu.Lock()
	delete(o.clones, t.Key)
	o.mu.Unlock()
	o.added()
	return &p, nil
}

// most gives the value that is in list most often, of two the first one;
// fallback for an empty list.
func most[T comparable](list []T, fallback T) T {
	count := map[T]int{}
	for _, v := range list {
		count[v]++
	}
	best := fallback
	for _, v := range list {
		if count[v] > count[best] {
			best = v
		}
	}
	return best
}

// parents are the folders of the Projects' main checkouts, one for each Project.
func parents(projects []project.Detail) []string {
	var out []string
	for _, p := range projects {
		out = append(out, filepath.Dir(p.Dir))
	}
	return out
}

// homeOf is the folder where a new checkout goes: the one that has most of the
// Projects.
func (o *Offers) homeOf(projects []project.Detail) string {
	var dirs []string
	for _, p := range projects {
		dirs = append(dirs, p.Dir)
	}
	return project.MostHome(dirs, cmp.Or(o.opts.Home, "/"))
}

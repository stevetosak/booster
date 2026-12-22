package offers

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/project"
)

// Way is what Take does for an offer.
type Way string

const (
	WayAdd   Way = "add"   // the checkout that is there becomes a Project
	WayClone Way = "clone" // git clones the repository first
)

// Plan is what Take would do, as the window says it before the Operator's yes.
// Refused, when set, says why it cannot be done with that folder.
type Plan struct {
	Key string `json:"key"`
	Way Way    `json:"way"`
	// Dir is the checkout that is there, or the new folder; Name is the Project's.
	Dir  string `json:"dir"`
	Name string `json:"name"`
	// Address is where a clone comes from, and Reach how it is reached.
	Address string        `json:"address,omitempty"`
	Reach   project.Reach `json:"reach,omitempty"`
	Refused string        `json:"refused,omitempty"`
}

// Plan tells what Take would do for a repository, and changes nothing. With no
// folder it finds one: that of a checkout beside the other Projects, else a new
// one where most of them are. With no reach it takes the one of the other
// Projects of the host.
func (o *Offers) Plan(key, dir string, reach project.Reach) (Plan, error) {
	overview, err := o.opts.Projects.Overview()
	if err != nil {
		return Plan{}, err
	}
	return o.plan(key, dir, reach, overview.Projects)
}

func (o *Offers) plan(key, dir string, reach project.Reach, projects []project.Detail) (Plan, error) {
	repo, ok := project.ParseKey(key)
	if !ok {
		return Plan{}, notPlain(key)
	}
	if reach != "" && reach != project.ReachSSH && reach != project.ReachHTTPS {
		return Plan{}, fmt.Errorf("%w: %q is no way to reach a host: %s or %s", project.ErrInvalid, reach, project.ReachSSH, project.ReachHTTPS)
	}
	if dir == "" {
		if dir, ok = beside(key, projects); !ok {
			dir = filepath.Join(o.homeOf(projects), repo.Name)
		}
	}
	dir = filepath.Clean(dir)
	add, err := o.opts.Projects.PlanAdd(dir)
	if err != nil {
		return Plan{}, err
	}
	_, gone := os.Lstat(dir) // a link that leads nowhere is there too
	switch {
	case errors.Is(gone, fs.ErrNotExist):
		p := Plan{Key: key, Way: WayClone, Dir: dir, Name: add.Name, Refused: add.Refused}
		remote := remoteFor(repo.Host, reach, projects)
		p.Address, p.Reach = repo.Address(remote), remote.Reach
		if p.Refused == "" {
			p.Refused = o.taken(p)
		}
		return p, nil
	case add.Way == project.WayOpen:
		return Plan{Key: key, Way: WayAdd, Dir: add.Dir, Name: add.Name, Refused: fmt.Sprintf("%s is in the Project %s", dir, add.Name)}, nil
	case isCheckout(add.Dir) && project.Key(add.Dir) == key:
		return Plan{Key: key, Way: WayAdd, Dir: add.Dir, Name: add.Name, Refused: add.Refused}, nil
	}
	return Plan{Key: key, Way: WayClone, Dir: dir, Name: add.Name, Refused: dir + " is there already and is no checkout of " + key + "; a clone goes to a new folder"}, nil
}

// Home is the folder where a new checkout goes.
func (o *Offers) Home() (string, error) {
	overview, err := o.opts.Projects.Overview()
	return o.homeOf(overview.Projects), err
}

// RemoteOf is how most Projects of a host reach it; ok is false when there are
// none.
func (o *Offers) RemoteOf(host string) (_ project.Remote, ok bool, err error) {
	overview, err := o.opts.Projects.Overview()
	if err != nil {
		return project.Remote{}, false, err
	}
	same, _ := remotesOf(host, overview.Projects)
	return most(same, project.Remote{}), len(same) > 0, nil
}

// taken says why a clone that runs is in the way of p; "" for none.
func (o *Offers) taken(p Plan) string {
	o.mu.Lock()
	defer o.mu.Unlock()
	for key, c := range o.clones {
		if key != p.Key && !c.ended && strings.EqualFold(filepath.Base(c.state.Dir), p.Name) {
			return fmt.Sprintf("%s is cloned to %s now, and two Projects cannot have the name %s", key, c.state.Dir, p.Name)
		}
	}
	return ""
}

// remoteFor is how to reach a host: as most of its Projects do. Where none is of
// that host, the others say whether it is by SSH or HTTPS; and where there are
// none at all it is HTTPS, which a public repository needs no key for.
func remoteFor(host string, reach project.Reach, projects []project.Detail) project.Remote {
	same, others := remotesOf(host, projects)
	if reach == "" {
		reach = most(same, project.DefaultRemote(most(others, project.ReachHTTPS))).Reach
	}
	same = slices.DeleteFunc(same, func(r project.Remote) bool { return r.Reach != reach })
	return most(same, project.DefaultRemote(reach))
}

func remotesOf(host string, projects []project.Detail) (same []project.Remote, others []project.Reach) {
	for _, p := range projects {
		if len(p.Worktrees) == 0 {
			continue
		}
		r, ok := project.RemoteOf(p.Dir)
		switch {
		case !ok:
		case strings.HasPrefix(p.Worktrees[0].Key, host+"/"):
			same = append(same, r)
		default:
			others = append(others, r.Reach)
		}
	}
	return same, others
}

// beside finds a checkout of the repository in the folders where the Projects
// are, by its key and not by its name.
func beside(key string, projects []project.Detail) (dir string, ok bool) {
	var seen []string
	for _, parent := range parents(projects) {
		if slices.Contains(seen, parent) {
			continue
		}
		seen = append(seen, parent)
		entries, _ := os.ReadDir(parent) // a folder that is away has none
		for _, e := range entries {
			at := filepath.Join(parent, e.Name())
			if !isCheckout(at) || project.Key(at) != key {
				continue
			}
			if main, err := project.MainCheckout(at); err == nil {
				return main, true
			}
		}
	}
	return "", false
}

func isCheckout(dir string) bool {
	_, err := os.Lstat(filepath.Join(dir, ".git"))
	return err == nil
}

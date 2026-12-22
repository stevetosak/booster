package project

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Way is what adding a folder as a Project does, as PlanAdd tells it before
// anything changes.
type Way string

const (
	WayOpen Way = "open" // the folder is in a Project already: nothing to add
	WayAdd  Way = "add"  // the repository around the folder becomes a Project
	WayInit Way = "init" // the folder gets a repository first
	WayMake Way = "make" // the folder and a repository in it are made first
)

// Plan is what Create would do with a folder. Refused, when set, says why the
// folder cannot become a Project, and Way is then empty.
type Plan struct {
	Dir     string `json:"dir"`  // the main checkout, or the folder that gets a repository
	Name    string `json:"name"` // the Project's name, or the name of the Project it is in
	Way     Way    `json:"way,omitempty"`
	Refused string `json:"refused,omitempty"`
}

// PlanAdd tells what Create would do with dir, an absolute path, and changes
// nothing.
func (r *Registry) PlanAdd(dir string) (Plan, error) {
	if !filepath.IsAbs(dir) {
		return Plan{}, fmt.Errorf("%w: %q is not an absolute path", ErrInvalid, dir)
	}
	f, err := r.load()
	if err != nil {
		return Plan{}, err
	}
	p, why := f.plan(filepath.Clean(dir))
	if why != nil {
		p.Way, p.Refused = "", reason(why)
	}
	return p, nil
}

// reason is an error's text for the Operator, without its kind in front.
func reason(err error) string {
	for _, kind := range []error{ErrInvalid, ErrConflict} {
		if errors.Is(err, kind) {
			return strings.TrimPrefix(err.Error(), kind.Error()+": ")
		}
	}
	return err.Error()
}

// Create registers the repository around dir, an absolute path, as Add does;
// when dir is in no repository, it first makes the folder if it is not there
// and a repository in it (git init, with git's own default branch). The name
// and the folder are checked before anything is made. An empty name takes
// the folder's name.
func (r *Registry) Create(dir, name string) (Project, error) {
	if !filepath.IsAbs(dir) {
		return Project{}, fmt.Errorf("%w: %q is not an absolute path", ErrInvalid, dir)
	}
	f, err := r.load()
	if err != nil {
		return Project{}, err
	}
	p, why := f.plan(filepath.Clean(dir))
	if why != nil {
		return Project{}, why
	}
	if p.Way == WayOpen {
		return Project{}, fmt.Errorf("%w: %s is in Project %s", ErrConflict, p.Dir, p.Name)
	}
	if name == "" {
		name = p.Name
	}
	if err := f.admits(Project{Name: name, Dir: p.Dir}); err != nil {
		return Project{}, err
	}
	if p.Way == WayInit || p.Way == WayMake {
		if err := MakeRepository(p.Dir); err != nil {
			return Project{}, err
		}
	}
	return r.Add(p.Dir, name)
}

// plan finds the Way for dir, a clean absolute path, or the error that
// refuses it.
func (f *registryFile) plan(dir string) (Plan, error) {
	p := Plan{Dir: dir, Name: filepath.Base(dir)}
	info, err := os.Stat(dir)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		// A repository in a repository is a mistake, not a new Project.
		if root := repoRoot(dir); root != "" {
			return p, fmt.Errorf("%w: %s is inside the repository %s", ErrInvalid, dir, root)
		}
		p.Way = WayMake
	case err != nil:
		return p, err
	case !info.IsDir():
		return p, fmt.Errorf("%w: %s is a file, not a folder", ErrInvalid, dir)
	default:
		main, err := MainCheckout(dir)
		switch {
		case errors.Is(err, ErrNotRepo):
			// A folder of repositories, such as the one that holds the
			// Projects, would hold them all in its own repository.
			if f.holdsRepositories(dir) {
				return p, fmt.Errorf("%w: %s holds repositories; a Project is one of them, or a new folder in it", ErrInvalid, dir)
			}
			p.Way = WayInit
		case err != nil:
			return p, err
		default:
			p.Dir, p.Name, p.Way = main, filepath.Base(main), WayAdd
		}
	}
	if i := f.indexDir(p.Dir); i >= 0 {
		p.Name, p.Way = f.Projects[i].Name, WayOpen
		return p, nil
	}
	return p, f.admits(Project{Name: p.Name, Dir: p.Dir})
}

// holdsRepositories tells whether dir has a repository among its folders or
// a Project's checkout anywhere below it.
func (f *registryFile) holdsRepositories(dir string) bool {
	for _, p := range f.Projects {
		if within(p.Dir, dir) {
			return true
		}
	}
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if _, err := os.Lstat(filepath.Join(dir, e.Name(), ".git")); err == nil {
			return true
		}
	}
	return false
}

// admits refuses a name that is not a Project name and a Project that
// conflicts with the list.
func (f *registryFile) admits(p Project) error {
	if err := checkName(p.Name); err != nil {
		return err
	}
	if reason := f.conflict(p); reason != "" {
		return fmt.Errorf("%w: %s", ErrConflict, reason)
	}
	return nil
}

// MakeRepository makes dir, with its parents, and a repository in it.
func MakeRepository(dir string) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	_, err := git(dir, "init", "--quiet")
	return err
}

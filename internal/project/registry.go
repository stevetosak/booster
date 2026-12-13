// Package project is booster's list of Projects. A Project is a git
// repository opened by name; its main checkout is what the registry keeps,
// and its worktrees and their kalfa project keys come from git on each read.
package project

import (
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/stevetosak/booster/internal/jsonfile"
)

var (
	ErrNotFound = errors.New("no such Project")
	ErrConflict = errors.New("conflict")
	ErrInvalid  = errors.New("invalid")
	ErrNotRepo  = errors.New("not a git repository")
	ErrBare     = errors.New("a bare repository has no main checkout")
)

// Project is one entry of the registry.
type Project struct {
	Name string `json:"name"` // unique, ignoring case
	Dir  string `json:"dir"`  // the main checkout
}

// Detail is a Project with its mark and its worktrees, the main checkout
// first.
type Detail struct {
	Project
	Mark      *Mark      `json:"mark,omitempty"` // none when the marks cannot be read or stored
	Worktrees []Worktree `json:"worktrees"`
	Error     string     `json:"error,omitempty"` // why git could not list the worktrees
}

// Import records the last import.
type Import struct {
	Dir string    `json:"dir"`
	At  time.Time `json:"at"`
}

// Overview is every Project and the last import; none means it never ran.
type Overview struct {
	Projects []Detail `json:"projects"`
	Import   *Import  `json:"import,omitempty"`
}

// fileVersion is the version of projects.json this booster reads and writes.
const fileVersion = 1

// registryFile is projects.json.
type registryFile struct {
	Version  int       `json:"version"`
	Projects []Project `json:"projects"`
	Import   *Import   `json:"import,omitempty"`
}

// Registry keeps the Projects in one JSON file. It reads the file again on
// each call, so an edit by hand counts at once, and replaces the file whole
// on each change. The Projects' marks are in a file of their own beside it.
type Registry struct {
	path       string
	mu         sync.Mutex // one change at a time in this process
	now        func() time.Time
	marksFault string // why the marks could not be read or stored the last time
}

func NewRegistry(path string) *Registry {
	return &Registry{path: path, now: time.Now}
}

// List gives the Projects alone, with no run of git.
func (r *Registry) List() ([]Project, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	f, err := r.load()
	return f.Projects, err
}

func (r *Registry) Overview() (Overview, error) {
	f, marks, err := r.loadMarked()
	if err != nil {
		return Overview{}, err
	}
	o := Overview{Projects: make([]Detail, 0, len(f.Projects)), Import: f.Import}
	for i, p := range f.Projects {
		o.Projects = append(o.Projects, describe(p, marks[i]))
	}
	return o, nil
}

// Get finds a Project by its name, ignoring case.
func (r *Registry) Get(name string) (Detail, error) {
	f, marks, err := r.loadMarked()
	if err != nil {
		return Detail{}, err
	}
	i := f.index(name)
	if i < 0 {
		return Detail{}, fmt.Errorf("%w: %s", ErrNotFound, name)
	}
	return describe(f.Projects[i], marks[i]), nil
}

// Add registers the repository around dir, an absolute path, by its main
// checkout. An empty name takes the main checkout's folder name.
func (r *Registry) Add(dir, name string) (Project, error) {
	if !filepath.IsAbs(dir) {
		return Project{}, fmt.Errorf("%w: %q is not an absolute path", ErrInvalid, dir)
	}
	main, err := MainCheckout(dir)
	if err != nil {
		return Project{}, err
	}
	if name == "" {
		name = filepath.Base(main)
	}
	if err := checkName(name); err != nil {
		return Project{}, err
	}
	p := Project{Name: name, Dir: main}
	err = r.change(func(f *registryFile) error {
		if err := f.admits(p); err != nil {
			return err
		}
		f.Projects = append(f.Projects, p)
		return nil
	})
	return p, err
}

// Remove takes a Project off the list; its files stay.
func (r *Registry) Remove(name string) error {
	return r.change(func(f *registryFile) error {
		i := f.index(name)
		if i < 0 {
			return fmt.Errorf("%w: %s", ErrNotFound, name)
		}
		f.Projects = slices.Delete(f.Projects, i, i+1)
		return nil
	})
}

// Move puts a Project at place to of the list, counted from 0; the others
// keep their order. The list's order is the Operator's: the window's rail,
// the Overview and Switch Project show the Projects in it.
func (r *Registry) Move(name string, to int) error {
	return r.change(func(f *registryFile) error {
		i := f.index(name)
		if i < 0 {
			return fmt.Errorf("%w: %s", ErrNotFound, name)
		}
		if to < 0 || to >= len(f.Projects) {
			return fmt.Errorf("%w: place %d is outside the list of %d Projects", ErrInvalid, to, len(f.Projects))
		}
		p := f.Projects[i]
		f.Projects = slices.Insert(slices.Delete(f.Projects, i, i+1), to, p)
		return nil
	})
}

// change applies edit to the file as it is now and saves the result.
func (r *Registry) change(edit func(*registryFile) error) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	f, err := r.load()
	if err != nil {
		return err
	}
	if err := edit(&f); err != nil {
		return err
	}
	return r.save(f)
}

// loadMarked gives the list and each Project's mark, also for one that came
// with an edit by hand or from an older booster.
func (r *Registry) loadMarked() (registryFile, []*Mark, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	f, err := r.load()
	if err != nil {
		return f, nil, err
	}
	return f, r.marks(f.Projects), nil
}

func (r *Registry) load() (registryFile, error) {
	f := registryFile{Version: fileVersion}
	if ok, err := jsonfile.Read(r.path, &f); err != nil || !ok {
		return f, err
	}
	if f.Version != fileVersion {
		return f, fmt.Errorf("%s: version %d, this booster reads version %d", r.path, f.Version, fileVersion)
	}
	return f, nil
}

func (r *Registry) save(f registryFile) error {
	if f.Projects == nil {
		f.Projects = []Project{}
	}
	return jsonfile.Write(r.path, f)
}

// index finds a Project by name, ignoring case; -1 when there is none.
func (f *registryFile) index(name string) int {
	return slices.IndexFunc(f.Projects, func(p Project) bool { return strings.EqualFold(p.Name, name) })
}

// conflict says why p cannot join the list, or "" when it can.
func (f *registryFile) conflict(p Project) string {
	for _, q := range f.Projects {
		if q.Dir == p.Dir {
			return fmt.Sprintf("%s is Project %s", p.Dir, q.Name)
		}
		if strings.EqualFold(q.Name, p.Name) {
			return fmt.Sprintf("the name %s is in use by %s", p.Name, q.Dir)
		}
	}
	return ""
}

func checkName(name string) error {
	if name == "" || name == "." || name == ".." || strings.Contains(name, "/") || strings.ContainsFunc(name, unicode.IsControl) {
		return fmt.Errorf("%w: %q is not a Project name", ErrInvalid, name)
	}
	return nil
}

func describe(p Project, mark *Mark) Detail {
	d := Detail{Project: p, Mark: mark, Worktrees: []Worktree{}}
	list, err := Worktrees(p.Dir)
	if err != nil {
		d.Error = err.Error()
		return d
	}
	d.Worktrees = list
	return d
}

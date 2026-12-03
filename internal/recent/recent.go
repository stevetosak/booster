// Package recent keeps what the Operator used last in the window: the
// sessions shown, the files shown in the code room and the folders that new
// sessions started in, each newest first. The core keeps the list per
// instance in a file, so it outlives a restart of the window and of the core.
package recent

import (
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
)

// The most of each kind that the list keeps.
const (
	MaxSessions = 30
	MaxFiles    = 50
	MaxFolders  = 20
)

// ErrInvalid means a file or folder that is not an absolute checkout and a
// relative path in it.
var ErrInvalid = errors.New("invalid recent entry")

// Session is a session that a window showed.
type Session struct {
	ID string    `json:"id"`
	At time.Time `json:"at"`
}

// File is a file that the code room showed, in one checkout of a Project.
type File struct {
	Project string    `json:"project"`
	Dir     string    `json:"dir"`  // the checkout
	Path    string    `json:"path"` // relative to the checkout, with slashes
	At      time.Time `json:"at"`
}

// Folder is a folder that a new session started in.
type Folder struct {
	Dir string    `json:"dir"`
	At  time.Time `json:"at"`
}

// List is the whole list, each kind newest first.
type List struct {
	Sessions []Session `json:"sessions"`
	Files    []File    `json:"files"`
	Folders  []Folder  `json:"folders"`
}

// Store keeps the list in a file and writes it whole at each change.
type Store struct {
	mu   sync.Mutex
	path string
	list List
	now  func() time.Time
}

// Open reads the list at path; with no file it starts empty. A file that
// cannot be read is kept beside it, and the list starts empty.
func Open(path string) (*Store, error) {
	s := &Store{path: path, now: time.Now}
	if _, err := jsonfile.Read(path, &s.list); err != nil {
		aside := fmt.Sprintf("%s.bad-%d", path, time.Now().Unix())
		if rerr := os.Rename(path, aside); rerr != nil {
			return nil, errors.Join(err, rerr)
		}
		log.Printf("recent: %v; the file is kept as %s and the list starts empty", err, aside)
		s.list = List{}
	}
	return s, nil
}

// List gives a copy of the list.
func (s *Store) List() List {
	s.mu.Lock()
	defer s.mu.Unlock()
	return List{
		Sessions: append([]Session{}, s.list.Sessions...),
		Files:    append([]File{}, s.list.Files...),
		Folders:  append([]Folder{}, s.list.Folders...),
	}
}

// Session puts a session first.
func (s *Store) Session(id string) error {
	if id == "" {
		return fmt.Errorf("%w: no session", ErrInvalid)
	}
	return s.change(func(l *List, now time.Time) {
		l.Sessions = first(l.Sessions, Session{ID: id, At: now}, func(e Session) bool { return e.ID == id }, MaxSessions)
	})
}

// File puts a file of a checkout first.
func (s *Store) File(project, dir, path string) error {
	if project == "" || !filepath.IsAbs(dir) || path == "" || filepath.IsAbs(path) {
		return fmt.Errorf("%w: file %q in %q of %q", ErrInvalid, path, dir, project)
	}
	dir = filepath.Clean(dir)
	return s.change(func(l *List, now time.Time) {
		same := func(e File) bool { return e.Dir == dir && e.Path == path }
		l.Files = first(l.Files, File{Project: project, Dir: dir, Path: path, At: now}, same, MaxFiles)
	})
}

// Folder puts a folder first.
func (s *Store) Folder(dir string) error {
	if !filepath.IsAbs(dir) {
		return fmt.Errorf("%w: folder %q", ErrInvalid, dir)
	}
	dir = filepath.Clean(dir)
	return s.change(func(l *List, now time.Time) {
		l.Folders = first(l.Folders, Folder{Dir: dir, At: now}, func(e Folder) bool { return e.Dir == dir }, MaxFolders)
	})
}

func (s *Store) change(edit func(l *List, now time.Time)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	edit(&s.list, s.now())
	return jsonfile.Write(s.path, s.list)
}

// first puts e at the front of list, drops the entry it replaces and keeps at
// most max entries.
func first[T any](list []T, e T, same func(T) bool, max int) []T {
	list = slices.DeleteFunc(slices.Clone(list), same)
	list = append([]T{e}, list...)
	return list[:min(len(list), max)]
}

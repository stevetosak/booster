// Package settings keeps the Operator's settings: one JSON file that a
// window changes a key at a time and that the Operator may edit by hand. A
// schema checks each version of it. A file with a fault is never used and
// never written over: the last good settings stay in use, and the fault goes
// to the windows until the Operator fixes it.
package settings

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"

	"github.com/stevetosak/booster/internal/jsonfile"
)

var (
	// ErrInvalid means a change that the schema refuses.
	ErrInvalid = errors.New("invalid settings")
	// ErrFaulty means a change while the file on the disk has a fault.
	ErrFaulty = errors.New("the settings file has a fault")
)

// settle is how long the watch gathers the events of one save: an editor
// writes, renames and changes the mode of a file in a burst.
const settle = 150 * time.Millisecond

// State is what a window gets: the settings in use, and why the file on the
// disk is not in use when it is not.
type State struct {
	Settings json.RawMessage `json:"settings"`
	Fault    string          `json:"fault,omitempty"`
}

// Store holds the settings of an instance and watches their file.
type Store struct {
	path  string
	watch *fsnotify.Watcher // nil when the folder cannot be watched

	mu    sync.Mutex
	disk  []byte // the file at the last read or write; nil when there is none
	good  object // the settings in use: the last file without a fault
	fault string // why the file on the disk is not in use; "" when it is
	timer *time.Timer
	subs  map[chan State]struct{}
}

// Open reads the settings at path and starts to watch the file. There is no
// file before the first change. A file with a fault leaves the settings
// empty, and the fault in the State.
func Open(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	s := &Store{path: path, good: object{values: map[string]json.RawMessage{}}, subs: map[chan State]struct{}{}}
	s.mu.Lock()
	s.load(s.readFile())
	s.mu.Unlock()
	w, err := fsnotify.NewWatcher()
	if err == nil {
		err = w.Add(filepath.Dir(path)) // the folder: a save renames a new file over the old one
	}
	if err != nil {
		log.Printf("settings: a hand edit of %s is seen only at the next change: %v", path, err)
		if w != nil {
			_ = w.Close()
		}
		return s, nil
	}
	s.watch = w
	go s.run()
	return s, nil
}

// Close ends the watch.
func (s *Store) Close() {
	if s.watch != nil {
		_ = s.watch.Close()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.timer != nil {
		s.timer.Stop()
	}
}

// State gives the settings in use and the file's fault.
func (s *Store) State() State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state()
}

// Value gives a setting in use, or the schema's default when the settings do
// not name it; nil when neither does.
func (s *Store) Value(key string) json.RawMessage {
	s.mu.Lock()
	defer s.mu.Unlock()
	if v, ok := s.good.values[key]; ok {
		return v
	}
	return defaults[key]
}

// Get decodes a setting in use, or its default. A value that does not decode
// into T gives the default; the schema has checked it, so that is a fault of
// the caller's T.
func Get[T any](s *Store, key string) T {
	var v T
	if err := json.Unmarshal(s.Value(key), &v); err != nil {
		var d T
		if json.Unmarshal(defaults[key], &d) == nil {
			return d
		}
	}
	return v
}

// Subscribe gives the State and then each new one; a subscriber that falls
// behind gets only the newest. stop ends it.
func (s *Store) Subscribe() (states <-chan State, stop func()) {
	c := make(chan State, 1)
	s.mu.Lock()
	defer s.mu.Unlock()
	c <- s.state()
	s.subs[c] = struct{}{}
	return c, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.subs, c)
	}
}

// Set writes one key and keeps the others, and their order, as they are.
func (s *Store) Set(key string, value json.RawMessage) error {
	if !json.Valid(value) {
		return fmt.Errorf("%w: %s is not JSON", ErrInvalid, key)
	}
	return s.change(func(o object) object { return o.with(key, value) })
}

// Remove takes a key out, so that its defaults hold again.
func (s *Store) Remove(key string) error {
	return s.change(func(o object) object { return o.without(key) })
}

// change applies edit to the settings of the file as it is now, so that a
// hand edit the watch has not reported yet is kept, and writes the result.
func (s *Store) change(edit func(object) object) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.load(s.readFile()) {
		defer s.publish()
	}
	if s.fault != "" {
		return fmt.Errorf("%w: %s", ErrFaulty, s.fault)
	}
	next, err := read(edit(s.good).file())
	if err != nil {
		return fmt.Errorf("%w: %v", ErrInvalid, err)
	}
	b := next.file()
	if bytes.Equal(b, s.disk) {
		return nil
	}
	if err := jsonfile.WriteBytes(s.path, b); err != nil {
		return err
	}
	s.disk, s.good = b, next
	s.publish()
	return nil
}

// readFile reads the file; nil when there is none.
func (s *Store) readFile() fileRead {
	b, err := os.ReadFile(s.path)
	if errors.Is(err, fs.ErrNotExist) {
		return fileRead{}
	}
	return fileRead{b: b, err: err}
}

type fileRead struct {
	b   []byte
	err error
}

// load takes the file as read, and tells whether the State changed. Only a
// file without a fault changes the settings.
func (s *Store) load(f fileRead) bool {
	if f.err != nil {
		s.disk = nil // unknown: the next read of any content is taken
		return s.setFault(f.err.Error())
	}
	if s.disk != nil && bytes.Equal(f.b, s.disk) || s.disk == nil && f.b == nil && s.fault == "" {
		return false // the file as known: the core's own write, or no change
	}
	s.disk = f.b
	o, err := read(f.b)
	if err != nil {
		return s.setFault(err.Error())
	}
	changed := s.fault != "" || !bytes.Equal(o.compact(), s.good.compact())
	s.good, s.fault = o, ""
	return changed
}

func (s *Store) setFault(fault string) bool {
	fault = filepath.Base(s.path) + ": " + fault
	if fault == s.fault {
		return false
	}
	s.fault = fault
	return true
}

func (s *Store) state() State {
	return State{Settings: s.good.compact(), Fault: s.fault}
}

// publish gives the State to each subscriber; only the newest counts.
func (s *Store) publish() {
	st := s.state()
	for c := range s.subs {
		select {
		case <-c:
		default:
		}
		c <- st
	}
}

func (s *Store) run() {
	name := filepath.Base(s.path)
	for {
		select {
		case e, ok := <-s.watch.Events:
			if !ok {
				return
			}
			if filepath.Base(e.Name) == name {
				s.readSoon()
			}
		case _, ok := <-s.watch.Errors:
			if !ok {
				return
			}
			s.readSoon() // events were lost: read it again to be sure
		}
	}
}

// readSoon reads the file once the events of a save settle.
func (s *Store) readSoon() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.timer != nil {
		return
	}
	s.timer = time.AfterFunc(settle, func() {
		f := s.readFile()
		s.mu.Lock()
		defer s.mu.Unlock()
		s.timer = nil
		if s.load(f) {
			s.publish()
		}
	})
}

// Package notes keeps the Operator's notes: ideas written down in booster, in
// the Operator's own words, for an agent to do. A note is raw input. It stays
// open until it is sent to an agent session, and from there the agent's own
// work carries it. The core keeps the notes of an instance in one file.
package notes

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
)

var (
	ErrNotFound = errors.New("no such note")
	ErrInvalid  = errors.New("invalid note")
	ErrSent     = errors.New("the note was sent already")
)

// keepSent is how long a sent note stays in the list.
const keepSent = 14 * 24 * time.Hour

// Note is one idea, as the Operator wrote it.
type Note struct {
	ID      string `json:"id"`
	Project string `json:"project"`
	Text    string `json:"text"`
	// Context is what the window showed when the note was written.
	Context string    `json:"context,omitempty"`
	Created time.Time `json:"created"`
	Sent    *Sent     `json:"sent,omitempty"`
}

// Sent is the agent session that got a note.
type Sent struct {
	Session string    `json:"session"`
	Title   string    `json:"title"` // the session's title then
	At      time.Time `json:"at"`
}

// Prompt is the note as an agent gets it. The frame tells the agent where it
// comes from, and it begins with a letter, so that no agent reads a first
// prompt as an option, a file or one of its commands.
func Prompt(n Note) string {
	head := "The Operator's note, written in booster"
	if n.Context != "" {
		head += " while the window showed " + n.Context
	}
	return head + ":\n\n" + n.Text
}

type file struct {
	Notes []Note `json:"notes"`
}

// Store holds the notes and writes each change to its file at once.
type Store struct {
	path     string
	onChange func()
	now      func() time.Time

	sending sync.Mutex // one send at a time, so that a note goes out once

	mu    sync.Mutex
	notes []Note
}

// Open reads the notes at path; there is no file before the first note. A
// file that cannot be read is kept beside it and the list starts empty, so
// that the core still starts. onChange runs after each change.
func Open(path string, onChange func()) (*Store, error) {
	if onChange == nil {
		onChange = func() {}
	}
	s := &Store{path: path, onChange: onChange, now: time.Now}
	var f file
	if _, err := jsonfile.Read(path, &f); err != nil {
		aside := fmt.Sprintf("%s.bad-%d", path, time.Now().Unix())
		if rerr := os.Rename(path, aside); rerr != nil {
			return nil, errors.Join(err, rerr)
		}
		log.Printf("notes: %v; the file is kept as %s and the list starts empty", err, aside)
	}
	s.notes = f.Notes
	return s, nil
}

// List gives the notes, the oldest first: every open one, and the sent ones
// of the last two weeks.
func (s *Store) List() []Note {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.kept(s.notes)
}

func (s *Store) kept(all []Note) []Note {
	since := s.now().Add(-keepSent)
	out := make([]Note, 0, len(all))
	for _, n := range all {
		if n.Sent == nil || n.Sent.At.After(since) {
			out = append(out, n)
		}
	}
	return out
}

// Add keeps a new note. Its text is kept as written, without the blank space
// around it.
func (s *Store) Add(project, text, context string) (Note, error) {
	n := Note{ID: newID(), Project: project, Text: strings.TrimSpace(text), Context: context, Created: s.now()}
	if err := check(n); err != nil {
		return Note{}, err
	}
	return n, s.change(func(all []Note) ([]Note, error) { return append(all, n), nil })
}

// Edit changes the text and the Project of an open note.
func (s *Store) Edit(id, project, text string) (Note, error) {
	var out Note
	err := s.change(func(all []Note) ([]Note, error) {
		i, err := find(all, id)
		if err != nil {
			return nil, err
		}
		if all[i].Sent != nil {
			return nil, ErrSent
		}
		n := all[i]
		n.Project, n.Text = project, strings.TrimSpace(text)
		if err := check(n); err != nil {
			return nil, err
		}
		all[i], out = n, n
		return all, nil
	})
	return out, err
}

// Remove deletes a note.
func (s *Store) Remove(id string) error {
	return s.change(func(all []Note) ([]Note, error) {
		i, err := find(all, id)
		if err != nil {
			return nil, err
		}
		return slices.Delete(all, i, i+1), nil
	})
}

// Send gives an open note to deliver, and marks it sent only when deliver
// succeeds: a note whose delivery fails stays open, to be sent again.
func (s *Store) Send(id string, deliver func(Note) (Sent, error)) (Note, error) {
	s.sending.Lock()
	defer s.sending.Unlock()
	s.mu.Lock()
	i, err := find(s.notes, id)
	var n Note
	if err == nil {
		n = s.notes[i]
	}
	s.mu.Unlock()
	if err != nil {
		return Note{}, err
	}
	if n.Sent != nil {
		return Note{}, ErrSent
	}
	sent, err := deliver(n)
	if err != nil {
		return Note{}, err
	}
	n.Sent = &sent
	err = s.change(func(all []Note) ([]Note, error) {
		i, err := find(all, id)
		if err != nil {
			return nil, err
		}
		all[i] = n
		return all, nil
	})
	if errors.Is(err, ErrNotFound) {
		return n, nil // removed while it went out; the agent has it
	}
	return n, err
}

// change applies edit to a copy of the notes, writes the result and only then
// keeps it, so that the list and the file agree.
func (s *Store) change(edit func([]Note) ([]Note, error)) error {
	s.mu.Lock()
	next, err := edit(slices.Clone(s.notes))
	if err == nil {
		next = s.kept(next)
		err = jsonfile.Write(s.path, file{Notes: next})
	}
	if err == nil {
		s.notes = next
	}
	s.mu.Unlock()
	if err == nil {
		s.onChange()
	}
	return err
}

func check(n Note) error {
	switch {
	case n.Project == "":
		return fmt.Errorf("%w: it has no Project", ErrInvalid)
	case n.Text == "":
		return fmt.Errorf("%w: it has no text", ErrInvalid)
	}
	return nil
}

func find(all []Note, id string) (int, error) {
	i := slices.IndexFunc(all, func(n Note) bool { return n.ID == id })
	if i < 0 {
		return -1, fmt.Errorf("%w: %q", ErrNotFound, id)
	}
	return i, nil
}

func newID() string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

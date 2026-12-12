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
	ErrDone     = errors.New("the note is marked done")
)

// keepClosed is how long a note that was sent or marked done stays in the list.
const keepClosed = 14 * 24 * time.Hour

// Note is one idea, as the Operator wrote it.
type Note struct {
	ID      string `json:"id"`
	Project string `json:"project"`
	Text    string `json:"text"`
	// Context is what the window showed when the note was written.
	Context string    `json:"context,omitempty"`
	Created time.Time `json:"created"`
	Sent    *Sent     `json:"sent,omitempty"`
	// Done is when the Operator marked the note done. A booster from before it
	// leaves it out, and shows the note as an open one.
	Done *time.Time `json:"done,omitempty"`
}

// checkOpen refuses a note that was sent or marked done.
func (n Note) checkOpen() error {
	switch {
	case n.Sent != nil:
		return ErrSent
	case n.Done != nil:
		return ErrDone
	}
	return nil
}

// closedBefore reports whether the note was sent or marked done before t.
func (n Note) closedBefore(t time.Time) bool {
	return n.Sent != nil && !n.Sent.At.After(t) || n.Done != nil && !n.Done.After(t)
}

// Sent is the agent session that got a note.
type Sent struct {
	Session string    `json:"session"`
	Title   string    `json:"title"` // the session's title then
	At      time.Time `json:"at"`
}

// Prompt is one note, or several in their order, as an agent gets them. The
// frame tells the agent where each one comes from, and it begins with a letter,
// so that no agent reads a first prompt as an option, a file or one of its
// commands.
func Prompt(list ...Note) string {
	if len(list) == 1 {
		return "The Operator's note, written in booster" + whileShowing(list[0]) + ":\n\n" + list[0].Text
	}
	parts := []string{fmt.Sprintf("The Operator's %d notes, written in booster.", len(list))}
	for i, n := range list {
		parts = append(parts, fmt.Sprintf("Note %d of %d, for the Project %s, written%s:", i+1, len(list), n.Project, whileShowing(n)), n.Text)
	}
	return strings.Join(parts, "\n\n")
}

func whileShowing(n Note) string {
	if n.Context == "" {
		return ""
	}
	return " while the window showed " + n.Context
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

// List gives the notes, the oldest first: every open one, and those that were
// sent or marked done in the last two weeks.
func (s *Store) List() []Note {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.kept(s.notes)
}

func (s *Store) kept(all []Note) []Note {
	since := s.now().Add(-keepClosed)
	out := make([]Note, 0, len(all))
	for _, n := range all {
		if !n.closedBefore(since) {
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
	return s.changeOne(id, func(n *Note) error {
		if err := n.checkOpen(); err != nil {
			return err
		}
		n.Project, n.Text = project, strings.TrimSpace(text)
		return check(*n)
	})
}

// MarkDone takes a note out of the open ones without an agent. It stays in the
// list as a sent one does, so that Reopen can bring it back. A second call, as
// a double click makes one, changes nothing.
func (s *Store) MarkDone(id string) (Note, error) {
	return s.changeOne(id, func(n *Note) error {
		if n.Sent != nil {
			return ErrSent
		}
		if n.Done == nil {
			now := s.now()
			n.Done = &now
		}
		return nil
	})
}

// Reopen brings back a note that was marked done, as it was.
func (s *Store) Reopen(id string) (Note, error) {
	return s.changeOne(id, func(n *Note) error {
		if n.Sent != nil {
			return ErrSent
		}
		n.Done = nil
		return nil
	})
}

// Remove deletes a note for good.
func (s *Store) Remove(id string) error {
	return s.change(func(all []Note) ([]Note, error) {
		i, err := find(all, id)
		if err != nil {
			return nil, err
		}
		return slices.Delete(all, i, i+1), nil
	})
}

// Send gives open notes to deliver, all in one and in the order of ids, and
// marks them sent only when deliver succeeds. It is all of them or none: a
// note that is gone, sent or done refuses the rest, and a failed delivery
// leaves every one open, to be sent again.
func (s *Store) Send(ids []string, deliver func([]Note) (Sent, error)) ([]Note, error) {
	s.sending.Lock()
	defer s.sending.Unlock()
	list, err := s.openNotes(ids)
	if err != nil {
		return nil, err
	}
	sent, err := deliver(list)
	if err != nil {
		return nil, err
	}
	for i := range list {
		list[i].Sent = &sent
	}
	return list, s.change(func(all []Note) ([]Note, error) {
		for _, n := range list {
			// One that was removed while it went out stays so; the agent has it.
			if i, err := find(all, n.ID); err == nil {
				all[i] = n
			}
		}
		return all, nil
	})
}

// openNotes gives the notes of ids in that order, when each one is open.
func (s *Store) openNotes(ids []string) ([]Note, error) {
	if len(ids) == 0 {
		return nil, fmt.Errorf("%w: none was named", ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	list := make([]Note, 0, len(ids))
	for i, id := range ids {
		if slices.Contains(ids[:i], id) {
			return nil, fmt.Errorf("%w: %q is named twice", ErrInvalid, id)
		}
		at, err := find(s.notes, id)
		if err == nil {
			err = s.notes[at].checkOpen()
		}
		if err != nil && len(ids) > 1 {
			return nil, fmt.Errorf("none of the %d notes went out, since one of them cannot: %w", len(ids), err)
		}
		if err != nil {
			return nil, err
		}
		list = append(list, s.notes[at])
	}
	return list, nil
}

// changeOne applies edit to one note and gives it as it is then.
func (s *Store) changeOne(id string, edit func(*Note) error) (Note, error) {
	var out Note
	err := s.change(func(all []Note) ([]Note, error) {
		i, err := find(all, id)
		if err != nil {
			return nil, err
		}
		if err := edit(&all[i]); err != nil {
			return nil, err
		}
		out = all[i]
		return all, nil
	})
	return out, err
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

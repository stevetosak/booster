// Package notes is the form of a note: an idea written down in booster, in the
// Operator's own words, for an agent to do. The core keeps each one as a card
// (package cards); the window's Notes get them in this form, an agent gets them
// as a Prompt, and a booster from before the cards kept them in a file of it.
package notes

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

var (
	ErrNotFound = errors.New("no such note")
	ErrInvalid  = errors.New("invalid note")
	ErrSent     = errors.New("the note was sent already")
	ErrDone     = errors.New("the note is marked done")
)

// Note is one idea, as the Operator wrote it.
type Note struct {
	ID      string `json:"id"`
	Project string `json:"project"`
	Text    string `json:"text"`
	// Context is what the window showed when the note was written.
	Context string    `json:"context,omitempty"`
	Created time.Time `json:"created"`
	Sent    *Sent     `json:"sent,omitempty"`
	// Done is when the Operator marked the note done.
	Done *time.Time `json:"done,omitempty"`
}

// Sent is the agent session that got a note.
type Sent struct {
	Session string    `json:"session"`
	Title   string    `json:"title"` // the session's title then
	At      time.Time `json:"at"`
}

// Parse reads the notes of b, a file that a booster from before the cards
// wrote.
func Parse(b []byte) ([]Note, error) {
	var f struct {
		Notes []Note `json:"notes"`
	}
	err := json.Unmarshal(b, &f)
	return f.Notes, err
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

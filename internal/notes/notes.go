// Package notes reads what a booster from before the cards kept: an idea of the
// Operator's, in their own words, for an agent to do. The core keeps each one
// as a card (package cards).
package notes

import (
	"encoding/json"
	"time"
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

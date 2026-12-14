package cards

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"os"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/notes"
)

// What older boosters keep in the state folder. Such a booster may run again in
// the same folder, so its files stay as they are for it, with a copy of each as it
// was when it first came in. From then on only what it adds comes in: of a card
// that is here already the file of its own counts, whatever the older file says.

const (
	// The cards of a booster from before each one had a file: those of the Board
	// with the topics, those that left it, and what some of them were made of.
	boardName   = "cards.json"
	archiveName = "cards-archive.json"
	joinedName  = "cards-joined.json"
	// notesName has the notes of a booster from before the cards.
	notesName = "notes.json"

	boardCopy = ".before-files"
	notesCopy = ".before-cards"
)

type (
	boardFile struct {
		Cards  []Card    `json:"cards"`
		Topics []Topic   `json:"topics"`
		Sorted time.Time `json:"sorted,omitzero"`
		// Taken has the ids of the notes that came in as these cards, also of those
		// that the Operator deleted since.
		Taken map[string]any `json:"taken,omitempty"`
	}
	archiveFile struct {
		Cards []Card `json:"cards"`
	}
	// joinedFile has the other cards by the id of the one that they became.
	joinedFile struct {
		Joined map[string]*Joined `json:"joined"`
	}
)

// older is what an older booster keeps.
type older struct {
	cards  []Card
	topics []Topic
	taken  map[string]any // of notes
	sorted time.Time
	notes  []notes.Note
}

// older reads the files of an older booster. One that cannot be read stays as it
// is, for that booster and for the next start.
func (d *disk) older() (older, error) {
	var board boardFile
	var archive archiveFile
	var joined joinedFile
	var list []notes.Note
	err := errors.Join(
		d.readOlder(boardName, boardCopy, into(&board)),
		d.readOlder(archiveName, boardCopy, into(&archive)),
		d.readOlder(joinedName, boardCopy, into(&joined)),
		d.readOlder(notesName, notesCopy, func(b []byte) (err error) {
			list, err = notes.Parse(b)
			return err
		}),
	)
	out := older{cards: board.Cards, topics: board.Topics, taken: board.Taken, sorted: board.Sorted, notes: list}
	for _, c := range archive.Cards {
		// One in both files is on its way between them, and the Board's is right.
		if indexOf(board.Cards, c.ID) < 0 {
			out.cards = append(out.cards, c)
		}
	}
	for i := range out.cards {
		out.cards[i].Joined = joined.Joined[out.cards[i].ID]
	}
	return out, err
}

// into reads JSON to v, which stays empty where the form is another one.
func into[T any](v *T) func([]byte) error {
	return func(b []byte) error {
		var read T
		err := json.Unmarshal(b, &read)
		if err == nil {
			*v = read
		}
		return err
	}
}

// readOlder reads one file and keeps a copy of it the first time.
func (d *disk) readOlder(name, copySuffix string, read func([]byte) error) error {
	b, err := os.ReadFile(d.path(name))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err == nil {
		err = read(b)
	}
	if err != nil {
		log.Printf("cards: %s cannot be read: %s; nothing of it comes in", d.path(name), fault(err))
		return nil
	}
	if _, err := os.Lstat(d.path(name + copySuffix)); !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return jsonfile.WriteBytesDurable(d.path(name+copySuffix), b)
}

// take brings in what an older booster has and was never here, and says how many
// cards came.
func (s *state) take(o older) (came int) {
	if s.taken == nil {
		s.taken = map[string]bool{}
	}
	if s.sorted.IsZero() {
		s.sorted = o.sorted
	}
	for _, t := range o.topics {
		if _, err := s.topic(t.ID); err != nil && !s.taken[t.ID] {
			s.topics = append(s.topics, t)
		}
		s.taken[t.ID] = true
	}
	for id := range o.taken { // a note that became a card of cards.json, or was deleted there
		if !hasCard(o.cards, id) {
			s.taken[id] = true
		}
	}
	for _, c := range o.cards {
		came += s.takeCard(c)
	}
	for _, n := range o.notes {
		came += s.takeCard(fromNote(n))
	}
	return came
}

func hasCard(list []Card, id string) bool {
	for i := range list {
		if list[i].holds(id) {
			return true
		}
	}
	return false
}

// takeCard brings in one card. One that was made of others, of which some are here,
// comes in as those that are not.
func (s *state) takeCard(c Card) (came int) {
	known := false
	c.each(func(p *Card) { known = known || s.knows(p.ID) })
	if known {
		s.taken[c.ID] = true
		for _, p := range c.parts() {
			came += s.takeCard(p)
		}
		return came
	}
	c.each(func(p *Card) {
		s.taken[p.ID] = true
		p.Machine = s.machine
		if p.Column == Ready {
			p.ReadyOn = s.machine
		}
		if p.Task != nil && p.Task.Project == "" {
			p.Task.Project = p.Project
		}
	})
	if !anID.MatchString(c.ID) { // no file can have its name
		c.ID = s.newID()
	}
	s.add(c)
	return 1
}

func (s *state) knows(id string) bool {
	c, _ := s.anywhere(id)
	return c != nil || s.taken[id]
}

func fromNote(n notes.Note) Card {
	c := Card{ID: n.ID, Project: n.Project, Column: Inbox, Notes: []Note{{Text: n.Text, Written: n.Created, Context: n.Context}}}
	switch {
	case n.Sent != nil:
		c.close(Closed{How: Sent, At: n.Sent.At, Session: &Session{ID: n.Sent.Session, Title: n.Sent.Title}})
	case n.Done != nil:
		c.close(Closed{How: ByHand, At: *n.Done})
	}
	return c
}

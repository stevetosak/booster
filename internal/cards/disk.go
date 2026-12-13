package cards

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/notes"
)

// The files of the cards in the state folder of the instance.
const (
	boardName   = "cards.json"
	archiveName = "cards-archive.json"
	// notesName is where a booster from before the cards keeps its notes. No
	// card is ever written there, so such a booster goes on with what it has.
	notesName = "notes.json"
	// copyName is notes.json as it was when its notes first came in as cards.
	copyName = "notes.json.before-cards"
)

// disk is where the cards are kept. It is the only part that knows in which
// files: the store hands it whole states.
type disk struct {
	dir   string
	write func(path string, v any) error // whole, and on the disk once it returns
	// archiveBehind says that the archive's file may hold another list than the
	// state that was saved last.
	archiveBehind bool
}

type (
	boardFile struct {
		Cards  []Card  `json:"cards"`
		Topics []Topic `json:"topics"`
		// Sorted is when the last sort read the cards.
		Sorted time.Time `json:"sorted,omitzero"`
		// Taken is what was taken from notes.json, by the note's id: a card that
		// the Operator deleted does not come in again, and what an older booster
		// changed since does.
		Taken map[string]takenNote `json:"taken,omitempty"`
	}
	archiveFile struct {
		Cards []Card `json:"cards"`
	}
)

func (d *disk) path(name string) string { return filepath.Join(d.dir, name) }

// load reads the cards; there are no files before the first one. A card in both
// files is one whose move between them was cut short: cards.json has it right.
func (d *disk) load() (state, error) {
	var board boardFile
	var archive archiveFile
	if err := errors.Join(d.read(boardName, &board), d.read(archiveName, &archive)); err != nil {
		return state{}, err
	}
	once := slices.DeleteFunc(slices.Clone(archive.Cards), func(c Card) bool { return indexOf(board.Cards, c.ID) >= 0 })
	d.archiveBehind = len(once) != len(archive.Cards)
	return state{board: board.Cards, topics: board.Topics, sorted: board.Sorted, taken: board.Taken, archive: once}, nil
}

// read loads one file. One that cannot be read is kept beside it and its list
// starts empty, so that the core still starts.
func (d *disk) read(name string, into any) error {
	_, err := jsonfile.Read(d.path(name), into)
	if err == nil {
		return nil
	}
	aside := fmt.Sprintf("%s.bad-%d", d.path(name), time.Now().Unix())
	if rerr := os.Rename(d.path(name), aside); rerr != nil {
		return fmt.Errorf("%s cannot be read (%s): %w", d.path(name), fault(err), rerr)
	}
	log.Printf("cards: %s cannot be read: %s; it is kept as %s and its list starts empty", d.path(name), fault(err), aside)
	reflect.ValueOf(into).Elem().SetZero() // what was read of it before the fault
	return nil
}

// fault says why a file cannot be read, with nothing of what is in it: the
// cards are the Operator's private text, and encoding/json's own words quote it.
func fault(err error) string {
	var syntax *json.SyntaxError
	var kind *json.UnmarshalTypeError
	var path *fs.PathError
	switch {
	case errors.As(err, &syntax):
		return fmt.Sprintf("no JSON at byte %d", syntax.Offset)
	case errors.As(err, &kind):
		return fmt.Sprintf("a value of another type at byte %d", kind.Offset)
	case errors.As(err, &path):
		return path.Error()
	}
	return "a value in another form"
}

// save writes what differs between the state that was saved last and the next
// one. A card that goes from one file to the other is written where it goes
// before it is taken away where it was, so a stop between two writes loses no
// card, and load shows the one that is in both once.
func (d *disk) save(last, next state) error {
	back := slices.DeleteFunc(slices.Clone(last.archive), func(c Card) bool { return indexOf(next.board, c.ID) < 0 })
	if first := slices.Concat(next.archive, back); d.archiveBehind || !same(first, last.archive) {
		d.archiveBehind = true // until the Board is written too
		if err := d.write(d.path(archiveName), archiveFile{Cards: first}); err != nil {
			return err
		}
	}
	if !same(next.board, last.board) || !same(next.topics, last.topics) || !next.sorted.Equal(last.sorted) || !reflect.DeepEqual(next.taken, last.taken) {
		file := boardFile{Cards: next.board, Topics: next.topics, Sorted: next.sorted, Taken: next.taken}
		if err := d.write(d.path(boardName), file); err != nil {
			return err
		}
	}
	if len(back) > 0 {
		d.archiveBehind = true
		if err := d.write(d.path(archiveName), archiveFile{Cards: next.archive}); err != nil {
			log.Printf("cards: the archive still holds %d cards that are back on the Board: %v", len(back), err)
			return nil // the Board has them, which counts
		}
	}
	d.archiveBehind = false
	return nil
}

// same compares two lists; none and an empty one are the same.
func same[T any](a, b []T) bool {
	return len(a) == 0 && len(b) == 0 || reflect.DeepEqual(a, b)
}

// olderNotes reads the notes of a booster from before the cards, and keeps a
// copy of their file the first time. A file that cannot be read stays as it is,
// for that booster and for the next start.
func (d *disk) olderNotes() ([]notes.Note, error) {
	b, err := os.ReadFile(d.path(notesName))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	var list []notes.Note
	if err == nil {
		list, err = notes.Parse(b)
	}
	if err != nil {
		log.Printf("cards: %s cannot be read: %s; its notes do not come in as cards", d.path(notesName), fault(err))
		return nil, nil
	}
	if _, err := os.Lstat(d.path(copyName)); errors.Is(err, os.ErrNotExist) {
		return list, jsonfile.WriteBytesDurable(d.path(copyName), b)
	} else if err != nil {
		return nil, err
	}
	return list, nil
}

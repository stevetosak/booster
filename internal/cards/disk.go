package cards

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"maps"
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
	// joinedName has what some cards of the other two were made of, and
	// startsName what became of those of Ready. They are files of their own for
	// a booster from before them: it reads a card and writes it without what it
	// does not know, and these it leaves alone.
	joinedName = "cards-joined.json"
	startsName = "cards-starts.json"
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
	// joinedBehind and startsBehind say it of their files.
	joinedBehind, startsBehind bool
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
	// joinedFile has the other cards by the id of the one that they became.
	joinedFile struct {
		Joined map[string]*Joined `json:"joined"`
	}
	startsFile struct {
		Given map[string]Given `json:"given"`
		Waits map[string]Wait  `json:"waits"`
	}
)

func (d *disk) path(name string) string { return filepath.Join(d.dir, name) }

// load reads the cards; there are no files before the first one. A card in both
// files is one whose move between them was cut short: cards.json has it right.
func (d *disk) load() (state, error) {
	var board boardFile
	var archive archiveFile
	var joined joinedFile
	var starts startsFile
	lost, err := d.read(boardName, &board)
	if err != nil {
		return state{}, err
	}
	if lost { // what belongs to the cards that are in it stays beside it
		err = errors.Join(d.copyAside(joinedName), d.setAside(startsName, "its cards are in the file that cannot be read"))
	}
	for name, into := range map[string]any{archiveName: &archive, joinedName: &joined, startsName: &starts} {
		_, rerr := d.read(name, into)
		err = errors.Join(err, rerr)
	}
	if err != nil {
		return state{}, err
	}
	once := slices.DeleteFunc(slices.Clone(archive.Cards), func(c Card) bool { return indexOf(board.Cards, c.ID) >= 0 })
	d.archiveBehind = len(once) != len(archive.Cards)
	found := 0
	for _, list := range [][]Card{board.Cards, once} {
		for i, c := range list {
			if j := joined.Joined[c.ID]; j != nil {
				list[i].Joined = j
				found++
			}
		}
	}
	// What is left belongs to no card: the write of a merge or of its undo was cut
	// short, or an older booster deleted the card.
	d.joinedBehind = found != len(joined.Joined)
	return state{board: board.Cards, topics: board.Topics, sorted: board.Sorted, taken: board.Taken, archive: once, starts: Starts(starts)}, nil
}

// read loads one file. One that cannot be read is kept beside it and its list
// starts empty, so that the core still starts; lost says so.
func (d *disk) read(name string, into any) (lost bool, err error) {
	_, err = jsonfile.Read(d.path(name), into)
	if err == nil {
		return false, nil
	}
	if err := d.setAside(name, fault(err)); err != nil {
		return false, err
	}
	reflect.ValueOf(into).Elem().SetZero() // what was read of it before the fault
	return true, nil
}

// asideOf is the name under which a file is kept.
func (d *disk) asideOf(name string) string {
	return fmt.Sprintf("%s.bad-%d", d.path(name), time.Now().Unix())
}

// copyAside keeps a file as it is now, if there is one.
func (d *disk) copyAside(name string) error {
	b, err := os.ReadFile(d.path(name))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return jsonfile.WriteBytesDurable(d.asideOf(name), b)
}

// setAside keeps a file that is not read under another name, if there is one.
func (d *disk) setAside(name, why string) error {
	aside := d.asideOf(name)
	switch err := os.Rename(d.path(name), aside); {
	case errors.Is(err, fs.ErrNotExist):
		return nil
	case err != nil:
		return fmt.Errorf("%s cannot be read (%s): %w", d.path(name), why, err)
	}
	log.Printf("cards: %s cannot be read: %s; it is kept as %s and its list starts empty", d.path(name), why, aside)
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
// card, and load shows the one that is in both once. So it goes with the cards
// that become one: they are in the file of the joined ones before they leave the
// Board, and leave it once they are back there.
func (d *disk) save(last, next state) error {
	if d.startsBehind || !reflect.DeepEqual(next.starts, last.starts) {
		d.startsBehind = true // until all of the state is written
		if err := d.write(d.path(startsName), startsFile(next.starts)); err != nil {
			return err
		}
	}
	had, has := joinedOf(last), joinedOf(next)
	both := maps.Clone(had)
	maps.Copy(both, has)
	if d.joinedBehind || !reflect.DeepEqual(both, had) {
		d.joinedBehind = true // until the cards are written too
		if err := d.write(d.path(joinedName), joinedFile{Joined: both}); err != nil {
			return err
		}
	}
	if err := d.saveCards(last, next); err != nil {
		return err
	}
	d.startsBehind = false
	if len(both) != len(has) {
		d.joinedBehind = true
		if err := d.write(d.path(joinedName), joinedFile{Joined: has}); err != nil {
			log.Printf("cards: %s still has what %d cards were made of that are gone: %v", d.path(joinedName), len(both)-len(has), err)
			return nil // the Board says which cards there are
		}
	}
	d.joinedBehind = false
	return nil
}

// joinedOf is what the cards of a state were made of, by their ids.
func joinedOf(s state) map[string]*Joined {
	out := map[string]*Joined{}
	for _, list := range [][]Card{s.board, s.archive} {
		for _, c := range list {
			if c.Joined != nil {
				out[c.ID] = c.Joined
			}
		}
	}
	return out
}

// alone gives cards without what they were made of, as their own files have
// them.
func alone(list []Card) []Card {
	out := slices.Clone(list)
	for i := range out {
		out[i].Joined = nil
	}
	return out
}

// saveCards writes the Board and the archive.
func (d *disk) saveCards(last, next state) error {
	back := slices.DeleteFunc(slices.Clone(last.archive), func(c Card) bool { return indexOf(next.board, c.ID) < 0 })
	if first := slices.Concat(next.archive, back); d.archiveBehind || !same(first, last.archive) {
		d.archiveBehind = true // until the Board is written too
		if err := d.write(d.path(archiveName), archiveFile{Cards: alone(first)}); err != nil {
			return err
		}
	}
	if !same(next.board, last.board) || !same(next.topics, last.topics) || !next.sorted.Equal(last.sorted) || !reflect.DeepEqual(next.taken, last.taken) {
		file := boardFile{Cards: alone(next.board), Topics: next.topics, Sorted: next.sorted, Taken: next.taken}
		if err := d.write(d.path(boardName), file); err != nil {
			return err
		}
	}
	if len(back) > 0 {
		d.archiveBehind = true
		if err := d.write(d.path(archiveName), archiveFile{Cards: alone(next.archive)}); err != nil {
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

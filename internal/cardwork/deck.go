package cardwork

import (
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/stevetosak/booster/internal/board"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/notes"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

var (
	// ErrBegun refuses what belongs to a card that nobody works on.
	ErrBegun = errors.New("its work has begun")
	// ErrMade refuses every change of a card that booster made from a Task.
	ErrMade = errors.New("booster made this card from a Task, and it goes away with the Task or its session")
	// ErrNoResult refuses the answer to a result where none shows.
	ErrNoResult = errors.New("the card shows no result")
)

// Sources are what the cards' work is made from.
type Sources struct {
	Sessions func() []session.Info
	Projects func() (project.Overview, error)
	// Tasks joins what was read of kalfa's Tasks with the sessions and the
	// Projects (see board.Board.Tasks).
	Tasks func([]session.Info, []project.Detail) board.Tasks
}

// Deck is the store of the cards, with the work of each. What of the store
// depends on the work goes through a method of its own here.
type Deck struct {
	*cards.Store
	src     Sources
	sending sync.Mutex // one Send back at a time, so that the words go out once
}

func New(store *cards.Store, src Sources) *Deck { return &Deck{Store: store, src: src} }

// Cards gives the cards of the Board for the sessions and the Projects as the
// caller has them.
func (d *Deck) Cards(sessions []session.Info, projects []project.Detail) []Card {
	return now{tasks: d.src.Tasks(sessions, projects), sessions: sessions}.list(d.Store.List())
}

// List gives the cards of the Board.
func (d *Deck) List() ([]Card, error) {
	n, err := d.now()
	if err != nil {
		return nil, err
	}
	return n.list(d.Store.List()), nil
}

// Archive gives the cards that have left Done, the last closed first.
func (d *Deck) Archive() []Card {
	list := d.Store.Archive()
	out := make([]Card, len(list)) // in JSON a list is never null
	for i, c := range list {
		out[i] = Card{Card: c, Column: c.Column}
	}
	return out
}

// Get gives one card, also from the archive, and also one that booster made.
func (d *Deck) Get(id string) (Card, error) {
	if !isMade(id) {
		return d.shown(d.Store.Get(id))
	}
	n, err := d.now()
	if err != nil {
		return Card{}, err
	}
	for _, c := range n.made(d.Store.List()) {
		if c.ID == id {
			return c, nil
		}
	}
	return Card{}, fmt.Errorf("%w: %q", cards.ErrNotFound, id)
}

func (d *Deck) now() (now, error) {
	overview, err := d.src.Projects()
	if err != nil {
		return now{}, err
	}
	sessions := d.src.Sessions()
	return now{tasks: d.src.Tasks(sessions, overview.Projects), sessions: sessions}, nil
}

// shown gives the card that a call of the store answers, with its work.
func (d *Deck) shown(c cards.Card, err error) (Card, error) {
	if err != nil {
		return Card{}, err
	}
	if c.Task == nil || c.Closed != nil { // it needs none of the sources
		return now{}.show(c), nil
	}
	n, err := d.now()
	if err != nil {
		return Card{}, err
	}
	return n.show(c), nil
}

// stored refuses a card that booster made.
func stored(id string) error {
	if isMade(id) {
		return ErrMade
	}
	return nil
}

// free refuses a card whose work has begun, and one that booster made. A card
// that is not there is left to the store to refuse.
func (d *Deck) free(id string) error {
	if err := stored(id); err != nil {
		return err
	}
	c, err := d.Get(id)
	switch {
	case errors.Is(err, cards.ErrNotFound):
		return nil
	case err != nil:
		return err
	}
	switch {
	case c.Column != InWork && c.Column != ForYou:
		return nil
	case c.Work.Result != nil:
		return fmt.Errorf("%w: accept its result or send it back", ErrBegun)
	case c.Work.Question != nil:
		return fmt.Errorf("%w: its agent waits for an answer, and goes on with it", ErrBegun)
	case c.SentBack != nil:
		return fmt.Errorf("%w: it was sent back, and moves with the next result", ErrBegun)
	case c.Work.Session == "":
		return fmt.Errorf("%w: its Task is open, and the card moves when that is closed", ErrBegun)
	}
	return fmt.Errorf("%w: its session says where it stands, so it moves when the agent asks or ends", ErrBegun)
}

// Place puts a card where the Operator wants it.
func (d *Deck) Place(id string, p cards.Place) (Card, error) {
	if err := d.free(id); err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.Place(id, p))
}

// Edit changes the words of a card as the Operator asks.
func (d *Deck) Edit(id string, e cards.Edit) (Card, error) {
	if err := d.free(id); err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.Edit(id, e))
}

// Close closes a card by the Operator's hand. cards.Accepted takes the result
// that shows with it.
func (d *Deck) Close(id string, how cards.Closing) (Card, error) {
	if how.How != cards.Accepted {
		if err := d.free(id); err != nil {
			return Card{}, err
		}
		return d.shown(d.Store.Close(id, how))
	}
	c, err := d.withResult(id)
	if err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.Accept(id, c.Work.Result.Result))
}

// withResult gives a card that shows a result.
func (d *Deck) withResult(id string) (Card, error) {
	if err := stored(id); err != nil {
		return Card{}, err
	}
	c, err := d.Get(id)
	if err == nil && (c.Work == nil || c.Work.Result == nil) {
		err = ErrNoResult
	}
	return c, err
}

// SendBack has deliver give a session the Operator's answer to the result that
// shows, as a prompt, and keeps the words on the card once it did.
func (d *Deck) SendBack(id, words string, deliver func(c Card, prompt string) (cards.Session, error)) (Card, error) {
	if words = strings.TrimSpace(words); words == "" {
		return Card{}, fmt.Errorf("%w: it does not say what is missing", cards.ErrInvalid)
	}
	d.sending.Lock()
	defer d.sending.Unlock()
	c, err := d.withResult(id)
	if err != nil {
		return Card{}, err
	}
	to, err := deliver(c, backPrompt(c, words))
	if err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.SendBack(id, words, to, *c.Task))
}

// backPrompt is what the agent gets when a card is sent back. A closed Task
// takes no more work, so it is told how the card gets its next one.
func backPrompt(c Card, words string) string {
	name, elsewhere := c.ID, ""
	if c.Title != "" {
		name += " “" + c.Title + "”"
	}
	if c.Task.Project != c.Project {
		elsewhere = " -task-project '" + strings.ReplaceAll(c.Task.Project, "'", `'\''`) + "'"
	}
	return fmt.Sprintf(`The Operator sends a card of booster's Board back. What is missing, in their words:

%[1]s

The card is %[2]s, of the Project %[3]s (booster card show %[4]s). Its work was the Task %[5]s of the Project %[6]s, whose close says of its Done when: %[7]s — %[8]s (kalfa task show --handoff --task %[5]s, in that repository).

That Task is closed, so start a new one for what is missing and tie the card to it: booster card link -task <the new Task>%[9]s %[4]s. The card is in work, with these words on it, until its Task gives a newer result.`,
		words, name, c.Project, c.ID, c.Task.ID, c.Task.Project, c.Work.Result.Verdict, c.Work.Result.Proof, elsewhere)
}

// Shape changes a card as an agent asks. A card whose work has begun takes no
// mark and is not for later.
func (d *Deck) Shape(id string, sh cards.Shape) (Card, error) {
	check := stored
	if sh.Mark != nil || sh.Later != nil && *sh.Later {
		check = d.free
	}
	if err := check(id); err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.Shape(id, sh))
}

// Link ties a card to the work that it became.
func (d *Deck) Link(id string, l cards.Links) (Card, error) {
	if err := stored(id); err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.Link(id, l))
}

// PutBack takes a closed card out of Done or the archive.
func (d *Deck) PutBack(id string) (Card, error) {
	if err := stored(id); err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.PutBack(id))
}

// RefuseMark takes an agent's mark away.
func (d *Deck) RefuseMark(id string) (Card, error) {
	if err := stored(id); err != nil {
		return Card{}, err
	}
	return d.shown(d.Store.RefuseMark(id))
}

// Delete removes a card for good.
func (d *Deck) Delete(id string) error {
	if err := stored(id); err != nil {
		return err
	}
	return d.Store.Delete(id)
}

// EditNote, MarkDone and Send are what the window's Notes do with a card that
// nobody works on.
func (d *Deck) EditNote(id, project, text string) (notes.Note, error) {
	if err := d.free(id); err != nil {
		return notes.Note{}, err
	}
	return d.Store.EditNote(id, project, text)
}

func (d *Deck) MarkDone(id string) (notes.Note, error) {
	if err := d.free(id); err != nil {
		return notes.Note{}, err
	}
	return d.Store.MarkDone(id)
}

func (d *Deck) Send(ids []string, deliver func([]notes.Note) (notes.Sent, error)) ([]notes.Note, error) {
	for _, id := range ids {
		if err := d.free(id); err != nil {
			return nil, err
		}
	}
	return d.Store.Send(ids, deliver)
}

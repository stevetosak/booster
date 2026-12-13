package cards

import (
	"context"
	"fmt"
	"log"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
)

// archiveEvery is how often the cards that are due go to the archive with no
// other change.
const archiveEvery = time.Hour

// Store holds the cards and writes each change to the disk at once.
type Store struct {
	disk     disk
	onChange func()
	now      func() time.Time

	sending sync.Mutex // one send at a time, so that a card goes out once

	mu    sync.Mutex
	state state
}

// New is the store of the cards in the folder dir, with none until Load.
// onChange runs after each change; it must not block.
func New(dir string, onChange func()) *Store {
	if onChange == nil {
		onChange = func() {}
	}
	return &Store{disk: disk{dir: dir, write: jsonfile.WriteDurable}, onChange: onChange, now: time.Now}
}

// Load reads the cards, and takes in the notes that an older booster wrote in
// the same folder. It writes, so the caller must be the only core of the
// folder.
func (s *Store) Load() error {
	kept, err := s.disk.load()
	if err != nil {
		return err
	}
	older, err := s.disk.olderNotes()
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.state = kept
	s.mu.Unlock()
	return s.change(func(st *state) error {
		if n := st.take(older); n > 0 {
			log.Printf("cards: %d notes of an older booster came in as cards", n)
		}
		return nil
	})
}

// Run moves the cards that are due to the archive until ctx ends.
func (s *Store) Run(ctx context.Context) {
	tick := time.NewTicker(archiveEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			if err := s.change(func(*state) error { return nil }); err != nil {
				log.Printf("cards: the move to the archive: %v", err)
			}
		}
	}
}

// List gives the cards of the Board: Inbox with the newest note first, Ready in
// the order in which agents start it, and Done with the last closed first.
func (s *Store) List() []Card {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state.listed()
}

// Archive gives the cards that have left Done, the last closed first.
func (s *Store) Archive() []Card {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := append([]Card{}, s.state.archive...) // in JSON a list is never null
	slices.SortStableFunc(out, func(a, b Card) int { return b.closedAt().Compare(a.closedAt()) })
	return out
}

// Topics gives the topics, the first made first.
func (s *Store) Topics() []Topic {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]Topic{}, s.state.topics...) // in JSON a list is never null
}

// Get gives one card, also from the archive.
func (s *Store) Get(id string) (Card, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.state.card(id)
	if err != nil {
		return Card{}, err
	}
	return *c, nil
}

// Add puts a new card of the Operator's in Inbox. Its words are kept as
// written, without the blank space around them; a card with a title alone has
// that as its words.
func (s *Store) Add(d Draft) (Card, error) {
	title, text := oneLine(d.Title), strings.TrimSpace(d.Text)
	if text == "" {
		text = title
	}
	switch {
	case d.Project == "":
		return Card{}, fmt.Errorf("%w: it has no Project", ErrInvalid)
	case text == "":
		return Card{}, fmt.Errorf("%w: it has no text", ErrInvalid)
	}
	c := Card{Project: d.Project, Column: Inbox, Notes: []Note{{Text: text, Context: d.Context}}}
	_ = set(Operator, &c.Yours, PartTitle, &c.Title, title)
	err := s.change(func(st *state) error {
		// Here, where no sort reads the cards: one that does so later finds it.
		c.ID, c.Notes[0].Written = st.newID(), s.now()
		st.add(c)
		return nil
	})
	return c, err
}

// Edit changes an open card as the Operator asks.
func (s *Store) Edit(id string, e Edit) (Card, error) {
	return s.changeOne(id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		return c.edit(e)
	})
}

// Place puts an open card where the Operator wants it.
func (s *Store) Place(id string, p Place) (Card, error) {
	return s.changeOne(id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		if p.Topic != nil || p.Later != nil {
			if c.isTopic() {
				return fmt.Errorf("%w: it is a whole topic, whose cards have their places in Inbox", ErrInvalid)
			}
			if err := st.group(c, p); err != nil {
				return err
			}
		}
		before := p.Before
		if p.Column != nil && *p.Column != c.Column {
			if err := c.moveTo(*p.Column, s.now()); err != nil {
				return err
			}
			if before == nil {
				before = new("") // a card that comes to a column goes to its foot
			}
		}
		switch {
		case p.Before != nil && c.Column != Ready:
			return fmt.Errorf("%w: only the cards of Ready have an order", ErrInvalid)
		case before == nil:
			return nil
		}
		return st.moveBefore(id, *before)
	})
}

// group puts the card in a topic, in none, or in Later, where it remembers its
// topic. No agent moves it from there.
func (s *state) group(c *Card, p Place) error {
	if p.Topic != nil {
		if *p.Topic != "" {
			if _, err := s.topic(*p.Topic); err != nil {
				return err
			}
		}
		c.Topic, c.Later = *p.Topic, false
	}
	if p.Later != nil {
		c.Later = *p.Later
	}
	give(&c.Yours, PartPlace, true)
	return nil
}

// moveTo puts an open card in another column.
func (c *Card) moveTo(to Column, now time.Time) error {
	switch to {
	case Inbox:
		c.Approved = nil
	case Ready:
		if c.Mark != nil {
			return fmt.Errorf("%w: an agent marked it: confirm the mark or refuse it first", ErrInvalid)
		}
		c.Approved, c.Later = &now, false
	case Done:
		return fmt.Errorf("%w: a card comes to Done when it is closed", ErrInvalid)
	default:
		return fmt.Errorf("%w: no call puts a card in the column %q", ErrInvalid, to)
	}
	c.Column = to
	return nil
}

// Close closes an open card by the Operator's hand. A mark is confirmed by
// closing the card as what the mark says.
func (s *Store) Close(id string, how Closing) (Card, error) {
	return s.changeOne(id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		switch how.How {
		case "":
			how.How = ByHand
		case ByHand:
		case Duplicate, Built:
			if c.Mark == nil || c.Mark.Kind != how.How {
				return fmt.Errorf("%w: no agent marked it so", ErrInvalid)
			}
		default:
			return fmt.Errorf("%w: no hand closes a card as %q", ErrInvalid, how.How)
		}
		c.close(Closed{How: how.How, At: s.now(), Result: strings.TrimSpace(how.Result)})
		return nil
	})
}

// Accept closes an open card with the result that the Operator accepted.
func (s *Store) Accept(id string, r Result) (Card, error) {
	return s.changeOne(id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		c.close(Closed{How: Accepted, At: s.now(), Result: r.Proof, Verdict: r.Verdict, Done: r.Done})
		return nil
	})
}

// SendBack keeps on an open card what the Operator found missing in the result
// of its Task, once the session got the words.
func (s *Store) SendBack(id, words string, to Session, of Task) (Card, error) {
	return s.changeOne(id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		c.SentBack = &SentBack{Words: words, At: s.now(), Session: to, Task: of}
		return nil
	})
}

// Linked are the ids of the Tasks of a Project that an open card is tied to.
func (s *Store) Linked(project string) []string {
	var ids []string
	s.eachLinked(project, func(c Card) { ids = append(ids, c.Task.ID) })
	return ids
}

// eachLinked calls fn with each open card that is tied to a Task of a Project.
func (s *Store) eachLinked(project string, fn func(Card)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, c := range s.state.board {
		if c.Closed == nil && c.Task != nil && strings.EqualFold(c.Task.Project, project) {
			fn(c)
		}
	}
}

// PutBack takes a closed card out of Done or the archive, into Inbox.
func (s *Store) PutBack(id string, b Back) (Card, error) {
	return s.changeOne(id, func(st *state) error { return st.putBack(id, b) })
}

// RefuseMark takes an agent's mark away; no agent marks the card again.
func (s *Store) RefuseMark(id string) (Card, error) {
	return s.changeOne(id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		c.refuseMark()
		return nil
	})
}

// Delete removes a card for good, from wherever it is.
func (s *Store) Delete(id string) error {
	return s.change(func(st *state) error { return st.remove(id) })
}

// Shape changes an open card as an agent asks: all of it, or nothing when
// something of it is the Operator's.
func (s *Store) Shape(id string, sh Shape) (Card, error) {
	return s.changeOne(id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		return st.shape(c, sh)
	})
}

func (s *state) shape(c *Card, sh Shape) error {
	if err := c.setWords(Agent, sh.Title, sh.Goal, sh.DoneWhen); err != nil {
		return err
	}
	if err := s.shapePlace(c, sh); err != nil {
		return err
	}
	return s.shapeMark(c, sh)
}

func (s *state) shapePlace(c *Card, sh Shape) error {
	topic, later := c.Topic, c.Later
	switch {
	case sh.TopicName == nil || oneLine(*sh.TopicName) == "":
		if sh.TopicAbout != nil {
			return fmt.Errorf("%w: it says what a topic is about, and names none", ErrInvalid)
		}
		if sh.TopicName != nil {
			topic = ""
		}
	default:
		t := s.topicNamed(*sh.TopicName)
		if t == nil {
			var err error
			if t, err = s.addTopic(Agent, *sh.TopicName, ""); err != nil {
				return err
			}
		}
		if sh.TopicAbout != nil {
			if err := s.editTopic(Agent, t, nil, sh.TopicAbout); err != nil {
				return err
			}
		}
		topic = t.ID
	}
	if sh.Later != nil {
		later = *sh.Later
	}
	if later && c.Column != Inbox {
		return fmt.Errorf("%w: the Operator moved it to Ready, so it is not for later", ErrInvalid)
	}
	if (topic != c.Topic || later != c.Later) && slices.Contains(c.Yours, PartPlace) {
		return fmt.Errorf("%w: %s", ErrYours, PartPlace)
	}
	c.Topic, c.Later = topic, later
	return nil
}

func (s *state) shapeMark(c *Card, sh Shape) error {
	if sh.Unmark {
		c.Mark = nil
	}
	if sh.Mark == nil {
		return nil
	}
	m := *sh.Mark
	m.Reason, m.Proof = strings.TrimSpace(m.Reason), strings.TrimSpace(m.Proof)
	switch {
	case slices.Contains(c.Yours, PartMark):
		return fmt.Errorf("%w: they refused a mark on this card", ErrYours)
	case m.Reason == "":
		return fmt.Errorf("%w: a mark needs its reason", ErrInvalid)
	case m.Kind == Duplicate && m.Of == c.ID:
		return fmt.Errorf("%w: a card is no duplicate of itself", ErrInvalid)
	case m.Kind == Duplicate:
		if _, err := s.card(m.Of); err != nil {
			return err
		}
	case m.Kind == Built && (m.Proof == "" || m.Of != ""):
		return fmt.Errorf("%w: what is built needs its proof, and names no other card", ErrInvalid)
	case m.Kind != Built:
		return fmt.Errorf("%w: a mark is %q or %q", ErrInvalid, Duplicate, Built)
	}
	c.Mark = &m
	return nil
}

// Link ties a card, also a closed one, to the work that it became.
func (s *Store) Link(id string, l Links) (Card, error) {
	return s.changeOne(id, func(st *state) error {
		c, err := st.card(id)
		if err != nil {
			return err
		}
		if l.Task != nil {
			t := *l.Task
			if t.Project == "" {
				t.Project = c.Project
			}
			c.Task = &t
			if t.ID == "" {
				c.Task = nil
			}
			if g, ok := st.starts.Given[id]; ok {
				g.Begun = c.Task != nil
				st.starts.Given[id] = g
			}
		}
		if l.PullRequest != nil {
			if err := checkAddress(*l.PullRequest); err != nil {
				return err
			}
			c.PullRequest = *l.PullRequest
		}
		return nil
	})
}

// checkAddress lets in the address of a web page, which the window can open.
func checkAddress(address string) error {
	if address == "" {
		return nil
	}
	u, err := url.Parse(address)
	if err != nil || u.Host == "" || u.Scheme != "https" && u.Scheme != "http" {
		return fmt.Errorf("%w: a pull request is its whole address, https://…", ErrInvalid)
	}
	return nil
}

// AddTopic makes a topic.
func (s *Store) AddTopic(by By, name, about string) (Topic, error) {
	var out Topic
	err := s.change(func(st *state) error {
		t, err := st.addTopic(by, name, about)
		out = *t
		return err
	})
	return out, err
}

// EditTopic changes a topic's name and what it is about; nil leaves one as it
// is.
func (s *Store) EditTopic(by By, id string, name, about *string) (Topic, error) {
	var out Topic
	err := s.change(func(st *state) error {
		t, err := st.topic(id)
		if err != nil {
			return err
		}
		err = st.editTopic(by, t, name, about)
		out = *t
		return err
	})
	return out, err
}

// DeleteTopic takes a topic away; its cards stay, in no topic.
func (s *Store) DeleteTopic(id string) error {
	return s.change(func(st *state) error { return st.removeTopic(id) })
}

// changeOne applies edit and gives the card id as it is then, wherever it went.
func (s *Store) changeOne(id string, edit func(*state) error) (Card, error) {
	now, err := s.changed(edit)
	if err != nil {
		return Card{}, err
	}
	if c, split := now.gone[id]; split {
		return c, nil // as it was when it became its cards again
	}
	c, err := now.card(id)
	if err != nil {
		return Card{}, err
	}
	return *c, nil
}

func (s *Store) change(edit func(*state) error) error {
	_, err := s.changed(edit)
	return err
}

// changed applies edit to a copy of the state, moves what is due to the
// archive, writes the result and only then keeps it, so that the store and the
// disk agree. It gives the state as it is then, which nothing changes.
func (s *Store) changed(edit func(*state) error) (state, error) {
	s.mu.Lock()
	next, differs := s.state.clone(), false
	err := edit(&next)
	var gone map[string]Card
	if err == nil {
		next.splitTopics()
		next.dropWaits()
		next.archiveDue(s.now())
		gone, next.gone = next.gone, nil
		err = s.disk.save(s.state, next)
	}
	if err == nil {
		differs = !reflect.DeepEqual(next, s.state)
		s.state = next
	}
	s.mu.Unlock()
	if differs {
		s.onChange()
	}
	next.gone = gone
	return next, err
}

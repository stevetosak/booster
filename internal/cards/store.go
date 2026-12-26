package cards

import (
	"context"
	"errors"
	"fmt"
	"log"
	"maps"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/watch"
)

const (
	// lookEvery is how often the store looks at the folders with no sign of a
	// change: a watch can miss one, and cards leave Done by the clock.
	lookEvery = time.Minute
	// askWait is the longest wait for the answer to where the cards lie.
	askWait = 5 * time.Second
	// askAgain is how long after an answer that failed, or that told of a problem,
	// the next one is asked for: twice as long after each more, up to askAtMost.
	askAgain  = time.Minute
	askAtMost = time.Hour
	// tries is how often a change begins anew that met one from outside.
	tries = 5
)

// Store holds the cards and writes each change to the disk at once.
type Store struct {
	places   Places // nil: the cards lie in the state folder
	onChange func()
	onShared func() // see OnShared
	now      func() time.Time
	wake     chan struct{}

	sending sync.Mutex // one send at a time, so that a card goes out once

	// writing is held by one change at a time, with the disk and what follows.
	writing sync.Mutex
	disk    disk
	asked   asked
	known   state // what the files say, as the disk knows them now

	mu    sync.Mutex
	state state
}

// asked is the last time that the store asked where the cards lie.
type asked struct {
	version string // of the Projects then
	failed  error
	bad     int // the answers in a row that failed or told of a problem
	at      time.Time
	says    []string // kalfa's, for the Operator
	// apart says that kalfa names the places without the Notes, so that those are a
	// question of their own, and the two answers can be of different moments.
	apart bool
	// places are those of kalfa's list that did not fit the answer before, so that the
	// same ones are no reason to ask again.
	places []kalfa.NotePlace
}

// New is the store of the cards of an instance with the state folder dir, with
// none until Load. places says where the cards lie; with nil they lie in the state
// folder. onChange runs after each change; it must not block.
func New(dir string, places Places, onChange func()) *Store {
	if onChange == nil {
		onChange = func() {}
	}
	s := &Store{places: places, onChange: onChange, now: time.Now, wake: make(chan struct{}, 1), disk: newDisk(dir)}
	s.disk.now = func() time.Time { return s.now() }
	s.known.where = where{own: s.disk.own()}
	s.state = s.known
	return s
}

// UseNotes has the cards of a home be Notes of kalfa, where kalfa says that they are.
// It comes before Load.
func (s *Store) UseNotes(n Notes) { s.disk.kalfa.from = n }

// OnShared has fn run after each change that booster itself made of what goes to the
// Operator's other machines; never for what a sync brought. fn must not block. It comes
// before Load.
func (s *Store) OnShared(fn func()) { s.onShared = fn }

// clock is the time as a file keeps it.
func (s *Store) clock() time.Time { return s.now().Round(0) }

// Load reads the cards, and takes in what an older booster keeps in the same
// folder. It writes, so the caller must be the only core of the folder.
func (s *Store) Load() error {
	s.writing.Lock()
	err := s.disk.load()
	if err == nil && s.disk.here.Layout != nil {
		s.known.where.Layout = *s.disk.here.Layout
	}
	old := older{}
	if err == nil {
		old, err = s.disk.older()
	}
	s.writing.Unlock()
	if err != nil {
		return err
	}
	_, err = s.apply(change{migrates: true, by: Operator, edit: func(st *state) error {
		if n := st.take(old); n > 0 {
			log.Printf("cards: %d cards of an older booster came in", n)
		}
		return nil
	}})
	clean(s.folders())
	return err
}

func (s *Store) folders() []Folder {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state.where.folders()
}

// Look says that something outside may have changed: the list of the Projects, or
// the files. It does not block.
func (s *Store) Look() {
	select {
	case s.wake <- struct{}{}:
	default: // a look is due already
	}
}

// Run follows the folders of the cards until ctx ends.
func (s *Store) Run(ctx context.Context) {
	follow, err := watch.NewFolders(func(name string) bool { return !strings.HasPrefix(name, ".") }, s.Look)
	if err != nil {
		log.Printf("cards: changes from outside show with a delay: %v", err)
	}
	defer follow.Close()
	tick := time.NewTicker(lookEvery)
	defer tick.Stop()
	for {
		var dirs []string
		for _, f := range s.folders() {
			dirs = append(dirs, f.Dir)
		}
		follow.Set(dirs)
		var all bool
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			all = true
		case <-s.wake:
		case <-s.again():
		}
		if _, err := s.apply(change{all: all}); err != nil {
			log.Printf("cards: a look at the folders: %v", err)
		}
	}
}

// again is the moment to ask kalfa once more, after it gave no answer; never when it
// did.
func (s *Store) again() <-chan time.Time {
	s.writing.Lock()
	defer s.writing.Unlock()
	if s.disk.kalfa.failed == nil && !s.disk.unsent(s.known.where) {
		return nil
	}
	return time.After(max(s.disk.kalfa.again.Sub(s.clock()), 0))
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
	for i := range out {
		out[i] = s.state.derived(out[i])
	}
	slices.SortFunc(out, lastClosed)
	return out
}

// Topics gives the topics, the first made first.
func (s *Store) Topics() []Topic {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := append([]Topic{}, s.state.topics...) // in JSON a list is never null
	for i := range out {
		out[i] = s.state.shownTopic(out[i])
	}
	return out
}

// Get gives one card, also from the archive.
func (s *Store) Get(id string) (Card, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state.shown(id)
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
	c := Card{Project: d.Project, Column: Inbox, Notes: []Note{{Text: text, Context: d.Context, Of: d.Of}}}
	_ = set(Operator, &c.Yours, PartTitle, &c.Title, title)
	return s.make(func(st *state) (string, error) {
		// Here, where no sort reads the cards: one that does so later finds it.
		c.ID, c.Notes[0].Written = st.newID(), s.clock()
		st.add(c.clone())
		return c.ID, nil
	}, "")
}

// Edit changes an open card as the Operator asks.
func (s *Store) Edit(id string, e Edit) (Card, error) {
	return s.changeAsked(id, e.Share, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		if e.Project != nil {
			if err := st.moveTo(c, *e.Project); err != nil {
				return err
			}
		}
		return c.edit(e, s.clock())
	})
}

// moveTo gives a card another Project, with what it was made of. Its file goes to
// the place of that one, also where the card had stayed behind.
func (s *state) moveTo(c *Card, project string) error {
	if project == "" {
		return fmt.Errorf("%w: it has no Project", ErrInvalid)
	}
	was := c.Project
	c.each(func(p *Card) {
		if strings.EqualFold(p.Project, was) {
			p.Project = project
		}
	})
	delete(s.at, c.ID)
	if !strings.EqualFold(project, was) {
		c.Unasked = !s.where.asked // nobody knows yet whether the other machines get it
	}
	return nil
}

// Place puts an open card where the Operator wants it.
func (s *Store) Place(id string, p Place) (Card, error) {
	return s.changeAsked(id, p.Share, func(st *state) error {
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
			if err := c.putIn(*p.Column, s.clock(), st.machine); err != nil {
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
			t, err := s.topic(*p.Topic)
			if err != nil {
				return err
			}
			if t.ID != c.Topic && !s.takes(*t, *c) {
				return fmt.Errorf("%w: a topic has cards that go to your other machines, or cards that stay here, not both", ErrInvalid)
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

// putIn puts an open card in another column. It starts on the machine where it
// comes to Ready.
func (c *Card) putIn(to Column, now time.Time, machine string) error {
	switch to {
	case Inbox:
		c.Approved, c.ReadyOn = nil, ""
	case Ready:
		if c.Mark != nil {
			return fmt.Errorf("%w: an agent marked it: confirm the mark or refuse it first", ErrInvalid)
		}
		c.Approved, c.ReadyOn, c.Later = &now, machine, false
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
	return s.changeOne(Operator, id, func(st *state) error {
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
		c.close(Closed{How: how.How, At: s.clock(), Result: strings.TrimSpace(how.Result)})
		return nil
	})
}

// Accept closes an open card with the result that the Operator accepted.
func (s *Store) Accept(id string, r Result) (Card, error) {
	return s.changeOne(Operator, id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		c.close(Closed{How: Accepted, At: s.clock(), Result: r.Proof, Verdict: r.Verdict, Done: r.Done})
		return nil
	})
}

// SendBack keeps on an open card what the Operator found missing in the result
// of its Task, once the session got the words.
func (s *Store) SendBack(id, words string, to Session, of Task) (Card, error) {
	return s.changeOne(Operator, id, func(st *state) error {
		c, err := st.open(id)
		if err != nil {
			return err
		}
		c.SentBack = &SentBack{Words: words, At: s.clock(), Session: to, Task: of}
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

// PutBack takes a closed card out of Done or the archive, into Inbox. A whole topic is
// its cards again there, and each goes where its Project's cards lie.
func (s *Store) PutBack(id string, b Back) (Card, error) {
	return s.changeAsked(id, b.Share, func(st *state) error { return st.putBack(id, b) })
}

// RefuseMark takes an agent's mark away; no agent marks the card again.
func (s *Store) RefuseMark(id string) (Card, error) {
	return s.changeOne(Operator, id, func(st *state) error {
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
	return s.change(Operator, func(st *state) error { return st.remove(id) })
}

// Shape changes an open card as an agent asks: all of it, or nothing when
// something of it is the Operator's. A closed card only gets a topic, when it has
// none.
func (s *Store) Shape(id string, sh Shape) (Card, error) {
	return s.changeOne(Agent, id, func(st *state) error {
		c, err := st.card(id)
		if err != nil {
			return err
		}
		if c.Topic != "" || !reflect.DeepEqual(sh, Shape{TopicName: sh.TopicName}) {
			if err := c.checkOpen(); err != nil {
				return err
			}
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
		t := s.topicFor(*c, *sh.TopicName)
		if t == nil {
			var err error
			if t, err = s.addTopic(Agent, c, *sh.TopicName, ""); err != nil {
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
	if later && !c.Later && c.Column != Inbox {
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
	return s.changeOne(Agent, id, func(st *state) error {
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

// AddTopic makes a topic, for the card of, or with "" for any one: no other topic
// that it may be in has the name.
func (s *Store) AddTopic(by By, of, name, about string) (Topic, error) {
	var id string
	now, err := s.apply(change{by: by, edit: func(st *state) error {
		var c *Card
		if of != "" {
			var err error
			if c, err = st.card(of); err != nil {
				return err
			}
		}
		t, err := st.addTopic(by, c, name, about)
		if err == nil {
			id = t.ID
		}
		return err
	}})
	if err != nil {
		return Topic{}, err
	}
	t, err := now.topic(id)
	if err != nil {
		return Topic{}, err
	}
	return now.shownTopic(*t), nil
}

// EditTopic changes a topic's name and what it is about; nil leaves one as it
// is.
func (s *Store) EditTopic(by By, id string, name, about *string) (Topic, error) {
	var out Topic
	err := s.change(by, func(st *state) error {
		t, err := st.topic(id)
		if err != nil {
			return err
		}
		err = st.editTopic(by, t, name, about)
		out = st.shownTopic(*t)
		return err
	})
	return out, err
}

// DeleteTopic takes a topic away; its cards stay, in no topic.
func (s *Store) DeleteTopic(id string) error {
	return s.change(Operator, func(st *state) error { return st.removeTopic(id) })
}

// changeOne applies edit and gives the card id as it is then, wherever it went.
func (s *Store) changeOne(by By, id string, edit func(*state) error) (Card, error) {
	return s.changeCard(change{by: by, edit: edit}, id)
}

// changeAsked is changeOne of the Operator's, with their yes to what would go to their
// other machines (see Share).
func (s *Store) changeAsked(id, yes string, edit func(*state) error) (Card, error) {
	return s.changeCard(change{by: Operator, edit: edit, yes: yes}, id)
}

func (s *Store) changeCard(c change, id string) (Card, error) {
	now, err := s.apply(c)
	if err != nil {
		return Card{}, err
	}
	if c, split := now.gone[id]; split {
		return c, nil // as it was when it became its cards again
	}
	return now.shown(id)
}

func (s *Store) change(by By, edit func(*state) error) error {
	_, err := s.apply(change{by: by, edit: edit})
	return err
}

// changed applies an edit of the Operator's.
func (s *Store) changed(edit func(*state) error, yes string) (state, error) {
	return s.apply(change{by: Operator, edit: edit, yes: yes})
}

// change is what is done to the state. One with no edit takes in what changed
// outside.
type change struct {
	edit func(*state) error
	by   By
	yes  string
	// quiet says that it changes nothing that a Note says (see saving).
	quiet bool
	// all has the folders looked at with no sign of a change too.
	all bool
	// migrates says that the cards come from an older booster, which asked for
	// nothing.
	migrates bool
}

// apply does a change to the state as the files have it now, writes what differs,
// and keeps what the files say then, so that the store and the disk agree. It gives
// the state as it is then, which nothing changes.
func (s *Store) apply(c change) (state, error) {
	s.writing.Lock()
	now, gone, err := s.settled(c)
	s.publish(now)
	wrote := s.disk.wrote
	s.disk.wrote = false
	s.writing.Unlock()
	if wrote && s.onShared != nil {
		s.onShared()
	}
	now.gone = gone
	return now, err
}

// publish gives the state out.
func (s *Store) publish(now state) {
	s.mu.Lock()
	same := reflect.DeepEqual(s.state, now)
	s.state = now
	s.mu.Unlock()
	if !same {
		s.onChange()
	}
}

// settled is apply without the locks: the state after the change, and the cards
// that it split.
func (s *Store) settled(c change) (now state, gone map[string]Card, err error) {
	ask := false
	how := saving{by: c.by, quiet: c.quiet || c.edit == nil}
	for range tries {
		asked := s.look(ask, c.all)
		if c.edit == nil && s.disk.sendWaiting(s.known.where, asked) {
			s.read(s.known.where)
		}
		base, next := &s.known, s.known.clone()
		if c.edit != nil {
			next.by = c.by
			if err := c.edit(&next); err != nil {
				return s.known, nil, err
			}
			next.splitTopics()
			rankReady(next.board)
		}
		next.settleTopics(base, s.clock())
		next.follows = ""
		next.settleMarks()
		next.dropWaits()
		next.archiveDue(s.clock())
		if c.edit != nil && !c.migrates {
			share := next.leaving(base)
			if share != nil { // not for what the next look does in any case
				share = next.leaving(base.looked(s.clock()))
			}
			if share != nil && share.Yes != c.yes {
				return s.known, nil, &ShareError{*share}
			}
		}
		gone, next.gone = next.gone, nil
		how.asked, how.tried, how.shown = asked, ask, func() {
			s.read(next.where)
			s.publish(s.known)
		}
		err = s.disk.save(base, &next, how)
		s.read(next.where) // also after a fault: some of it may be written
		if !errors.Is(err, errOutside) && !errors.Is(err, errAskFirst) {
			break
		}
		ask = errors.Is(err, errAskFirst)
	}
	return s.known, gone, err
}

// look takes in what changed in the folders. It asks first where the cards lie
// when the Projects changed, or with ask; and when a file is gone or kalfa lists a
// Project at another place, since kalfa may have taken it to another home. Where kalfa
// tells the places with its Notes, each question is for both. asked says that the answer
// is of now.
func (s *Store) look(ask, all bool) (asked bool) {
	w := s.known.where
	var notes *listing // of the last question, where that gave them
	question := func() { w, notes = s.ask(w); asked = true }
	if s.due(ask) {
		question()
	}
	changed, gone := s.disk.look(w)
	for range tries { // a Project can go while the answer for another one is on its way
		if !gone || s.places == nil || asked && !w.asked {
			break
		}
		question()
		_, gone = s.disk.look(w)
	}
	// What booster did not write itself can be a sign that a home has another form now.
	if notes == nil && s.disk.mayList(w, all || changed || asked) {
		if s.places != nil && !s.asked.apart {
			question()
		}
		if notes == nil {
			notes = new(s.disk.listNotes(w))
		}
	}
	before, isNews := w, false
	if notes != nil {
		w, isNews = s.disk.takeNotes(w, *notes)
	} else if s.disk.kalfa.from != nil {
		w = w.withPlaces(s.disk.kalfa.places)
	}
	if places := s.disk.kalfa.places; s.asked.apart && before.misses(places) && !reflect.DeepEqual(places, s.asked.places) {
		question()
		w, isNews = w.withPlaces(places), true
		w.Forms = s.disk.kalfa.forms
		s.asked.places = places
		s.disk.showNotes(w)
	}
	if isNews {
		s.disk.look(w)
		changed = true
	}
	if s.disk.hasToFile(w) {
		if !asked && s.places != nil {
			if question(); notes != nil {
				w, _ = s.disk.takeNotes(w, *notes)
			} else {
				w = w.withPlaces(s.disk.kalfa.places)
			}
			s.disk.look(w)
			changed = true
		}
		if s.disk.hasToFile(w) { // also after that answer
			changed = s.disk.fileWaiting(w, w.asked || s.places == nil) || changed
		}
	}
	if w.asked && s.disk.keepBack(w) {
		changed = true
	}
	if w.asked && s.disk.mend(w) {
		changed = true
	}
	if changed || asked || s.known.at == nil || !reflect.DeepEqual(w, s.known.where) {
		s.read(w)
	} else {
		s.known = s.known.clone() // the one before is given out
		s.known.archiveDue(s.clock())
	}
	return asked && w.asked
}

// read takes what the files say, as the disk knows them.
func (s *Store) read(w where) {
	s.known = s.disk.state(w, s.clock())
	s.known.unsure = !w.asked && s.places != nil || s.disk.hasFaults()
	s.known.problems = s.problems(s.known)
}

// due says that it is time to ask where the cards lie.
func (s *Store) due(ask bool) bool {
	if s.places == nil {
		return false
	}
	wait := askAtMost
	if n := s.asked.bad; n > 0 && n < 7 {
		wait = min(askAgain<<(n-1), askAtMost)
	}
	return ask || s.disk.waitsForPlace(s.known.where) || s.asked.at.IsZero() || s.asked.version != s.places.Version() || s.asked.bad > 0 && s.now().Sub(s.asked.at) >= wait
}

// ask asks where the cards lie. With no answer the last one still says where they
// are, and nothing new goes there. notes is what the question gave of the Notes, also
// when it failed; nil where they are a question of their own.
func (s *Store) ask(w where) (_ where, notes *listing) {
	if v := s.places.Version(); v != s.asked.version { // it has another answer, also where the last ones failed
		s.asked.version, s.asked.bad = v, 0
	}
	s.asked.at = s.now()
	wait := askWait
	if s.disk.kalfa.from != nil && !s.asked.apart {
		notes, wait = new(s.disk.before(w)), kalfaWait
	}
	ctx, cancel := context.WithTimeout(context.Background(), wait)
	defer cancel()
	answer, err := s.places.Ask(ctx)
	if err != nil {
		if s.asked.failed == nil || s.asked.failed.Error() != err.Error() {
			log.Printf("cards: where they lie is not known: %v", err)
		}
		s.asked.failed, s.asked.says = err, nil
		s.asked.bad++
		w.asked = false
		if notes != nil {
			notes.err = err
		}
		return w, notes
	}
	s.asked.apart = answer.Notes == nil
	s.asked.failed, s.asked.says = nil, answer.Problems
	if s.asked.bad++; len(answer.Problems) == 0 {
		s.asked.bad = 0
	}
	next := where{Layout: answer.Layout.remembers(w.Layout), own: w.own, asked: true}
	if s.asked.apart || s.disk.kalfa.from == nil {
		return next, nil
	}
	if notes == nil { // the kalfa before this one did not give them
		notes = new(s.disk.before(next))
		notes.seen = nil // what changed since the question is not known
	}
	notes.list = *answer.Notes
	return next, notes
}

// problems are what the Operator should know of the files. Of a card they have at
// most its name, so they are for the window and not for the log.
func (s *Store) problems(now state) []string {
	out := slices.Clone(s.asked.says)
	own, held := 0, map[string]int{}
	for _, list := range [][]Card{now.board, now.archive} {
		for _, c := range list {
			at := now.at[c.ID]
			h, _ := now.where.home(c.Project)
			switch {
			case at.Key == "" && h.Folder.Shared:
				held[c.Project]++
			case at == now.where.own:
				own++
			}
		}
	}
	if err := s.asked.failed; err != nil && own > 0 {
		out = append(out, fmt.Sprintf("%s in booster's own folder until kalfa says where they belong: %v", waitText(own), err))
	}
	for _, project := range slices.Sorted(maps.Keys(held)) {
		out = append(out, fmt.Sprintf("%s of %s on this machine alone: choose the Project on the card to send it to the others", stayText(held[project]), project))
	}
	return slices.Concat(out, now.apart(), s.disk.noteFaults(&now), s.disk.faults())
}

func waitText(n int) string {
	if n == 1 {
		return "1 card waits"
	}
	return fmt.Sprintf("%d cards wait", n)
}

func stayText(n int) string {
	if n == 1 {
		return "1 card"
	}
	return fmt.Sprintf("%d cards", n)
}

// Problems are what the Operator should know of where the cards lie. They can have
// the names of cards and topics.
func (s *Store) Problems() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string{}, s.state.problems...) // in JSON a list is never null
}

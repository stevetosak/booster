// Package cards keeps the cards of the Board. A card is a note of the
// Operator's, in their own words, that grows on its way from Inbox to Done: an
// agent gives it a title, a goal, a Done when and a topic, and links the work
// that it became.
//
// Two rules hold here, whoever calls. The Operator's words are never an
// agent's to change, and neither is what the Operator gave a card or a topic
// themselves: it is listed in Yours. And a card is deleted only by the
// Operator's hand: a closed one goes from Done to the archive, which keeps it.
package cards

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

var (
	ErrNotFound = errors.New("no such card")
	ErrNoTopic  = errors.New("no such topic")
	ErrInvalid  = errors.New("invalid card")
	ErrClosed   = errors.New("the card is closed")
	ErrYours    = errors.New("the Operator gave it, so no agent changes it")
	// ErrWaits refuses an agent's change of a card that has one of the Operator's on
	// its way to kalfa.
	ErrWaits = errors.New("a change of the Operator's waits for kalfa: try again in a moment")
)

// Column is where a card stands on the Board.
type Column string

// The columns that the core keeps. In work and For you are no part of a card:
// they follow from its Task and that Task's session, so nothing sets them.
const (
	Inbox Column = "inbox" // what the Operator wrote down
	Ready Column = "ready" // what agents may start: the Operator's yes
	Done  Column = "done"  // what is closed
)

// Card is one piece of work for an agent.
type Card struct {
	ID      string `json:"id"`
	Project string `json:"project"`
	Column  Column `json:"column"`
	// Notes are the Operator's own words, the newest first. One that was written with
	// kalfa can have none, and then has a title.
	Notes    []Note `json:"notes"`
	Title    string `json:"title,omitempty"` // none on a raw note
	Goal     string `json:"goal,omitempty"`
	DoneWhen string `json:"doneWhen,omitempty"`
	// Body is what somebody wrote under the title with kalfa, and Condition when an
	// idea for later is due. The Board shows them and changes neither.
	Body      string `json:"body,omitempty"`
	Condition string `json:"condition,omitempty"`
	// Topic is the id of the topic that the card belongs to.
	Topic string `json:"topic,omitempty"`
	// Later says that the card is an idea, not for now.
	Later bool  `json:"later,omitempty"`
	Mark  *Mark `json:"mark,omitempty"`
	// Yours names what the Operator gave the card, or refused.
	Yours []Part `json:"yours,omitempty"`
	// Approved is when the Operator moved the card to Ready.
	Approved *time.Time `json:"approved,omitempty"`
	Task     *Task      `json:"task,omitempty"`
	// Joined is what the card was made of; none for a card of its own.
	Joined *Joined `json:"joined,omitempty"`
	// SentBack is what the Operator found missing in the last result of the
	// card's work.
	SentBack *SentBack `json:"sentBack,omitempty"`
	// PullRequest is the address of the pull request with the work.
	PullRequest string  `json:"pullRequest,omitempty"`
	Closed      *Closed `json:"closed,omitempty"` // on each card of Done
	// Archived is when the card left Done for the archive. It follows from the
	// time of the close, and no file has it.
	Archived *time.Time `json:"archived,omitempty"`

	// Fresh says that no sort has read the card, and Shared that its file goes to
	// the Operator's other machines. They follow from the others too.
	Fresh  bool `json:"fresh,omitempty"`
	Shared bool `json:"shared,omitempty"`
	// Personal says that the card lies in kalfa's Personal layer.
	Personal bool `json:"personal,omitempty"`
	// Added is when the card came to be, for one of kalfa.
	Added time.Time `json:"added,omitzero"`
	// AddedDay says that only the day of Added is known: it is the begin of that day on
	// this machine.
	AddedDay bool `json:"addedDay,omitempty"`

	// Machine is the machine that the card was written on, and ReadyOn the one on
	// which the Operator moved it to Ready: only there it is sorted and given by
	// itself.
	Machine string `json:"-"`
	ReadyOn string `json:"-"`
	// Rank is where a card of Ready stands among the others (see rankReady).
	Rank float64 `json:"-"`
	// Unasked says that the Operator moved the card to its Project while nobody
	// knew whether that one is shared.
	Unasked bool `json:"-"`
	// Local says that it is the Plan of a topic whose words are of several Projects
	// of this machine (see Topic.Local): it has that name, so it lies there too.
	Local bool `json:"-"`
}

// Note is one idea in the Operator's own words.
type Note struct {
	Text    string    `json:"text"`
	Written time.Time `json:"written"`
	// Context is what the window showed when the note was written.
	Context string `json:"context,omitempty"`
	// Of is the Project that the window showed; none where that is not known.
	Of string `json:"-"`
}

// Part is something of a card or a topic that the Operator can give it.
type Part string

const (
	PartTitle    Part = "title"
	PartGoal     Part = "goal"
	PartDoneWhen Part = "doneWhen"
	PartPlace    Part = "place" // its topic, or Later
	PartMark     Part = "mark"  // a mark that the Operator refused
	PartName     Part = "name"  // a topic's
	PartAbout    Part = "about" // a topic's
)

// Mark is what an agent found out about a card, for the Operator to confirm.
type Mark struct {
	Kind How `json:"kind"` // Duplicate or Built
	// Of is the card that a duplicate says the same as.
	Of     string `json:"of,omitempty"`
	Reason string `json:"reason"`
	// Proof is what shows that it is built, such as a pull request.
	Proof string `json:"proof,omitempty"`
}

// How is the way a card was closed.
type How string

const (
	Sent      How = "sent"      // to an agent session, as a prompt
	ByHand    How = "hand"      // the Operator called it done
	Duplicate How = "duplicate" // the Operator confirmed the mark
	Built     How = "built"     // the Operator confirmed the mark
	Accepted  How = "accepted"  // the Operator accepted the result
	Dropped   How = "dropped"   // with kalfa: it is not to be done
	InKalfa   How = "kalfa"     // with kalfa: it is done
)

// Closed is how and when a card was closed.
type Closed struct {
	How How       `json:"how"`
	At  time.Time `json:"at"`
	Day bool      `json:"day,omitempty"` // only the day of At is known, as in Card.AddedDay
	// Session is the one that a sent card went to.
	Session *Session `json:"session,omitempty"`
	// Result is what came of it: for an accepted card, how the Task's Done when
	// was answered.
	Result string `json:"result,omitempty"`
	// Verdict and Done are of an accepted card alone (see Result).
	Verdict string `json:"verdict,omitempty"`
	Done    string `json:"done,omitempty"`
}

// Result is what a card's Task gave when it was closed.
type Result struct {
	// Verdict says whether its Done when holds, in kalfa's words: "holds", "not
	// met" or "not answered".
	Verdict string `json:"verdict"`
	// Proof is what shows that it holds, or why it does not.
	Proof string `json:"proof,omitempty"`
	// Done is what was done.
	Done string `json:"done,omitempty"`
}

// SentBack is the Operator's answer to a result that they do not accept.
type SentBack struct {
	Words string    `json:"words"`
	At    time.Time `json:"at"`
	// Session is the one that got the words.
	Session Session `json:"session"`
	// Task is the one whose result it was.
	Task Task `json:"task"`
}

// Session names an agent session, which may have ended since.
type Session struct {
	ID    string `json:"id"`
	Title string `json:"title"` // its title then
	// Project is the one that the session stood in; none where that is not known.
	Project string `json:"-"`
}

// Task is the kalfa Task that a card became.
type Task struct {
	Project string `json:"project"` // the Project whose repository keeps it
	ID      string `json:"id"`
}

// Topic is a group of cards of Inbox that are about one thing.
type Topic struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	About string `json:"about,omitempty"`
	// Yours names what the Operator wrote of it.
	Yours []Part `json:"yours,omitempty"`
	// Of says which cards it may have; it follows from what it has.
	Of Reach `json:"of,omitempty"`
	// MayGo says that its cards go to the other machines, and that it stays here until
	// the Operator lets its name and what it is about go too (see LetTopicGo).
	MayGo bool `json:"mayGo,omitempty"`

	Made time.Time `json:"-"`
	// Project is the one that the topic's words are of; none before its first card.
	Project string `json:"-"`
	// Local says that its words are of several Projects of this machine, or of none
	// with a place of its own: it stays here until all its cards go to the others and
	// it names no Project that stays (see release).
	Local bool `json:"-"`
}

// Reach says which cards a topic may have: those that go to the Operator's other
// machines have topics of their own. One with no card takes any, unless its words are
// of a Project.
type Reach string

const (
	OfShared Reach = "shared"
	OfLocal  Reach = "local"
)

// By says who asks for a change.
type By int

const (
	Agent By = iota
	Operator
)

// Draft is a new card, as the Operator writes it.
type Draft struct {
	Project string
	Title   string
	Text    string
	Context string // what the window shows
	Of      string // the Project that the window shows; "" for none or several
}

// Edit is what the Operator changes on a card; nil leaves a field as it is.
type Edit struct {
	Project  *string `json:"project"`
	Text     *string `json:"text"`
	Title    *string `json:"title"`
	Goal     *string `json:"goal"`
	DoneWhen *string `json:"doneWhen"`
	// Share is the yes to what goes to the other machines with it (see Share).
	Share string `json:"share"`
}

// Place is where the Operator puts a card; nil leaves a field as it is.
type Place struct {
	Column *Column `json:"column"` // Inbox or Ready
	// Before is the card of Ready that this one goes in front of, "" for the
	// foot: agents start from the top.
	Before *string `json:"before"`
	Topic  *string `json:"topic"` // a topic's id, "" for none
	Later  *bool   `json:"later"`
	Share  string  `json:"share"` // see Edit
}

// Shape is what an agent makes of a card; nil leaves a field as it is. It
// changes all that it names, or nothing.
type Shape struct {
	Title    *string `json:"title,omitempty"`
	Goal     *string `json:"goal,omitempty"`
	DoneWhen *string `json:"doneWhen,omitempty"`
	// TopicName puts the card in the topic of that name, and makes one when
	// there is none; "" takes the card out of its topic.
	TopicName  *string `json:"topicName,omitempty"`
	TopicAbout *string `json:"topicAbout,omitempty"`
	Later      *bool   `json:"later,omitempty"`
	Mark       *Mark   `json:"mark,omitempty"`
	Unmark     bool    `json:"unmark,omitempty"`
}

// Links is the work that a card became; nil leaves a link as it is, and an
// empty one takes it away.
type Links struct {
	Task        *Task   `json:"task,omitempty"` // of the card's Project when it names none
	PullRequest *string `json:"pullRequest,omitempty"`
}

// Closing is how the Operator closes a card.
type Closing struct {
	How    How    `json:"how"` // ByHand when empty
	Result string `json:"result"`
}

// clone is a copy that shares nothing with c.
func (c Card) clone() Card {
	c.Notes, c.Yours = slices.Clone(c.Notes), slices.Clone(c.Yours)
	c.Mark, c.Approved, c.Task, c.Closed, c.Archived = copied(c.Mark), copied(c.Approved), copied(c.Task), copied(c.Closed), copied(c.Archived)
	c.SentBack, c.Joined = copied(c.SentBack), c.Joined.clone()
	return c
}

func copied[T any](p *T) *T {
	if p == nil {
		return nil
	}
	return new(*p)
}

// newest is the last note that the Operator wrote on the card; on one with none,
// the moment that it was made.
func (c Card) newest() Note {
	if len(c.Notes) == 0 {
		return Note{Written: c.Added}
	}
	return c.Notes[0]
}

// closedAt is when the card was closed, the zero time for an open one.
func (c Card) closedAt() time.Time {
	if c.Closed == nil {
		return time.Time{}
	}
	return c.Closed.At
}

func (c *Card) checkOpen() error {
	if c.Closed != nil {
		return fmt.Errorf("%w: put it back first", ErrClosed)
	}
	return nil
}

func (c *Card) close(how Closed) {
	c.Column, c.Closed, c.SentBack = Done, &how, nil
}

// Back is how the Operator takes a closed card back.
type Back struct {
	// Mark says that the close was a slip, as an Undo takes it back: what an
	// agent found waits for the Operator again. Without it the mark was wrong.
	Mark  bool   `json:"mark"`
	Share string `json:"share"` // see Edit
}

// putBack makes a closed card an open one of Inbox: what the Operator puts back
// is theirs to say yes to again.
func (c *Card) putBack(b Back) {
	c.Column, c.Closed, c.Archived, c.Approved, c.ReadyOn = Inbox, nil, nil, nil, ""
	if c.Mark != nil && !b.Mark {
		c.refuseMark()
	}
}

func (c *Card) refuseMark() {
	c.Mark = nil
	give(&c.Yours, PartMark, true)
}

// edit changes the words of the card as the Operator asks.
func (c *Card) edit(e Edit, now time.Time) error {
	if e.Text != nil {
		if err := c.setText(*e.Text, now); err != nil {
			return err
		}
	}
	return c.setWords(Operator, e.Title, e.Goal, e.DoneWhen)
}

// setWords changes what a card says beside the Operator's notes.
func (c *Card) setWords(by By, title, goal, doneWhen *string) error {
	for _, f := range []struct {
		part  Part
		field *string
		value *string
		clean func(string) string
	}{
		{PartTitle, &c.Title, title, oneLine},
		{PartGoal, &c.Goal, goal, strings.TrimSpace},
		{PartDoneWhen, &c.DoneWhen, doneWhen, strings.TrimSpace},
	} {
		if f.value == nil {
			continue
		}
		if err := set(by, &c.Yours, f.part, f.field, f.clean(*f.value)); err != nil {
			return err
		}
	}
	return nil
}

// setText changes the words of a card with one note. Those of a card with
// several stay as they were written.
func (c *Card) setText(text string, now time.Time) error {
	switch text = strings.TrimSpace(text); {
	case text == c.text():
		return nil
	case text == "":
		return fmt.Errorf("%w: it has no text", ErrInvalid)
	case len(c.Notes) == 0: // the first words of the Operator on it
		c.Notes = []Note{{Text: text, Written: now}}
		return nil
	case len(c.Notes) != 1:
		return fmt.Errorf("%w: it holds %d notes, whose words stay as they are", ErrInvalid, len(c.Notes))
	}
	c.Notes[0].Text = text
	return nil
}

// text is the words of every note of the card.
func (c Card) text() string {
	texts := make([]string, len(c.Notes))
	for i, n := range c.Notes {
		texts[i] = n.Text
	}
	return strings.Join(texts, "\n\n")
}

// give says whether a part is the Operator's.
func give(yours *[]Part, p Part, theirs bool) {
	i := slices.Index(*yours, p)
	switch {
	case theirs && i < 0:
		*yours = append(*yours, p)
	case !theirs && i >= 0:
		*yours = slices.Delete(*yours, i, i+1)
	}
}

// set changes one part, field, of a card or a topic. What the Operator writes
// is theirs from then on, until they empty it; an agent's change of that is
// refused. A value that says the same changes nothing, not even whose it is.
func set(by By, yours *[]Part, p Part, field *string, value string) error {
	if *field == value {
		return nil
	}
	if by == Agent && slices.Contains(*yours, p) {
		return fmt.Errorf("%w: %s", ErrYours, p)
	}
	if by == Operator {
		give(yours, p, value != "")
	}
	*field = value
	return nil
}

// oneLine is a title or a name: without line breaks and double spaces.
func oneLine(s string) string { return strings.Join(strings.Fields(s), " ") }

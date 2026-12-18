package cards

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

// What may lie where. A Project's folder may go to the Operator's other machines
// one day, and then everything in it goes. So a file there has no word of a
// Project that stays here, and what joins several of those lies in the folder that
// never leaves the machine.

// every calls fn with each card, and each one that it was made of, with the card
// that has the file.
func (s *state) every(fn func(c, holder *Card)) {
	for _, list := range [][]Card{s.board, s.archive} {
		for i := range list {
			list[i].each(func(c *Card) { fn(c, &list[i]) })
		}
	}
}

// each calls fn with the card and all that it was made of.
func (c *Card) each(fn func(*Card)) {
	fn(c)
	for i := range c.parts() {
		c.Joined.Cards[i].each(fn)
	}
}

// folderOf is where the file of a card belongs.
func (s *state) folderOf(c Card) Folder {
	if at := s.at[c.ID]; at.Personal {
		return at
	}
	joins := c.Local
	c.each(func(part *Card) { joins = joins || !s.where.kin(c.Project, part.Project) })
	if joins {
		return s.restFor(c.ID)
	}
	return s.folderIn(c.ID, c.Project, c.Unasked)
}

// folderOfTopic is where the file of a topic belongs.
func (s *state) folderOfTopic(t Topic) Folder {
	if at := s.at[t.ID]; at.Personal {
		return at
	}
	if t.Local || t.Project == "" {
		return s.restFor(t.ID)
	}
	return s.folderIn(t.ID, t.Project, false)
}

// restFor is the folder for what is of no one Project.
func (s *state) restFor(id string) Folder {
	at, lies := s.at[id]
	switch {
	case s.where.asked:
		return s.where.Rest
	case lies && at.Key == "":
		return at
	}
	return s.where.own
}

// folderIn is the folder for a file of one Project. A file that lies in one of
// the Project's stays there, also where the Project has left it: kalfa moves those,
// and tells the Operator of what is left. Without an answer of now nothing goes to
// another place than booster's own.
func (s *state) folderIn(id, project string, unasked bool) Folder {
	at, lies := s.at[id]
	h, known := s.where.home(project)
	switch {
	case lies && at.Key != "" && at.Key == h.Key:
		return at
	case lies && at.Key == "" && h.Folder.Shared && (unasked || at.Dir == s.where.Rest.Dir):
		return at // the Operator said no yes to its way to the other machines
	case !s.where.asked && lies && at.Key == "":
		return at
	case !s.where.asked, known && h.Folder.Dir == "":
		return s.where.own
	case known:
		return h.Folder
	}
	return s.where.Rest
}

// shared says that a card goes to the Operator's other machines.
func (s *state) shared(c Card) bool { return s.folderOf(c).Shared }

// takes says that a topic may have a card (see Reach).
func (s *state) takes(t Topic, c Card) bool {
	of := s.reach(t)
	return of == "" || (of == OfShared) == s.shared(c)
}

// settleTopics says of each topic whose words it has, and lets those go that nothing
// holds here. It takes the cards out of the topics that a change since before brought
// them apart from; a sort may put such a card in another one.
func (s *state) settleTopics(before *state, now time.Time) {
	topics := map[string]*Topic{}
	for i := range s.topics {
		t := &s.topics[i]
		if t.Made.IsZero() {
			t.Made = now.Add(time.Duration(i)) // in their order
		}
		topics[t.ID] = t
		s.release(t)
	}
	s.every(func(c, holder *Card) {
		t := topics[c.Topic]
		switch {
		case t == nil:
		case !s.takes(*t, *holder):
			if s.keptLink(before, c, holder) {
				return
			}
			c.Topic = ""
			give(&c.Yours, PartPlace, c.Later && slices.Contains(c.Yours, PartPlace))
		case t.Local, s.at[t.ID].Personal:
		case t.Project == "":
			t.Project = c.Project
			delete(s.at, t.ID) // it goes where its first card is
		case !s.where.kin(t.Project, c.Project):
			t.Local = true
		}
	})
	for _, list := range [][]Card{s.board, s.archive} {
		for i, c := range list { // also where all that went with it is of one Project
			t := topics[c.Topic]
			list[i].Local = c.Local || c.isTopic() && t != nil && t.Local
		}
	}
}

// settleMarks takes off the marks that join a card that goes to the other machines
// with one that stays, and the words of those that join two Projects of this
// machine: they can be of both.
func (s *state) settleMarks() {
	s.every(func(c, holder *Card) {
		if c.Mark == nil || c.Mark.Of == "" {
			return
		}
		other, its := s.anywhere(c.Mark.Of)
		switch {
		case other == nil: // it may come with the next sync
		case s.shared(*holder) != s.shared(*its):
			c.Mark = nil
		case !s.where.kin(c.Project, other.Project):
			c.Mark.Reason, c.Mark.Proof = "", ""
		}
	})
}

// anywhere finds a card, or one that another one was made of, with the card that
// has the file.
func (s *state) anywhere(id string) (c, holder *Card) {
	if c, err := s.card(id); err == nil {
		return c, c
	}
	return s.part(id)
}

// Share is the text of cards that a change would bring to the Operator's other
// machines for the first time.
type Share struct {
	Project string      `json:"project"` // that they go to
	Cards   []ShareCard `json:"cards"`
	// LeftOut are the things that stay on this machine.
	LeftOut []string `json:"leftOut"`
	// Yes is what the call has to bring to make the change: it holds for this text
	// and for no other one.
	Yes string `json:"yes"`
}

// ShareCard is all that the file of one card says, also of what it was made of.
type ShareCard struct {
	Name string      `json:"name"`
	Says []ShareText `json:"says"`
}

// ShareText is one part of a card's text, with its name.
type ShareText struct {
	Name string `json:"name"`
	Text string `json:"text"`
}

// ShareError refuses a change until the Operator has read what would go.
type ShareError struct{ Share Share }

func (e *ShareError) Error() string {
	return fmt.Sprintf("the text would go to the Operator's other machines with the Project %s: only they say yes to that, in booster's window", e.Share.Project)
}

// looked is the state as a look with no edit leaves it: what follows from where kalfa
// says that the Projects lie.
func (s *state) looked(now time.Time) *state {
	out := s.clone()
	out.settleTopics(s, now)
	out.settleMarks()
	return &out
}

// leaving is what an edit of before would bring to the other machines; nil for
// nothing. What is new there was written for them, but a new card that is made of
// others has their words.
func (s *state) leaving(before *state) *Share {
	was := map[string]bool{}
	before.every(func(c, holder *Card) { was[c.ID] = before.shared(*holder) })
	stayed := func(c *Card) bool { shared, there := was[c.ID]; return there && !shared }
	newOfStayed := func(c *Card) (is bool) {
		if _, there := was[c.ID]; !there {
			c.each(func(part *Card) { is = is || stayed(part) })
		}
		return is
	}
	var out Share
	var files []cardDoc
	type entry struct{ at, parts int } // in out.Cards, and how many parts it has there
	entries := map[string]*entry{}
	s.every(func(c, holder *Card) {
		made := c == holder && newOfStayed(c)
		if !made && !stayed(c) || !s.shared(*holder) {
			return
		}
		left := map[string]aside{}
		file := s.where.cardFile(*c, s.folderOf(*holder), left)
		if !made { // each call makes the new card anew, with another id: the yes is to its words
			files = append(files, file)
		}
		out.Project = c.Project
		e := entries[holder.ID]
		if e == nil {
			e = &entry{at: len(out.Cards)}
			entries[holder.ID] = e
			out.Cards = append(out.Cards, ShareCard{Name: holder.Name(), Says: []ShareText{}}) // in JSON a list is never null
		}
		part := 0
		if c != holder {
			e.parts++
			part = e.parts
		}
		out.Cards[e.at].Says = append(out.Cards[e.at].Says, textsOf(file, part)...)
		old, _ := before.anywhere(c.ID)
		if old == nil {
			old = c
		}
		out.LeftOut = append(out.LeftOut, before.leftOut(*old, *c, left[c.ID])...)
	})
	if len(files) == 0 {
		return nil
	}
	b, _ := json.Marshal([]any{files, out.Cards}) // texts, times and numbers
	sum := sha256.Sum256(append(b, out.Project...))
	out.Yes = hex.EncodeToString(sum[:])
	return &out
}

// textsOf are the words in a card's file, or of the part with that number, whose
// notes stand in the card that has it.
func textsOf(f cardDoc, part int) []ShareText {
	var out []ShareText
	say := func(name, text string) {
		if part > 0 {
			name = fmt.Sprintf("%s (part %d)", name, part)
		}
		if text != "" {
			out = append(out, ShareText{name, text})
		}
	}
	say("Title", f.Title)
	say("Goal", f.Goal)
	say("Done when", f.DoneWhen)
	say("Text", f.Body)
	say("Not before", f.Condition)
	for _, n := range f.Notes {
		if part == 0 {
			say("Note of "+n.Written.Format("2 Jan 2006 15:04"), n.Text)
			say("The window showed", n.Context)
		}
	}
	if m := f.Mark; m != nil {
		say("An agent marked it", strings.TrimSpace(string(m.Kind)+" "+m.Of+" "+m.Reason+" "+m.Proof))
	}
	if f.Task != nil {
		say("Task", f.Task.ID)
	}
	say("Pull request", f.PullRequest)
	if b := f.SentBack; b != nil {
		say("Sent back", b.Words)
	}
	if e := f.Closed; e != nil {
		if e.Session != nil {
			say("Sent to the session", e.Session.Title)
		}
		say("Result", e.Result)
		say("Done", e.Done)
	}
	return out
}

// leftOut names what a card has and its new file has not.
func (s *state) leftOut(old, c Card, a aside) []string {
	var out []string
	if len(a.Contexts) > 0 {
		out = append(out, "what the window showed when a note was written")
	}
	if t, err := s.topic(old.Topic); err == nil && c.Topic == "" {
		out = append(out, fmt.Sprintf("its topic “%s”", t.Name))
	}
	if old.Mark != nil && c.Mark == nil {
		out = append(out, "the mark that an agent gave it")
	}
	if len(a.Titles) > 0 {
		out = append(out, "the titles of the sessions that had it")
	}
	if a.Task != nil || a.BackTask != nil {
		out = append(out, "the link to its Task")
	}
	if a.PullRequest != "" {
		out = append(out, "the address of its pull request")
	}
	if a.Result != "" || a.Done != "" {
		out = append(out, "the result of its work")
	}
	return out
}

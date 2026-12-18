package cards

import (
	"fmt"
	"slices"
	"strings"
	"unicode"
)

// How a topic and its cards stay together when kalfa takes their Projects to the
// other machines, one after another and each while booster runs. The topic of
// several Local Projects lies at the place of none, where kalfa does not take it:
// it goes by booster's hand, once nothing holds it here. Until then its cards keep
// their link to it, which is an id and no word of it, and the Operator is told.

// hold is why a Local topic stays on this machine.
type hold struct {
	cards bool   // some of its cards stay
	word  string // the Project that stays and that its words name, or are of
}

func (h hold) isNone() bool { return h == hold{} }

// holdOf says what keeps a Local topic here.
func (s *state) holdOf(t Topic) hold {
	for _, c := range s.holders(t.ID) {
		if h, _ := s.where.home(c.Project); !h.Folder.Shared || !s.travels(*c) {
			return hold{cards: true}
		}
	}
	if t.Project != "" && !s.where.shared(t.Project) {
		return hold{word: t.Project}
	}
	return hold{word: s.where.namesStaying(t.Name + "\n" + t.About)}
}

// holders are the cards whose files have a card of the topic, each once.
func (s *state) holders(topic string) []*Card {
	var out []*Card
	s.every(func(c, holder *Card) {
		if c.Topic == topic && (len(out) == 0 || out[len(out)-1] != holder) {
			out = append(out, holder)
		}
	})
	return out
}

// travels says that a card goes to the other machines once its topic does: the Plan
// of a topic stays here for as long as that one.
func (s *state) travels(c Card) bool {
	c.Local = c.Local && !c.isTopic()
	return s.shared(c)
}

// namesStaying finds a Project of this machine alone that a text names, "" for none.
// It also finds the name at the begin of a word, as in its plural.
func (w where) namesStaying(text string) string {
	text = " " + wordsIn(text)
	for _, h := range w.Homes {
		if w.shared(h.Project) {
			continue
		}
		for _, name := range []string{h.Project, h.Key[strings.LastIndex(h.Key, "/")+1:]} {
			if words := wordsIn(name); words != "" && strings.Contains(text, " "+words) {
				return h.Project
			}
		}
	}
	return ""
}

// wordsIn is a text in small letters with one space between its words.
func wordsIn(text string) string {
	return strings.Join(strings.FieldsFunc(strings.ToLower(text), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }), " ")
}

// release lets a Local topic go to the other machines with its cards, when nothing
// holds it here any more. An empty one waits for its first card.
func (s *state) release(t *Topic) {
	if !t.Local || !s.where.asked || s.where.Forms.any() && s.follows != t.ID {
		return
	}
	cards := s.holders(t.ID)
	if len(cards) == 0 || !s.holdOf(*t).isNone() {
		return
	}
	t.Local = false
	if h, _ := s.where.home(t.Project); !h.Folder.Shared {
		t.Project = cards[0].Project
	}
	delete(s.at, t.ID) // it goes to the Project's folder
	for _, c := range cards {
		c.Local = c.Local && !(c.isTopic() && c.Topic == t.ID)
	}
}

// mayGo says that nothing holds a Local topic here but the Operator's yes: where kalfa
// keeps the cards, no word goes to the other machines that they were not shown.
func (s *state) mayGo(t Topic) bool {
	return t.Local && s.where.asked && s.where.Forms.any() && len(s.holders(t.ID)) > 0 && s.holdOf(t).isNone()
}

// LetTopicGo takes a topic to the other machines, where its cards are. name and about
// are what the Operator was shown: with other words now it is refused.
func (s *Store) LetTopicGo(id, name, about string) (Topic, error) {
	now, err := s.changed(func(st *state) error {
		t, err := st.topic(id)
		switch {
		case err != nil:
			return err
		case !st.mayGo(*t):
			return fmt.Errorf("%w: the topic stays here, since not all of its cards go to your other machines", ErrInvalid)
		case t.Name != name || t.About != about:
			return fmt.Errorf("%w: the topic has other words now: read them first", ErrInvalid)
		}
		st.follows = id
		return nil
	}, "")
	if err != nil {
		return Topic{}, err
	}
	t, err := now.topic(id)
	if err != nil {
		return Topic{}, err
	}
	return now.shownTopic(*t), nil
}

// keptLink says that a card was in its topic already, and that no change of booster's
// brought the two apart: kalfa took the one of them to another home, and the other
// one may follow.
func (s *state) keptLink(before *state, c, holder *Card) bool {
	old, its := before.anywhere(c.ID)
	if old != nil {
		return old.Topic == c.Topic && before.shared(*its) == s.shared(*holder)
	}
	return slices.ContainsFunc(c.parts(), func(p Card) bool { return p.Topic == c.Topic && s.keptLink(before, &p, holder) })
}

// apart tells the Operator of each topic whose cards are not all where it is, with
// the cards that the other machines show without it. Those of the archive are left
// out, since nobody can move them.
func (s *state) apart() []string {
	if !s.where.asked {
		return nil
	}
	var out []string
	for _, t := range s.topics {
		var names []string
		for _, c := range s.holders(t.ID) {
			if c.Archived == nil && !s.takes(t, *c) {
				names = append(names, "“"+c.Name()+"”")
			}
		}
		if len(names) == 0 {
			continue
		}
		list := strings.Join(names, ", ")
		if s.folderOfTopic(t).Shared {
			out = append(out, fmt.Sprintf("the topic “%s” goes to your other machines, and these cards of it stay here: %s", t.Name, list))
			continue
		}
		if s.mayGo(t) {
			out = append(out, fmt.Sprintf("the topic “%s” stays on this machine until you let its name go to the others, which show these cards without it: %s", t.Name, list))
			continue
		}
		why := "some of its cards stay here"
		if h := s.holdOf(t); h.word != "" {
			why = fmt.Sprintf("its words name %s or are of it, which stays here: rename the topic, or give the cards another one", h.word)
		}
		out = append(out, fmt.Sprintf("the topic “%s” stays on this machine, since %s. Your other machines show these cards without it: %s", t.Name, why, list))
	}
	return out
}

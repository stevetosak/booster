package cards

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// gates is a topic with a card of each of the Projects, the first one closed and
// the second one for later.
func gates(t *testing.T, h *homes, s *Store, name string, projects ...string) (topic string, list []Card) {
	t.Helper()
	for _, project := range projects {
		c := h.add(s, project, "a note of "+project)
		list = append(list, must(t)(s.Shape(c.ID, Shape{TopicName: new(name)})))
	}
	must(t)(s.Close(list[0].ID, Closing{}))
	if len(list) > 1 {
		must(t)(s.Shape(list[1].ID, Shape{Later: new(true)}))
	}
	return list[0].Topic, list
}

func (h *homes) keep(when string, s *Store, topic string, list []Card) {
	h.t.Helper()
	for _, c := range list {
		if got := must(h.t)(s.Get(c.ID)); got.Topic != topic {
			h.t.Errorf("%s: the card of %s is in the topic %q, want %q", when, c.Project, got.Topic, topic)
		}
	}
}

// TestATopicGoesWithItsCards to the shared home, with its id, whichever Project goes
// first and whenever booster looks. Until the last one went it stays, the cards keep
// it, and the Operator is told which ones the other machines show without it.
func TestATopicGoesWithItsCards(t *testing.T) {
	for _, looks := range []bool{false, true} {
		for _, order := range [][]string{{"ledger", "orchard"}, {"orchard", "ledger"}} {
			h := newHomes(t)
			s := h.store("state")
			topic, list := gates(t, h, s, "Gates", "ledger", "orchard", "ledger")
			m, err := s.Merge([]string{list[2].ID, must(t)(s.Shape(h.add(s, "ledger", "a part").ID, Shape{TopicName: new("Gates")})).ID}, false, "")
			if err != nil {
				t.Fatal(err)
			}
			list[2] = m
			h.lies("before", nameOfTopic(topic), h.rest())
			between := func(step string) {
				if looks {
					look(t, s)
					h.keep("after "+step, s, topic, list)
				}
			}
			h.syncAdd(order[0], between)
			if looks {
				look(t, s)
				h.lies("with one Project gone", nameOfTopic(topic), h.rest())
				says := strings.Join(s.Problems(), "\n")
				for _, c := range list {
					if told := strings.Contains(says, "a note of "+c.Project); told != (c.Project == order[0]) {
						t.Errorf("the card of %s, told %v: %s", c.Project, told, says)
					}
				}
				if !strings.Contains(says, "Gates") {
					t.Errorf("the topic is not named: %s", says)
				}
			}
			h.syncAdd(order[1], between)
			look(t, s)
			h.keep("after both went", s, topic, list)
			if got := s.Topics(); len(got) != 1 || got[0].ID != topic || got[0].Of != OfShared {
				t.Errorf("the topics: %+v", got)
			}
			h.lies("after both went", nameOfTopic(topic), h.of(must(t)(s.Get(list[0].ID)).Project))
			if p := s.Problems(); len(p) != 0 {
				t.Errorf("problems: %v", p)
			}
			sameAfterRestart(t, "the next core", s)
		}
	}
}

// TestATopicWithAWordOfAProjectThatStays does not go, and goes once it has another
// name.
func TestATopicWithAWordOfAProjectThatStays(t *testing.T) {
	for _, name := range []string{"The Orchards and more", "scratch"} {
		h := newHomes(t)
		h.projects = append(h.projects, homeProject{"mill", "github.com/desk/mill", false})
		s := h.store("state")
		topic, list := gates(t, h, s, name, "ledger", "mill")
		h.syncAdd("ledger", nil)
		h.syncAdd("mill", nil)
		look(t, s)
		h.keep("with the word", s, topic, list)
		h.lies("with the word", nameOfTopic(topic), h.rest())
		if b := asJSON(t, h.sharedFiles()); strings.Contains(b, name) {
			t.Errorf("the name went: %s", b)
		}
		says := strings.Join(s.Problems(), "\n")
		for _, text := range []string{name, "a note of ledger", "a note of mill", "rename"} {
			if !strings.Contains(says, text) {
				t.Errorf("the Operator is not told of %q: %s", text, says)
			}
		}
		sameAfterRestart(t, "the next core", s)
		if _, err := s.EditTopic(Operator, topic, new("Trees"), nil); err != nil {
			t.Fatal(err)
		}
		h.keep("renamed", s, topic, list)
		h.lies("renamed", nameOfTopic(topic), h.of("ledger"))
		if p := s.Problems(); len(p) != 0 {
			t.Errorf("problems: %v", p)
		}
	}
}

// TestAnEmptyLocalTopicIsUsedAgain with its own id, by cards that go to the other
// machines too, also closed ones.
func TestAnEmptyLocalTopicIsUsedAgain(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	topic, list := gates(t, h, s, "Gates", "ledger", "orchard", "orchard")
	for _, c := range list { // as a booster did that dropped the links
		if c.ID == list[0].ID {
			must(t)(s.PutBack(c.ID, Back{}))
		}
		must(t)(s.Shape(c.ID, Shape{TopicName: new(""), Later: new(false)}))
	}
	must(t)(s.Close(list[0].ID, Closing{}))
	c := h.add(s, "harbor", "x")
	if _, err := s.Place(c.ID, Place{Topic: &topic}); !errors.Is(err, ErrInvalid) {
		t.Errorf("its words are of a Project that stays: %v", err)
	}
	h.syncAdd("ledger", nil)
	h.syncAdd("orchard", nil)
	look(t, s)
	h.lies("empty", nameOfTopic(topic), h.rest())
	if got := s.Topics(); len(got) != 1 || got[0].Of != "" {
		t.Errorf("the empty topic: %+v", got)
	}
	s = again(t, s)
	for _, c := range list {
		must(t)(s.Shape(c.ID, Shape{TopicName: new("gates")}))
	}
	h.keep("used again", s, topic, list)
	h.lies("used again", nameOfTopic(topic), h.of("ledger"))
	if n := len(s.Topics()); n != 1 {
		t.Errorf("%d topics", n)
	}
	if _, err := s.Shape(list[0].ID, Shape{TopicName: new("Other")}); !errors.Is(err, ErrClosed) {
		t.Errorf("an agent moves a closed card: %v", err)
	}
	if _, err := s.Shape(list[0].ID, Shape{TopicName: new("gates"), Title: new("x")}); !errors.Is(err, ErrClosed) {
		t.Errorf("an agent writes on a closed card: %v", err)
	}
	sameAfterRestart(t, "the next core", s)
}

// TestAPlanOfATopicHoldsItHere until the Operator reads what goes with it.
func TestAPlanOfATopicHoldsItHere(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	topic, _ := gates(t, h, s, "Gates", "ledger", "ledger", "orchard")
	p, err := s.TopicToReady(topic, "", "")
	if err != nil {
		t.Fatal(err)
	}
	h.syncAdd("ledger", nil)
	h.syncAdd("orchard", nil)
	look(t, s)
	h.lies("the Plan", nameOfCard(p.ID), h.rest())
	h.lies("its topic", nameOfTopic(topic), h.rest())
	_, err = s.Edit(p.ID, Edit{Project: &p.Project})
	var e *ShareError
	if !errors.As(err, &e) {
		t.Fatalf("it is not asked for: %v", err)
	}
	must(t)(s.Edit(p.ID, Edit{Project: &p.Project, Share: e.Share.Yes}))
	h.lies("the Plan with the yes", nameOfCard(p.ID), h.of(p.Project))
	h.lies("its topic with the yes", nameOfTopic(topic), h.of("ledger"))
	h.keep("with the yes", s, topic, []Card{p})
	sameAfterRestart(t, "the next core", s)
}

// TestAStopWhileATopicGoes leaves it in one place, and its cards in it.
func TestAStopWhileATopicGoes(t *testing.T) {
	for writes := range 6 {
		h := newHomes(t)
		s := h.store("state")
		topic, list := gates(t, h, s, "Gates", "ledger", "orchard")
		h.syncAdd("ledger", nil)
		h.syncAdd("orchard", nil)
		stopped := New(s.disk.dir, h, nil)
		failAfter(stopped, writes)
		_ = stopped.Load()
		s = again(t, s)
		h.keep("after the stop", s, topic, list)
		h.lies("after the stop", nameOfTopic(topic), h.of("ledger"))
	}
	// Also where the new file is there and the old one was not taken away.
	h := newHomes(t)
	s := h.store("state")
	topic, list := gates(t, h, s, "Gates", "ledger", "orchard")
	old := filepath.Join(h.rest().Dir, nameOfTopic(topic))
	b := contents(t, old)
	h.syncAdd("ledger", nil)
	h.syncAdd("orchard", nil)
	look(t, s)
	info, err := os.Stat(filepath.Join(h.of("ledger").Dir, nameOfTopic(topic)))
	if err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(os.WriteFile(old, b, 0o600), os.Chtimes(old, info.ModTime(), info.ModTime().Add(-1))); err != nil {
		t.Fatal(err)
	}
	s = again(t, s)
	h.lies("there twice", nameOfTopic(topic), h.of("ledger"))
	h.keep("there twice", s, topic, list)
}

// slowHomes lets something happen between an answer and its arrival.
type slowHomes struct {
	*homes
	meanwhile func()
}

func (h *slowHomes) Ask(ctx context.Context) (Answer, error) {
	out, err := h.homes.Ask(ctx)
	if then := h.meanwhile; then != nil {
		h.meanwhile = nil
		then()
	}
	return out, err
}

// TestASecondProjectGoesWhileBoosterAsks where the first one went: the answer is older
// than the second move, so it is asked for again, and the topic follows its cards.
func TestASecondProjectGoesWhileBoosterAsks(t *testing.T) {
	h := &slowHomes{homes: newHomes(t)}
	s := New(t.TempDir(), h, nil)
	s.disk.put = putQuick
	if err := s.Load(); err != nil {
		t.Fatal(err)
	}
	topic, list := gates(t, h.homes, s, "gates", "ledger", "orchard")
	h.syncAdd("ledger", nil)
	h.meanwhile = func() { h.syncAdd("orchard", nil) }
	look(t, s)
	h.keep("after both went", s, topic, list)
	if got := s.Topics(); len(got) != 1 || got[0].Of != OfShared {
		t.Errorf("the topic is %+v, and the Operator is told %q", got, s.Problems())
	}
	asks := h.asks
	look(t, s)
	if h.asks != asks {
		t.Error("it is asked again with nothing new")
	}
}

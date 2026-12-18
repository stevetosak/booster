package cardwork

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

// desk is a world with a Giver and a stand-in for the session host. A test calls
// look itself, so that each step is one look.
type desk struct {
	*world
	g       *Giver
	owners  map[string]string // by the Project
	asked   int               // the calls of Owner
	openErr error
	sendErr error
	opened  int
	lines   map[string][]session.Prompt // what waits, by the session
	got     map[string][]string         // what each agent got
	changes int
}

func newDesk(t *testing.T) *desk {
	t.Helper()
	d := &desk{world: newWorld(t), owners: map[string]string{"harbor": "pilot"}, lines: map[string][]session.Prompt{}, got: map[string][]string{}}
	d.giver()
	return d
}

func (d *desk) giver() {
	d.g = NewGiver(d.Deck, GiverSources{
		Owner: func(_ context.Context, project string) (string, error) {
			d.asked++
			if a, ok := d.owners[project]; ok {
				return a, nil
			}
			return "", fmt.Errorf("no Agent of kalfa's registry owns the Project %s", project)
		},
		KnownOwner: func(project string) (string, bool) { a, ok := d.owners[project]; return a, ok },
		Open: func(_ context.Context, agent string) (session.Info, error) {
			if s, ok := mainOf(agent, d.sessions); ok {
				return s, nil
			}
			if d.openErr != nil {
				return session.Info{}, d.openErr
			}
			d.opened++
			return d.start(fmt.Sprintf("m%d", d.opened), agent), nil
		},
		Sessions: func() []session.Info {
			out := slices.Clone(d.sessions)
			for i := range out {
				if line := d.lines[out[i].ID]; len(line) > 0 {
					out[i].Waiting = &session.Waiting{Count: len(line)}
					for _, p := range line {
						if p.Key != "" {
							out[i].Waiting.Keys = append(out[i].Waiting.Keys, p.Key)
						}
					}
				}
			}
			return out
		},
		Prompt: func(id string, p session.Prompt) (session.Delivery, error) {
			if d.sendErr != nil {
				return session.Delivery{}, d.sendErr
			}
			if !d.lives(id) {
				return session.Delivery{}, session.ErrNoSession
			}
			d.lines[id] = append(d.lines[id], p)
			return session.Delivery{Queued: true}, nil
		},
		Withdraw: func(id, key string) (bool, error) {
			if !d.lives(id) {
				return false, session.ErrNoSession
			}
			before := len(d.lines[id])
			d.lines[id] = slices.DeleteFunc(d.lines[id], func(p session.Prompt) bool { return p.Key == key })
			return len(d.lines[id]) < before, nil
		},
		OnChange: func() { d.changes++ },
	})
}

func (d *desk) lives(id string) bool { return now{sessions: d.sessions}.lives(id) }

// start has a main session of an Agent live.
func (d *desk) start(id, agent string) session.Info {
	s := session.Info{ID: id, Title: "the desk", Kind: session.KindClaude, Dir: "/src/harbor", KalfaAgent: agent, KalfaRole: kalfa.RoleMain, Started: noon, Status: &agentstate.Status{State: agentstate.Idle}}
	d.sessions = append(d.sessions, s)
	return s
}

func (d *desk) end(id string) {
	d.sessions = slices.DeleteFunc(d.sessions, func(s session.Info) bool { return s.ID == id })
	delete(d.lines, id)
}

func (d *desk) look() { d.g.look(context.Background()) }

// take types the first prompt that waits in a session; told says that the host
// tells it, as it does unless the core stops there.
func (d *desk) take(id string, told bool) string {
	d.t.Helper()
	if len(d.lines[id]) == 0 {
		d.t.Fatalf("nothing waits in %s", id)
	}
	p := d.lines[id][0]
	d.lines[id] = d.lines[id][1:]
	d.got[id] = append(d.got[id], p.Text)
	if told && p.Key != "" {
		d.g.Typed(id, p.Key)
	}
	return p.Text
}

// restart is the next core over the same files and sessions.
func (d *desk) restart() {
	d.t.Helper()
	store := cards.New(d.dir, nil, nil)
	if err := store.Load(); err != nil {
		d.t.Fatal(err)
	}
	d.Deck = New(store, d.Deck.src)
	d.giver()
}

// ready is a new card in Ready.
func (d *desk) ready(project, text string) string {
	d.t.Helper()
	c, err := d.Add(cards.Draft{Project: project, Text: text})
	if err != nil {
		d.t.Fatal(err)
	}
	d.place(c.ID, cards.Ready)
	return c.ID
}

func (d *desk) place(id string, column cards.Column) {
	d.t.Helper()
	if _, err := d.Place(id, cards.Place{Column: &column}); err != nil {
		d.t.Fatal(err)
	}
}

func (d *desk) says(when, id, want string) Start {
	d.t.Helper()
	s := d.get(id).Start
	if s == nil {
		d.t.Fatalf("%s: the card shows nothing, want %q", when, want)
	}
	if got := s.Text(); got != want {
		d.t.Errorf("%s: %q, want %q", when, got, want)
	}
	return *s
}

func (d *desk) waiting(when, id string, want int) {
	d.t.Helper()
	if n := len(d.lines[id]); n != want {
		d.t.Errorf("%s: %d prompts wait in %s, want %d", when, n, id, want)
	}
}

func TestAReadyCardGoesToItsAgentOnce(t *testing.T) {
	d := newDesk(t)
	id := d.ready("harbor", "open the gate")
	d.says("before the look", id, "goes to its Agent now")
	d.look()
	s := d.says("in the line", id, "waits for its turn in session m1")
	if s.Session.Title != "the desk" || s.At.IsZero() || d.opened != 1 {
		t.Errorf("%+v, %d sessions started", s, d.opened)
	}
	d.look()
	d.waiting("after another look", "m1", 1)
	d.restart()
	d.look()
	d.waiting("after a restart", "m1", 1)
	text := d.take("m1", true)
	if !strings.Contains(text, id) || !strings.Contains(text, "open the gate") || strings.Contains(strings.SplitN(text, "\n", 2)[0], "gate") {
		t.Errorf("the prompt:\n%s", text)
	}
	d.look()
	d.says("once the agent has it", id, "given to session m1")
	d.look()
	d.restart()
	d.look()
	d.waiting("at the end", "m1", 0)

	d.end("m1")
	d.look()
	if s := d.says("its session has ended", id, "given to session m1, which has ended"); !s.Ended || d.opened != 1 {
		t.Errorf("%+v, %d sessions started", s, d.opened)
	}
	if _, err := d.GiveAgain(id); err != nil {
		t.Fatal(err)
	}
	d.look()
	d.says("given again", id, "waits for its turn in session m2")
	if text := d.take("m2", true); !strings.Contains(text, "has given again") {
		t.Errorf("the prompt does not say so:\n%s", text)
	}
	d.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}
	d.reread()
	d.link(id, "feat-gate")
	if c := d.get(id); c.Start != nil || c.Column != InWork {
		t.Errorf("in work: %+v in %s", c.Start, c.Column)
	}
	if _, err := d.GiveAgain(id); !errors.Is(err, cards.ErrNotReady) {
		t.Errorf("given again in work: %v", err)
	}
}

// TestTenCardsAtOnce: they come one after the other in the order of Ready, and
// what else the session gets stands between them.
func TestTenCardsAtOnce(t *testing.T) {
	d := newDesk(t)
	var ids []string
	for i := range 10 {
		ids = append(ids, d.ready("harbor", fmt.Sprintf("words %d", i)))
	}
	d.look()
	d.waiting("ten cards", "m1", 1)
	d.says("the second", ids[1], "goes to its Agent after the card before it")
	d.says("the last", ids[9], "goes to its Agent after the 9 cards before it")
	if _, err := d.GiveAgain(ids[9]); !errors.Is(err, cards.ErrOnItsWay) {
		t.Errorf("given again in the line: %v", err)
	}
	if d.changes != 1 {
		t.Errorf("%d changes told, want 1", d.changes)
	}
	// The Operator puts the last one second while the first waits.
	if _, err := d.Place(ids[9], cards.Place{Column: new(cards.Ready), Before: new(ids[1])}); err != nil {
		t.Fatal(err)
	}
	want := slices.Insert(slices.Clone(ids[:9]), 1, ids[9])
	for i, id := range want {
		d.look()
		d.waiting(fmt.Sprintf("card %d", i), "m1", 1)
		d.lines["m1"] = append(d.lines["m1"], session.Prompt{Text: fmt.Sprintf("result %d", i)})
		if text := d.take("m1", true); !strings.Contains(text, id) {
			t.Fatalf("prompt %d is not for %s", i, id)
		}
		d.take("m1", true)
	}
	d.look()
	d.waiting("at the end", "m1", 0)
	if len(d.got["m1"]) != 20 {
		t.Errorf("%d prompts, want ten cards and ten results", len(d.got["m1"]))
	}
}

// TestEachAgentHasALineOfItsOwn, also one of several Projects.
func TestEachAgentHasALineOfItsOwn(t *testing.T) {
	d := newDesk(t)
	d.owners["ledger"] = "clerk"
	first, other := d.ready("harbor", "one"), d.ready("ledger", "two")
	d.look()
	d.says("the first Agent's", first, "waits for its turn in session m1")
	d.says("the other one's", other, "waits for its turn in session m2")
	d = newDesk(t)
	d.owners["ledger"] = "pilot"
	first, other = d.ready("harbor", "one"), d.ready("ledger", "two")
	d.look()
	d.says("one Agent, the first Project", first, "waits for its turn in session m1")
	d.says("one Agent, the other Project", other, "goes to its Agent after the card before it")
}

func TestBackToInboxTakesTheYesBack(t *testing.T) {
	d := newDesk(t)
	early, late := d.ready("harbor", "one"), d.ready("harbor", "two")
	d.look()
	d.place(early, cards.Inbox)
	d.look()
	d.waiting("the next one takes the place", "m1", 1)
	if text := d.take("m1", true); !strings.Contains(text, late) || strings.Contains(text, early) {
		t.Errorf("the prompt is not of the one that is left:\n%s", text)
	}
	d.look()
	d.place(late, cards.Inbox)
	d.look()
	text := d.take("m1", true)
	if !strings.Contains(text, late) || !strings.Contains(text, "yes to it is gone") || !strings.Contains(text, "moved it back to Inbox") {
		t.Errorf("the agent that has it is told:\n%s", text)
	}
	d.look()
	d.waiting("told once", "m1", 0)

	d.place(late, cards.Ready)
	d.look()
	d.says("another yes", late, "waits for its turn in session m1")
	if text := d.take("m1", true); !strings.HasPrefix(text, "Start the work of a card of booster's Board: the Operator moved it to Ready.") || !strings.Contains(text, "two") {
		t.Errorf("the new yes is not as the first:\n%s", text)
	}
	d.end("m1")
	d.place(late, cards.Inbox)
	d.look()
	if d.opened != 1 || len(d.sessions) != 0 {
		t.Error("a session started to hear that a yes is gone")
	}
}

// TestWhyAYesIsGone: closed, deleted, merged, of another Project; and no word
// where the work began.
func sentTo(d *desk, id, session string) error {
	_, err := d.Send([]string{id}, func([]cards.Card) (cards.Session, error) { return cards.Session{ID: session}, nil })
	return err
}

func TestWhyAYesIsGone(t *testing.T) {
	for name, c := range map[string]struct {
		do   func(d *desk, id string) error
		want string
	}{
		"closed":  {func(d *desk, id string) error { _, err := d.Close(id, cards.Closing{}); return err }, "the Operator closed it"},
		"deleted": {func(d *desk, id string) error { return d.Delete(id) }, "not on the Board any more"},
		"merged": {func(d *desk, id string) error {
			other, err := d.Add(cards.Draft{Project: "harbor", Text: "another"})
			if err == nil {
				_, err = d.Merge([]string{id, other.ID}, false, "")
			}
			return err
		}, "a part of the card"},
		"sent to another session": {func(d *desk, id string) error { return sentTo(d, id, "s9") }, "the Operator sent it to the session s9 by hand"},
		"sent to its own session": {func(d *desk, id string) error { return sentTo(d, id, "m1") }, ""},
		"in another Project":      {func(d *desk, id string) error { _, err := d.Edit(id, cards.Edit{Project: new("ledger")}); return err }, "given anew"},
		"begun":                   {func(d *desk, id string) error { d.link(id, "feat-gate"); return nil }, ""},
		"begun, then closed": {func(d *desk, id string) error {
			d.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}
			d.reread()
			d.link(id, "feat-gate")
			d.closeGate()
			_, err := d.Close(id, cards.Closing{How: cards.Accepted})
			return err
		}, ""},
	} {
		d := newDesk(t)
		id := d.ready("harbor", "one")
		d.look()
		d.take("m1", true)
		d.look()
		if err := c.do(d, id); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		d.look()
		if c.want == "" {
			d.waiting(name, "m1", 0)
			continue
		}
		if text := d.take("m1", true); !strings.Contains(text, c.want) {
			t.Errorf("%s:\n%s", name, text)
		}
	}
}

// TestACardThatNoSessionCouldGet says why, and is tried again at a sign, not at
// each look.
func TestACardThatNoSessionCouldGet(t *testing.T) {
	d := newDesk(t)
	id := d.ready("ledger", "one")
	for range 3 {
		d.look()
	}
	d.says("no Agent", id, "not given: no Agent of kalfa's registry owns the Project ledger")
	if d.asked != 1 {
		t.Errorf("the registry was asked %d times for it, want 1", d.asked)
	}
	if _, err := d.GiveAgain(id); err != nil {
		t.Fatal(err)
	}
	d.look()
	if d.asked != 2 {
		t.Errorf("the Operator's ask did not try it: %d", d.asked)
	}
	d.owners["ledger"] = "clerk"
	d.openErr = errors.New("the main session of clerk cannot start: no checkout")
	for range 3 {
		d.look()
	}
	d.says("no session starts", id, "not given: the main session of clerk cannot start: no checkout")
	d.openErr = nil
	d.look()
	d.says("with nothing that says it would go", id, "not given: the main session of clerk cannot start: no checkout")
	d.start("c1", "clerk") // the Operator opens the Agent
	d.look()
	d.says("once its main session lives", id, "waits for its turn in session c1")

	// It ends before the agent took the card; the keeper starts another one.
	d.end("c1")
	d.look()
	d.says("ended too early", id, "not given: its session ended before it took the card")
	d.look()
	if d.opened != 0 {
		t.Error("a main session that ended was started for it")
	}
	d.start("c2", "clerk")
	d.look()
	d.says("with the next one", id, "waits for its turn in session c2")
}

// TestACardWithNoProject is of nobody until the Operator chooses its Project.
func TestACardWithNoProject(t *testing.T) {
	d := newDesk(t)
	const id = "aaaaaaaa"
	if err := os.MkdirAll(filepath.Join(d.dir, "cards"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(d.dir, "cards", id+".json"), []byte(`{"schema":1,"id":"aaaaaaaa","column":"inbox","title":"The tap","notes":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	d.restart()
	d.place(id, cards.Ready)
	d.look()
	d.says("with no Project", id, "not given: it has no Project: choose one on the card")
	if d.asked != 0 {
		t.Errorf("the registry was asked %d times for no Project", d.asked)
	}
	if _, err := d.Edit(id, cards.Edit{Project: new("harbor")}); err != nil {
		t.Fatal(err)
	}
	d.look()
	d.says("with a Project", id, "waits for its turn in session m1")
}

// TestAFailureIsTriedOncePerAgent: ten cards of an Agent that cannot start do not
// start it ten times, and the next core tries anew.
func TestAFailureIsTriedOncePerAgent(t *testing.T) {
	d := newDesk(t)
	d.openErr = errors.New("no checkout")
	tries := 0
	open := d.g.src.Open
	d.g.src.Open = func(ctx context.Context, agent string) (session.Info, error) { tries++; return open(ctx, agent) }
	a, b := d.ready("harbor", "one"), d.ready("harbor", "two")
	d.look()
	d.look()
	d.says("the first", a, "not given: no checkout")
	d.says("the second", b, "not given: no checkout")
	if tries != 1 {
		t.Errorf("tried %d times, want 1", tries)
	}
	d.openErr = nil
	d.restart()
	d.look()
	d.says("by the next core", a, "waits for its turn in session m1")
}

func TestALineThatIsFull(t *testing.T) {
	d := newDesk(t)
	d.start("m1", "pilot")
	d.lines["m1"] = []session.Prompt{{Text: "a"}, {Text: "b"}}
	d.sendErr = session.ErrQueueFull
	id := d.ready("harbor", "one")
	d.look()
	if _, err := d.GiveAgain(id); err != nil {
		t.Errorf("given again at once: %v", err)
	}
	d.look()
	d.look()
	d.says("full", id, "not given: the line of session m1 is full, with 2 prompts")
	d.sendErr = nil
	d.look()
	d.waiting("no room yet", "m1", 2)
	d.take("m1", true)
	d.look()
	d.says("with room", id, "waits for its turn in session m1")
}

// TestWhatTheLastCoreLeft: each way in which a core can stop while it gives a
// card ends in one prompt.
func TestWhatTheLastCoreLeft(t *testing.T) {
	for name, c := range map[string]struct {
		leave func(d *desk, id string)
		want  string
		more  int // the prompts that the agent still gets
	}{
		"before the host got it": {func(d *desk, id string) {
			d.g.src.Prompt = func(string, session.Prompt) (session.Delivery, error) { panic("the core stops") }
			defer func() { _ = recover() }()
			d.look()
		}, "waits for its turn in session m1", 1},
		"before it wrote that the host has it": {func(d *desk, id string) {
			send := d.g.src.Prompt
			d.g.src.Prompt = func(s string, p session.Prompt) (session.Delivery, error) { _, _ = send(s, p); panic("the core stops") }
			defer func() { _ = recover() }()
			d.look()
		}, "waits for its turn in session m1", 1},
		"while it waits": {func(d *desk, id string) { d.look() }, "waits for its turn in session m1", 1},
		"before it wrote that the agent has it": {func(d *desk, id string) {
			d.look()
			d.take("m1", false)
		}, "given to session m1", 0},
		"once the agent has it": {func(d *desk, id string) {
			d.look()
			d.take("m1", true)
			d.look()
		}, "given to session m1", 0},
		"with a record that was lost": {func(d *desk, id string) {
			d.look()
			_, starts := d.Store.Board()
			if err := d.Store.Ungive(id, starts.Given[id]); err != nil {
				t.Fatal(err)
			}
		}, "waits for its turn in session m1", 1},
	} {
		d := newDesk(t)
		d.start("m1", "pilot")
		id := d.ready("harbor", "one")
		c.leave(d, id)
		d.restart()
		d.look()
		d.look()
		d.says(name, id, c.want)
		d.waiting(name, "m1", c.more)
	}
}

func TestACardThatWaitsIsGivenAgain(t *testing.T) {
	for name, end := range map[string]func(d *desk, other string){
		"a result": func(d *desk, other string) {
			d.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}
			d.reread()
			d.link(other, "feat-gate")
			d.look()
			d.waiting("while the other is in work", "m1", 0)
			d.closeGate()
		},
		"closed":  func(d *desk, other string) { _, _ = d.Close(other, cards.Closing{}) },
		"deleted": func(d *desk, other string) { _ = d.Delete(other) },
	} {
		d := newDesk(t)
		other := d.ready("harbor", "the other")
		id := d.ready("harbor", "one")
		for range 2 {
			d.look()
			d.take("m1", true)
		}
		if c, err := d.Wait(id, other, "the same files"); err != nil || c.Start.State != StartWaits {
			t.Fatalf("%+v, %v", c.Start, err)
		}
		d.look()
		s := d.says(name+", before", id, "waits for "+other+" (the other): the same files")
		if s.Session == nil || s.Session.ID != "m1" || s.Since.IsZero() {
			t.Errorf("who has it: %+v", s)
		}
		d.waiting(name+", before", "m1", 0)
		end(d, other)
		d.restart() // also when the core stops in between
		d.look()
		d.look()
		d.says(name, id, "waits for its turn in session m1")
		var text string
		for len(d.lines["m1"]) > 0 { // the other card's yes may be gone, which is told too
			text = d.take("m1", true)
		}
		if !strings.Contains(text, id) || !strings.Contains(text, "see first what came of it: booster card show "+other) {
			t.Errorf("%s, the prompt:\n%s", name, text)
		}
		d.look()
		d.look()
		d.waiting(name+", once only", "m1", 0)
	}
}

func TestWhatACardWaitsFor(t *testing.T) {
	d := newDesk(t)
	d.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}
	d.sessions = []session.Info{worker("w", agentstate.Working, "")}
	d.reread()
	d.start("m1", "pilot")
	id := d.ready("harbor", "one")
	closed := d.ready("harbor", "closed")
	if _, err := d.Close(closed, cards.Closing{}); err != nil {
		t.Fatal(err)
	}
	for name, c := range map[string]struct {
		id, other, reason string
		want              error
	}{
		"itself":         {id, id, "r", cards.ErrInvalid},
		"a closed one":   {id, closed, "r", cards.ErrInvalid},
		"an unknown one": {id, "gone", "r", cards.ErrNotFound},
		"no reason":      {id, "task:harbor:feat-gate", "", cards.ErrInvalid},
		"a made card":    {"task:harbor:feat-gate", id, "r", ErrMade},
	} {
		if _, err := d.Wait(c.id, c.other, c.reason); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
	}

	// For a Task that no card is tied to, until it is closed.
	if _, err := d.Wait(id, "task:harbor:feat-gate", "its files"); err != nil {
		t.Fatal(err)
	}
	d.look()
	d.says("for a Task", id, "waits for task:harbor:feat-gate (Gate): its files")
	d.waiting("a card that waits before it was given", "m1", 0)
	d.closeGate()
	d.look()
	d.says("once that is closed", id, "waits for its turn in session m1")

	// The Operator does not wait for it.
	d = newDesk(t)
	other, id := d.ready("harbor", "the other"), d.ready("harbor", "one")
	if _, err := d.Wait(id, other, "the same files"); err != nil {
		t.Fatal(err)
	}
	if _, err := d.GiveAgain(id); err != nil {
		t.Fatal(err)
	}
	d.look()
	d.take("m1", true)
	d.look()
	if text := d.take("m1", true); !strings.Contains(text, "given now all the same") || !strings.Contains(text, other+" (the same files)") {
		t.Errorf("the prompt:\n%s", text)
	}
	// The agent takes its word back.
	if _, err := d.Wait(id, other, "the same files"); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Unwait(id); err != nil {
		t.Fatal(err)
	}
	d.look()
	d.says("taken back", id, "given to session m1")
	d.waiting("taken back", "m1", 0)
}

// TestThePromptOfEachForm: what it asks for follows from what the card has.
func TestThePromptOfEachForm(t *testing.T) {
	d := newDesk(t)
	has := func(name, text string, wants, nots []string) {
		t.Helper()
		for _, want := range append(wants, "Operator's yes to this work, and to nothing that asks for a yes of its own", "booster card link -task <Task>", "booster card wait -for") {
			if !strings.Contains(text, want) {
				t.Errorf("%s: no %q in\n%s", name, want, text)
			}
		}
		for _, not := range nots {
			if strings.Contains(text, not) {
				t.Errorf("%s: %q in\n%s", name, not, text)
			}
		}
	}
	textOf := func(id string) string {
		c, err := d.Store.Get(id)
		if err != nil {
			t.Fatal(err)
		}
		return d.startPrompt(c)
	}
	raw := d.ready("harbor", "two lines\nof words")
	has("raw", textOf(raw), []string{"    two lines\n    of words", "no goal and no Done when", "kalfa agents worker"}, []string{"Title:", "Plan page"})
	if _, err := d.Shape(raw, cards.Shape{Title: new("The gate"), Goal: new("It opens")}); err != nil {
		t.Fatal(err)
	}
	has("with a goal", textOf(raw), []string{"Title: The gate", "Goal: It opens", "no Done when yet"}, []string{"no goal"})
	if _, err := d.Shape(raw, cards.Shape{DoneWhen: new("It is open")}); err != nil {
		t.Fatal(err)
	}
	has("shaped", textOf(raw), []string{"Done when: It is open"}, []string{"card shape"})

	second := d.ready("harbor", "more words")
	for _, plan := range []bool{false, true} {
		m, err := d.Merge([]string{raw, second}, plan, "")
		if err != nil {
			t.Fatal(err)
		}
		wants, nots := []string{"The Operator made it of 2 cards", "of words", "more words", "kalfa agents worker"}, []string{"Plan page"}
		if plan {
			wants, nots = []string{"Its work is one Plan. The Operator made it of 2 cards", "more words", "kalfa agents orchestrator --plan", "what the words above ask for as its steps"}, nil
		}
		has(fmt.Sprintf("merged, a Plan %v", plan), textOf(m.ID), wants, nots)
		if _, err := d.Split(m.ID, ""); err != nil {
			t.Fatal(err)
		}
	}

	for i, project := range []string{"ledger", "harbor", "harbor"} {
		c, err := d.Add(cards.Draft{Project: project, Text: fmt.Sprintf("step words %d", i)})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := d.Shape(c.ID, cards.Shape{TopicName: new("Locks"), TopicAbout: new("what keeps them shut")}); err != nil {
			t.Fatal(err)
		}
	}
	p, err := d.TopicToReady(d.Topics()[0].ID, "", "")
	if err != nil {
		t.Fatal(err)
	}
	has("a topic", textOf(p.ID), []string{"It is a whole topic (what keeps them shut) as one Plan of 3 cards", "Title: Locks", "Card 1 of 3", "step words 2", "Card 3 of 3", ", of the Project ledger", "goes to that Agent as a request", "the cards above as its steps"}, nil)
}

// TestAPartIsReadAndNotChanged: an agent that still has its id finds out where
// it is.
func TestAPartIsReadAndNotChanged(t *testing.T) {
	d := newDesk(t)
	a, b := d.ready("harbor", "one"), d.ready("harbor", "two")
	m, err := d.Merge([]string{a, b}, false, "")
	if err != nil {
		t.Fatal(err)
	}
	if c := d.get(a); c.In != m.ID || c.Notes[0].Text != "one" || c.Start != nil {
		t.Errorf("the part: %+v", c)
	}
	_, shape := d.Shape(a, cards.Shape{Goal: new("g")})
	_, link := d.Link(a, cards.Links{Task: &cards.Task{ID: "t"}})
	_, place := d.Place(a, cards.Place{Column: new(cards.Inbox)})
	for name, err := range map[string]error{"shape": shape, "link": link, "place": place, "delete": d.Delete(a)} {
		if !errors.Is(err, ErrPart) || !strings.Contains(err.Error(), m.ID) {
			t.Errorf("%s: %v", name, err)
		}
	}
	d.link(m.ID, "feat-gate")
	if _, err := d.Split(m.ID, ""); !errors.Is(err, ErrBegun) {
		t.Errorf("undone in work: %v", err)
	}
	if _, err := d.Merge([]string{m.ID, d.ready("harbor", "three")}, false, ""); !errors.Is(err, ErrBegun) {
		t.Errorf("merged in work: %v", err)
	}
}

// TestStopWaitsForTheLook, since a look that sees the sessions end would take
// their cards for not given.
func TestStopWaitsForTheLook(t *testing.T) {
	d := newDesk(t)
	d.ready("harbor", "one")
	inside, leave := make(chan struct{}), make(chan struct{})
	d.g.src.Open = func(ctx context.Context, _ string) (session.Info, error) {
		close(inside)
		<-ctx.Done()
		<-leave
		return session.Info{}, ctx.Err()
	}
	d.g.Start()
	<-inside
	stopped := make(chan struct{})
	go func() { d.g.Stop(); close(stopped) }()
	select {
	case <-stopped:
		t.Fatal("Stop returned while a look ran")
	case <-time.After(50 * time.Millisecond):
	}
	close(leave)
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("Stop did not return")
	}
	if troubles, _ := d.book.read(); len(troubles) != 0 {
		t.Errorf("a stop counts as a failure: %+v", troubles)
	}
}

// on writes the machine that starts a card of Ready into its file, as a sync from
// that machine does, and has the store read it.
func (d *desk) on(id, machine string) {
	d.t.Helper()
	path := filepath.Join(d.dir, "cards", id+".json")
	var doc map[string]any
	if _, err := jsonfile.Read(path, &doc); err != nil {
		d.t.Fatal(err)
	}
	doc["readyOn"] = machine
	if err := jsonfile.Write(path, doc); err != nil {
		d.t.Fatal(err)
	}
	if _, err := d.AddTopic(cards.Operator, "", machine, ""); err != nil { // any change reads the files first
		d.t.Fatal(err)
	}
}

// TestACardOfAnotherMachine is not given here, until the Operator says so by hand.
func TestACardOfAnotherMachine(t *testing.T) {
	d := newDesk(t)
	d.start("m1", "harbor")
	id := d.ready("harbor", "open the gate")
	d.on(id, "far")
	d.look()
	d.waiting("a card of another machine", "m1", 0)
	if c := d.get(id); c.Start == nil || c.Start.State != StartElsewhere || c.Start.Machine != "far" || c.Start.Text() != "starts on the machine far" {
		t.Fatalf("it says %+v", c.Start)
	}
	if _, err := d.GiveAgain(id); err != nil {
		t.Fatal(err)
	}
	d.look()
	d.waiting("given by hand", "m1", 1)

	// That machine takes it back while it waits here, and then while the agent has
	// it.
	d.on(id, "far again")
	d.look()
	d.waiting("taken by the other machine", "m1", 0)
	if _, err := d.GiveAgain(id); err != nil {
		t.Fatal(err)
	}
	d.look()
	d.take("m1", true)
	d.look()
	d.on(id, "far once more")
	d.look()
	if text := d.take("m1", true); !strings.Contains(text, "has the machine far once more start it") {
		t.Errorf("the agent that has it gets %q", text)
	}
	// Its Task is in a repository over there.
	d.link(id, "feat-far")
	d.reread()
	if c := d.get(id); c.Column != InWork || c.Work == nil || !strings.Contains(c.Work.Problem, "far once more") {
		t.Errorf("with a Task over there: %+v, %+v", c.Column, c.Work)
	}
}

// TestACardThatCannotBeReadNow is not taken back from the session that has it: it
// is there again with its file.
func TestACardThatCannotBeReadNow(t *testing.T) {
	d := newDesk(t)
	d.start("m1", "harbor")
	first, second := d.ready("harbor", "open the gate"), d.ready("harbor", "paint the pier")
	if _, err := d.Wait(second, first, "the paint needs it open"); err != nil {
		t.Fatal(err)
	}
	d.look()
	d.take("m1", true)
	d.look()
	path := filepath.Join(d.dir, "cards", first+".json")
	good, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	write := func(b []byte) {
		if err := os.WriteFile(path, b, 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := d.AddTopic(cards.Operator, "", fmt.Sprint("a topic of ", len(b)), ""); err != nil {
			t.Fatal(err)
		}
	}
	write([]byte("<<<<<<< a sync that did not end"))
	if _, err := d.Get(first); !errors.Is(err, cards.ErrNotFound) {
		t.Fatalf("the card is read: %v", err)
	}
	d.look()
	d.waiting("no word of it", "m1", 0)
	d.says("the other one still waits", second, "waits for "+first+": the paint needs it open")
	write(good)
	d.look()
	d.says("the card that is back", first, "given to session m1")
	d.waiting("nothing new", "m1", 0)
}

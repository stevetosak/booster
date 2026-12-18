package cardwork

import (
	"context"
	"errors"
	"fmt"
	"log"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/session"
)

// GiverSources are what the Giver reads, and how a session gets a card.
type GiverSources struct {
	// Owner is the Agent that owns a Project; it may run kalfa. KnownOwner is the
	// one by what was read last, and runs nothing.
	Owner      func(ctx context.Context, project string) (string, error)
	KnownOwner func(project string) (string, bool)
	// Open gives the main session of an Agent, which starts when none lives.
	Open func(ctx context.Context, agent string) (session.Info, error)
	// Sessions are the live ones, with the keys of the prompts that wait.
	Sessions func() []session.Info
	Prompt   func(id string, p session.Prompt) (session.Delivery, error)
	Withdraw func(id, key string) (bool, error)
	// OnChange, when set, runs after what a card of Ready shows may have changed
	// with no change of the store.
	OnChange func()
}

// Giver gives each card that the Operator moved to Ready to the main session of
// the Agent that owns its Project, as a prompt of its own.
//
// A session has one card in its line at a time; the next one follows when the
// agent took that. So the cards come in the order of Ready as it is then, what
// else a session gets, as the result of a worker, stands between them and not
// behind all of them, and no number of cards fills the line.
//
// It looks when something changed (Wake) and at no other time. What could not be
// given waits for a sign that it can be: an Agent in the registry, a main session
// that lives, room in its line.
type Giver struct {
	deck *Deck
	src  GiverSources
	wake chan struct{}
	gap  time.Duration // the least time between two looks

	mu    sync.Mutex
	typed map[string]bool // the keys of prompts that a session got since the last look

	stop    context.CancelFunc
	ctx     context.Context
	running sync.WaitGroup
}

func NewGiver(deck *Deck, src GiverSources) *Giver {
	g := &Giver{deck: deck, src: src, wake: make(chan struct{}, 1), gap: 100 * time.Millisecond, typed: map[string]bool{}}
	g.ctx, g.stop = context.WithCancel(context.Background())
	deck.wake = g.Wake
	return g
}

// Start begins to look, first at what the last core left.
func (g *Giver) Start() {
	g.running.Go(func() {
		for {
			g.look(g.ctx)
			select {
			case <-g.ctx.Done():
				return
			case <-time.After(g.gap):
			}
			select {
			case <-g.ctx.Done():
				return
			case <-g.wake:
			}
		}
	})
}

// Stop ends the looks, and returns once none runs. It comes before the sessions
// end, whose end the Giver would take for one of their own.
func (g *Giver) Stop() {
	g.stop()
	g.running.Wait()
}

// Wake says that something changed. It does not block.
func (g *Giver) Wake() {
	select {
	case g.wake <- struct{}{}:
	default: // a look is due already
	}
}

// Typed says that a session got the prompt with that key (see
// ptyhost.Options.OnTyped). It does not block.
func (g *Giver) Typed(_, key string) {
	g.mu.Lock()
	g.typed[key] = true
	g.mu.Unlock()
	g.Wake()
}

func (g *Giver) takeTyped() map[string]bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	out := g.typed
	g.typed = map[string]bool{}
	return out
}

// keyStart begins the key of a card's prompt.
const keyStart = "card:"

func keyOf(id string, g cards.Given) string {
	return fmt.Sprintf("%s%s:%d", keyStart, id, g.At.UnixNano())
}

// look does what is to do now, in the order in which it makes sense: what became
// of the prompts, the ones whose yes is gone, the waits that are over, and then
// the cards that no session has.
func (g *Giver) look(ctx context.Context) {
	if ctx.Err() != nil {
		return
	}
	typed := g.takeTyped()
	g.withdrawStrays()
	list, starts := g.deck.Store.Board()
	for _, id := range slices.Sorted(maps.Keys(starts.Given)) {
		given, ok := g.settle(id, starts.Given[id], typed)
		if !ok {
			continue
		}
		i := slices.IndexFunc(list, func(c cards.Card) bool { return c.ID == id })
		switch {
		case i < 0 && starts.Unsure && !g.knows(id): // its file cannot be read now
		case i < 0, !given.For(list[i]), !starts.Here(list[i]):
			g.revoke(id, given, g.whyGone(id, given, i, list))
		}
	}
	g.release()
	g.give(ctx)
}

// knows says that a card is there, on the Board, in the archive or in another one.
func (g *Giver) knows(id string) bool {
	_, err := g.deck.Get(id)
	return !errors.Is(err, cards.ErrNotFound)
}

// logged writes a fault of the store to the log; it has no word of a card.
func logged(id string, err error) {
	if err != nil {
		log.Printf("cards: what became of the card %s in Ready is not kept: %v", id, err)
	}
}

// session gives a live session, and whether the prompt with that key waits in
// it.
func (g *Giver) session(id, key string) (lives, waits bool) {
	for _, s := range g.src.Sessions() {
		if s.ID == id {
			return true, s.Waiting != nil && slices.Contains(s.Waiting.Keys, key)
		}
	}
	return false, false
}

// settle finds out how far the prompt of a card came; ok is false when no
// session has it or will have it.
func (g *Giver) settle(id string, given cards.Given, typed map[string]bool) (_ cards.Given, ok bool) {
	if given.State == cards.Taken {
		return given, true
	}
	key := keyOf(id, given)
	lives, waits := g.session(given.Session.ID, key)
	far := given.State
	switch {
	case typed[key], far == cards.Queued && lives && !waits: // it leaves the line only to the agent
		far = cards.Taken
	case waits:
		far = cards.Queued
	default:
		// The core stopped before the session got it, or the session ended first.
		if far == cards.Queued {
			g.deck.book.fail(id, trouble{yes: given.Yes, project: given.Project, agent: g.agentOf(given.Project), session: given.Session.ID, reason: "its session ended before it took the card"})
		}
		logged(id, g.deck.Store.Ungive(id, given))
		return given, false
	}
	if far != given.State {
		logged(id, g.deck.Store.Came(id, given, far))
		given.State = far
	}
	return given, true
}

func (g *Giver) agentOf(project string) string {
	agent, _ := g.src.KnownOwner(project)
	return agent
}

// revoke takes a card's prompt back: out of the line, or where the agent has it
// by telling it why the yes is gone. Where the work has begun there is nothing
// to take back, and with no why there is nothing to tell.
func (g *Giver) revoke(id string, given cards.Given, why string) {
	if given.Begun {
		logged(id, g.deck.Store.Ungive(id, given))
		return
	}
	if given.State != cards.Taken {
		found, err := g.src.Withdraw(given.Session.ID, keyOf(id, given))
		if found || err != nil { // the only fault is that the session is gone
			log.Printf("cards: the card %s is taken out of the line of session %s", id, given.Session.ID)
			logged(id, g.deck.Store.Ungive(id, given))
			return
		}
	}
	if lives, _ := g.session(given.Session.ID, ""); lives && why != "" {
		_, err := g.src.Prompt(given.Session.ID, session.Prompt{Text: gonePrompt(id, why), Submit: true, WhenIdle: true, KeepOpen: true})
		if err != nil && !errors.Is(err, session.ErrNoSession) {
			log.Printf("cards: session %s is not told yet that the card %s is not to start: %v", given.Session.ID, id, err)
			return // the next look tells it
		}
		log.Printf("cards: session %s is told that the card %s is not to start", given.Session.ID, id)
	}
	logged(id, g.deck.Store.Ungive(id, given))
}

// whyGone says why the prompt of a card is for nothing; at is the card's place
// in list, or below 0. It is "" where the Operator sent the card by hand to the
// session that has it, whose agent goes on with that.
func (g *Giver) whyGone(id string, given cards.Given, at int, list []cards.Card) string {
	if at < 0 {
		if _, holder, ok := g.deck.Store.Part(id); ok {
			return "the Operator made it a part of the card " + holder
		}
		return "it is not on the Board any more"
	}
	switch c := list[at]; {
	case c.Closed != nil && c.Closed.How == cards.Sent && c.Closed.Session != nil:
		if c.Closed.Session.ID == given.Session.ID {
			return ""
		}
		return "the Operator sent it to the session " + c.Closed.Session.ID + " by hand"
	case c.Closed != nil:
		return "the Operator closed it"
	case c.Column != cards.Ready:
		return "the Operator moved it back to Inbox"
	case given.For(c):
		return "the Operator has the machine " + c.ReadyOn + " start it"
	}
	return "the Operator changed what they said yes to, and it is given anew"
}

// withdrawStrays takes the prompts out of the lines that no card has: their
// record was lost, and the card is given with another one.
func (g *Giver) withdrawStrays() {
	_, starts := g.deck.Store.Board()
	has := map[string]bool{}
	for id, given := range starts.Given {
		has[keyOf(id, given)] = true
	}
	for _, s := range g.src.Sessions() {
		if s.Waiting == nil {
			continue
		}
		for _, key := range s.Waiting.Keys {
			if strings.HasPrefix(key, keyStart) && !has[key] {
				if _, err := g.src.Withdraw(s.ID, key); err == nil {
					log.Printf("cards: a prompt of an earlier yes is taken out of the line of session %s", s.ID)
				}
			}
		}
	}
}

// release ends the waits whose other card has its result or is closed.
func (g *Giver) release() {
	_, starts := g.deck.Store.Board()
	var n now
	for _, id := range slices.Sorted(maps.Keys(starts.Waits)) {
		w, waits := starts.WaitsOn(id)
		if !waits || starts.Unsure && !g.knows(w.For) {
			continue
		}
		if n.stored == nil { // the first that waits
			var err error
			if n, err = g.deck.now(); err != nil {
				return
			}
		}
		if n.isThere(w.For) {
			log.Printf("cards: what the card %s waited for is there", id)
			logged(id, g.deck.Store.WaitIsOver(id, w))
		}
	}
}

// give gives each Agent its next card, and says of the others how many stand
// before them.
func (g *Giver) give(ctx context.Context) {
	list, starts := g.deck.Store.Board()
	troubles, asked := g.deck.book.toTry()
	line, left := map[string]int{}, map[string]trouble{}
	before := map[string]int{}     // the cards of each Agent so far
	broken := map[string]trouble{} // by the Agent, so that each is tried once in a look
	sessions := g.src.Sessions()
	for _, c := range list {
		if c.Column != cards.Ready || c.Closed != nil || c.Task != nil || c.Approved == nil || !starts.Here(c) || starts.Waiting[c.ID] {
			continue
		}
		if _, waits := starts.WaitsOn(c.ID); waits {
			continue
		}
		agent, known := g.src.KnownOwner(c.Project)
		if given, ok := starts.Given[c.ID]; ok {
			if given.State != cards.Taken {
				before[agent]++
			}
			continue
		}
		if t, ok := troubles[c.ID]; ok && !asked[c.ID] && t.of(c) && !g.mayGoOn(t, sessions) {
			left[c.ID] = t
			continue
		}
		if c.Project == "" { // choosing one makes it another card to try
			left[c.ID] = trouble{yes: *c.Approved, reason: "it has no Project: choose one on the card"}
			g.deck.book.tried(c.ID)
			continue
		}
		if !known {
			var err error
			if agent, err = g.src.Owner(ctx, c.Project); ctx.Err() != nil {
				return
			} else if err != nil {
				left[c.ID] = trouble{yes: *c.Approved, project: c.Project, reason: err.Error()}
				g.deck.book.tried(c.ID)
				continue
			}
		}
		if t, ok := broken[agent]; ok {
			t.yes, t.project = *c.Approved, c.Project
			left[c.ID] = t
			g.deck.book.tried(c.ID)
			continue
		}
		if before[agent] == 0 {
			t, err := g.giveTo(ctx, agent, c)
			g.deck.book.tried(c.ID)
			switch {
			case ctx.Err() != nil:
				return
			case errors.Is(err, errMoved):
				continue
			case err != nil:
				broken[agent], left[c.ID] = t, t
				continue
			}
		} else {
			line[c.ID] = before[agent]
		}
		before[agent]++
	}
	if g.deck.book.set(left, line) && g.src.OnChange != nil {
		g.src.OnChange()
	}
}

// mayGoOn says that what kept a card from a session is gone.
func (g *Giver) mayGoOn(t trouble, sessions []session.Info) bool {
	if t.agent == "" {
		_, known := g.src.KnownOwner(t.project)
		return known
	}
	main, lives := mainOf(t.agent, sessions)
	return lives && (main.ID != t.session || t.full > 0 && waitingIn(main) < t.full)
}

func waitingIn(s session.Info) int {
	if s.Waiting == nil {
		return 0
	}
	return s.Waiting.Count
}

// errMoved says that the card changed while it was given, so that the next look
// begins anew with it.
var errMoved = errors.New("the card moved")

// giveTo puts a card in the line of an Agent's main session. What is to be given
// is written down first, so that the next core finds out what became of it.
func (g *Giver) giveTo(ctx context.Context, agent string, c cards.Card) (trouble, error) {
	t := trouble{yes: *c.Approved, project: c.Project, agent: agent}
	fail := func(err error) (trouble, error) {
		t.reason = err.Error()
		if ctx.Err() == nil {
			log.Printf("cards: the card %s is not given: %v", c.ID, err)
		}
		return t, err
	}
	info, err := g.src.Open(ctx, agent)
	if err != nil {
		return fail(err)
	}
	t.session = info.ID
	given, err := g.deck.Store.Give(c.ID, *c.Approved, cards.Session{ID: info.ID, Title: info.Label()})
	switch {
	case errors.Is(err, cards.ErrNotReady), errors.Is(err, cards.ErrOnItsWay), errors.Is(err, cards.ErrClosed), errors.Is(err, cards.ErrNotFound):
		return t, errMoved
	case err != nil:
		return fail(err)
	}
	text := g.deck.startPrompt(c)
	if _, err = g.src.Prompt(info.ID, session.Prompt{Text: text, Submit: true, KeepOpen: true, Key: keyOf(c.ID, given)}); err != nil {
		logged(c.ID, g.deck.Store.Ungive(c.ID, given))
		if errors.Is(err, session.ErrQueueFull) {
			t.full = waitingIn(g.infoOf(info.ID))
			err = fmt.Errorf("the line of session %s is full, with %d prompts", info.ID, t.full)
		}
		return fail(err)
	}
	log.Printf("cards: the card %s goes to session %s of %s", c.ID, info.ID, agent)
	logged(c.ID, g.deck.Store.Came(c.ID, given, cards.Queued))
	return t, nil
}

func (g *Giver) infoOf(id string) session.Info {
	for _, s := range g.src.Sessions() {
		if s.ID == id {
			return s
		}
	}
	return session.Info{}
}

// fail keeps why a card reached no session.
func (b *book) fail(id string, t trouble) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.troubles = with(b.troubles, id, t)
}

// toTry are the cards that no session could get, and those that the Operator has
// given again, which are tried whatever kept them before.
func (b *book) toTry() (troubles map[string]trouble, asked map[string]bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	asked = map[string]bool{}
	for id := range b.asked {
		asked[id] = true
	}
	return b.troubles, asked
}

// tried forgets that the Operator asked for a card again: it was tried.
func (b *book) tried(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.asked = without(b.asked, id)
}

// set replaces what is known of all cards, and says whether that is another
// thing than before.
func (b *book) set(troubles map[string]trouble, line map[string]int) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	same := maps.Equal(b.troubles, troubles) && maps.Equal(b.line, line)
	b.troubles, b.line = troubles, line
	return !same
}

func with[V any](m map[string]V, id string, v V) map[string]V {
	out := maps.Clone(m)
	if out == nil {
		out = map[string]V{}
	}
	out[id] = v
	return out
}

func without[V any](m map[string]V, id string) map[string]V {
	out := maps.Clone(m)
	delete(out, id)
	return out
}

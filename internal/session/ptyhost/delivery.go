package ptyhost

import (
	"fmt"
	"log"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// A prompt typed while the agent works lands inside its turn, one typed while
// it asks the Operator can answer the question, and one typed while the
// Operator writes joins their text and sends it. So a prompt sent as the
// agent's next turn waits in its session until the agent is idle and quiet and
// its input is empty (see input.go), and each one typed must be taken (a turn
// or a conversation begun, or the agent busy again) before the next one
// follows. A close may wait in the same line: the program ends once its
// agent's turn has ended and no background task runs, so a session can be
// closed from inside its own turn.

// deliveryTiming is how a session paces the prompts that wait in it.
type deliveryTiming struct {
	// poll is how often a session with waiting prompts looks at its agent.
	poll time.Duration
	// quiet is how long an idle agent must do nothing before a waiting prompt
	// is typed: Claude Code shows idle up to 0.1 s before its hook says that
	// it asks, and a new one reads its input only after its start.
	quiet time.Duration
	// grace is how long a typed prompt may go untaken before the next one
	// follows anyway, so an agent that reports no turn holds no prompt for
	// ever.
	grace time.Duration
	// mainBack is how long a main session must have run to come back by itself
	// when its program ends; one that ends sooner waits for the Operator.
	mainBack time.Duration
}

var defaultTiming = deliveryTiming{poll: 200 * time.Millisecond, quiet: time.Second, grace: 15 * time.Second, mainBack: time.Minute}

// maxWaiting is how many prompts may wait in one session.
const maxWaiting = 32

// delivery is a session's queue of prompts for its agent's next turns.
type delivery struct {
	timing deliveryTiming
	// changed, when set, runs after the queue or the reason it waits changed,
	// with whether the queue did; no lock of the session is held.
	changed func(queue bool)
	// told, when set, runs after a waiting prompt with a key was typed.
	told func(key string)

	// typing is held while something is written into the program, so that a
	// key of the Operator's comes before a prompt is looked at or after its
	// Enter. It is taken before mu, which is never held during a write.
	typing sync.Mutex
	// halted says that nothing is typed and nothing joins the line any more,
	// since the next core has the line as it is now. It is guarded by typing.
	halted bool
	// moved says that another program took the place of this one, with the line.
	// It is set while typing is held.
	moved atomic.Bool

	mu      sync.Mutex
	waiting []waitingPrompt
	reason  session.WaitReason // why the first one waited at the last look
	typed   *typedPrompt       // the last prompt typed, until the agent takes it
	polling bool               // deliverWaiting runs
	failing bool               // the first one could not be typed, and the log has it
}

type waitingPrompt struct {
	text   string
	submit bool
	key    string // see session.Prompt.Key
	// close ends the program in place of typing a prompt; finished is the work
	// that is done then, nil for a close that says nothing of it.
	close    bool
	finished *session.Finish
}

type typedPrompt struct {
	at    time.Time
	begun uint64 // the agent's Begun before it was typed
}

// taken reports whether the agent took the prompt, or had the time to.
func (p typedPrompt) taken(a agentstate.Activity, now time.Time, grace time.Duration) bool {
	return a.Begun != p.begun || a.Status.State != agentstate.Idle || now.Sub(p.at) >= grace
}

// deliver types p at once. When p asks to be the agent's next turn and the
// agent is not ready or other prompts wait before it, p is kept for that turn,
// or dropped when it is IfReady.
func (s *ptySession) deliver(p session.Prompt) (session.Delivery, error) {
	d := &s.delivery
	d.typing.Lock()
	defer d.typing.Unlock()
	switch {
	case d.moved.Load():
		return session.Delivery{}, errMoved
	case d.halted:
		return session.Delivery{}, session.ErrStopping
	}
	if s.agent == nil {
		if p.Key != "" {
			return session.Delivery{}, fmt.Errorf("%w: session %s runs no agent", session.ErrNoPrompt, s.info.ID)
		}
		paste, err := s.pasteOf(p.Text)
		if err != nil {
			return session.Delivery{}, err
		}
		return session.Delivery{}, s.typePaste(paste, p.Submit)
	}
	if p.KeepOpen {
		d.dropCloses()
	}
	if p.Key != "" {
		return s.wait(waitingPrompt{text: p.Text, submit: p.Submit, key: p.Key})
	}
	if !p.WhenIdle && !p.IfReady {
		return session.Delivery{}, s.typeNow(p.Text, p.Submit)
	}
	switch reason := s.notReady(time.Now()); {
	case reason == "":
		return session.Delivery{}, s.typePrompt(p.Text, p.Submit)
	case p.IfReady:
		return session.Delivery{NotReady: reason}, nil
	}
	return s.wait(waitingPrompt{text: p.Text, submit: p.Submit})
}

// notReady says why a new prompt may not be typed as the agent's next turn
// now; "" when it may.
func (s *ptySession) notReady(now time.Time) session.WaitReason {
	if s.queued() > 0 {
		return session.WaitQueue
	}
	return s.blocked(now)
}

// closeWhenIdle ends the program once its agent is ready for a prompt with no
// background task, after the prompts that wait before it; a program that is
// no agent, or an agent ready now, ends at once. finished is the agent's work
// when it is done, else nil.
func (s *ptySession) closeWhenIdle(finished *session.Finish) (session.Delivery, error) {
	if s.agent == nil && finished != nil {
		return session.Delivery{}, fmt.Errorf("%w: session %s is no agent", session.ErrBadFinish, s.info.ID)
	}
	s.delivery.typing.Lock()
	defer s.delivery.typing.Unlock()
	if s.delivery.moved.Load() {
		return session.Delivery{}, errMoved
	}
	if s.agent == nil || s.queued() == 0 && s.closable(time.Now()) {
		return session.Delivery{}, s.closeFinished(finished)
	}
	return s.wait(waitingPrompt{close: true, finished: finished})
}

// wait puts p at the end of the line.
func (s *ptySession) wait(p waitingPrompt) (session.Delivery, error) {
	d := &s.delivery
	d.mu.Lock()
	if len(d.waiting) >= maxWaiting {
		d.mu.Unlock()
		return session.Delivery{}, session.ErrQueueFull
	}
	d.waiting = append(d.waiting, p)
	d.mu.Unlock()
	s.look(time.Now())
	d.tell(true)
	s.startDelivering()
	return session.Delivery{Queued: true}, nil
}

func (s *ptySession) startDelivering() {
	d := &s.delivery
	d.mu.Lock()
	defer d.mu.Unlock()
	if len(d.waiting) > 0 && !d.polling {
		d.polling = true
		go s.deliverWaiting()
	}
}

func (s *ptySession) queued() int {
	s.delivery.mu.Lock()
	defer s.delivery.mu.Unlock()
	return len(s.delivery.waiting)
}

func (d *delivery) tell(queue bool) {
	if d.changed != nil {
		d.changed(queue)
	}
}

// closable reports whether a waiting close may end the program now: a prompt
// could be typed, so no unsent text would end with it, none is set aside, and
// no background task runs.
func (s *ptySession) closable(now time.Time) bool {
	a := s.agent.Activity()
	return s.blocked(now) == "" && !s.input.holdsAside(a.Begun) && a.Status.Background == 0
}

// blocked says why no waiting prompt may be typed now; "" when one may.
func (s *ptySession) blocked(now time.Time) session.WaitReason {
	a, d := s.agent.Activity(), &s.delivery
	d.mu.Lock()
	if d.typed != nil && d.typed.taken(a, now, d.timing.grace) {
		d.typed = nil
	}
	untaken := d.typed != nil
	d.mu.Unlock()
	switch {
	case a.Status.State == agentstate.Waiting:
		return session.WaitQuestion
	case a.Status.State != agentstate.Idle || untaken:
		return session.WaitTurn
	}
	stands, still := s.standing(now)
	switch {
	case stands == standsDraft || stands == standsMaybe:
		return session.WaitDraft
	case stands == standsElse:
		return session.WaitPanel
	case !still || now.Sub(a.Last) < d.timing.quiet:
		return session.WaitQuiet
	}
	return ""
}

// standing is what stands in the agent's input, and whether the screen was
// still enough to tell.
func (s *ptySession) standing(now time.Time) (stands standing, still bool) {
	begun := s.agent.Activity().Begun
	s.mu.Lock()
	screen, drawnAt := inputUnknown, s.drawnAt
	still = now.Sub(drawnAt) >= drawn && !s.scr.drawing()
	if s.input.source == InputClaude {
		screen = claudeInput(s.scr)
	}
	s.mu.Unlock()
	return s.input.stands(screen, drawnAt, begun), still
}

// typeNow types a prompt whatever the agent does. One that submits leaves the
// Operator's unsent text out: the agent sets it aside and puts it back after
// the Enter. The caller holds d.typing.
func (s *ptySession) typeNow(text string, submit bool) error {
	if s.down.Load() {
		return session.ErrNoInput
	}
	if !submit {
		return s.typePrompt(text, submit)
	}
	switch stands, _ := s.settled(func(now standing) bool { return now != standsMaybe }); stands {
	case standsMaybe:
		return session.ErrDraft
	case standsDraft:
		if err := s.setAside(); err != nil {
			return err
		}
	default:
		return s.typePrompt(text, submit)
	}
	if err := s.typePrompt(text, submit); err != nil {
		return err
	}
	if _, back := s.settled(func(now standing) bool { return now == standsDraft }); back {
		s.input.gaveBack()
	}
	return nil
}

// setAside makes the agent set the unsent text aside, and fails while it
// cannot be seen that the input is empty then.
func (s *ptySession) setAside() error {
	a := s.agent.Activity()
	if s.aside == "" || s.input.holdsAside(a.Begun) {
		return session.ErrDraft
	}
	s.input.typed([]byte(s.aside), a, time.Now())
	if err := s.write([]byte(s.aside)); err != nil {
		return err
	}
	if _, empty := s.settled(func(now standing) bool { return now == standsNothing }); !empty {
		return session.ErrDraft
	}
	return nil
}

// settleWithin is how long a program may take to show what it was told; its
// spinner can keep the screen from being still for a while.
const settleWithin = time.Second

// settled looks at the input until the screen is still and ok holds, and says
// whether that came in time.
func (s *ptySession) settled(ok func(standing) bool) (standing, bool) {
	for until := time.Now().Add(settleWithin); ; time.Sleep(drawn / 2) {
		now := time.Now()
		stands, still := s.standing(now)
		if still && ok(stands) {
			return stands, true
		}
		if now.After(until) {
			return stands, false
		}
	}
}

// typePrompt types a prompt; one that submits starts a turn, which the agent
// must take before a waiting prompt follows, and one that does not is unsent
// text. The caller holds d.typing.
func (s *ptySession) typePrompt(text string, submit bool) error {
	before := s.agent.Activity()
	paste, err := s.pasteOf(text)
	if err != nil {
		return err
	}
	if !submit {
		s.input.typed(paste, before, time.Now())
	}
	if submit {
		s.agent.Typed()
	}
	if err := s.typePaste(paste, submit); err != nil {
		return err
	}
	if submit {
		s.delivery.mu.Lock()
		s.delivery.typed = &typedPrompt{at: time.Now(), begun: before.Begun}
		s.delivery.mu.Unlock()
	}
	return nil
}

// deliverNow types the first waiting prompt, unless it would answer a
// question or a menu.
func (s *ptySession) deliverNow() error {
	if s.agent == nil {
		return session.ErrNoneWaits
	}
	d := &s.delivery
	d.typing.Lock()
	defer d.typing.Unlock()
	next, ok := d.first()
	switch {
	case d.moved.Load():
		return errMoved
	case d.halted:
		return session.ErrStopping
	case !ok || next.close:
		return session.ErrNoneWaits
	}
	if s.agent.Activity().Status.State == agentstate.Waiting {
		return session.ErrNoInput
	}
	if stands, _ := s.settled(func(now standing) bool { return now != standsElse }); stands == standsElse {
		return session.ErrNoInput
	}
	if err := s.typeNow(next.text, next.submit); err != nil {
		return err
	}
	d.drop()
	s.look(time.Now())
	d.tell(true)
	d.tellTyped(next)
	return nil
}

// withdraw takes the prompt with that key off the line, and reports whether it
// was still there.
func (s *ptySession) withdraw(key string) (bool, error) {
	d := &s.delivery
	d.typing.Lock() // a prompt that is being typed is the agent's
	defer d.typing.Unlock()
	if d.moved.Load() {
		return false, errMoved
	}
	d.mu.Lock()
	before := len(d.waiting)
	d.waiting = slices.DeleteFunc(d.waiting, func(p waitingPrompt) bool { return key != "" && p.key == key })
	found := len(d.waiting) < before
	if found {
		d.failing = false
	}
	d.mu.Unlock()
	if found {
		s.look(time.Now())
		d.tell(true)
	}
	return found, nil
}

// halt stops the line, so that what the host saves next stays true.
func (d *delivery) halt() {
	d.typing.Lock()
	defer d.typing.Unlock()
	d.halted = true
}

func (d *delivery) tellTyped(p waitingPrompt) {
	if p.key != "" && d.told != nil {
		d.told(p.key)
	}
}

// first is the prompt that waits the longest.
func (d *delivery) first() (waitingPrompt, bool) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if len(d.waiting) == 0 {
		return waitingPrompt{}, false
	}
	return d.waiting[0], true
}

// drop takes the first one, which was typed, off the line.
func (d *delivery) drop() {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.waiting, d.failing = d.waiting[1:], false
}

// closes reports whether a close waits in the line, so the session ends by
// itself.
func (d *delivery) closes() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return slices.ContainsFunc(d.waiting, func(p waitingPrompt) bool { return p.close })
}

// dropCloses takes the closes off the line; the prompts in it stay.
func (d *delivery) dropCloses() {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.waiting = slices.DeleteFunc(d.waiting, func(p waitingPrompt) bool { return p.close })
}

// deliverWaiting types the waiting prompts one by one as the agent gets
// ready, until none waits or the program ends. What still waits then stays in
// the line, for the session that is started in its place or for the one who
// is told that it was lost (see Host.ended).
func (s *ptySession) deliverWaiting() {
	tick := time.NewTicker(s.delivery.timing.poll)
	defer tick.Stop()
	for {
		select {
		case <-s.done:
			return
		case now := <-tick.C:
			if !s.deliverNext(now) {
				return
			}
		}
	}
}

// deliverNext types the first waiting prompt when the agent is ready, or
// ends the program when a close is first and the agent may be closed, and
// reports whether prompts still wait.
func (s *ptySession) deliverNext(now time.Time) bool {
	d := &s.delivery
	d.typing.Lock()
	defer d.typing.Unlock()
	if s.hasEnded() || d.halted || d.moved.Load() {
		return false // what waits stays for Host.ended, or for the next core
	}
	next, ok := d.first()
	switch {
	case !ok:
	case next.close:
		if !s.closable(now) {
			break
		}
		d.drop()
		err := s.closeFinished(next.finished)
		if err == nil {
			return false
		}
		log.Printf("session %s: the close when idle failed: %v", s.info.ID, err)
	case s.blocked(now) == "":
		if err := s.typePrompt(next.text, next.submit); err != nil {
			// It waits on: an editor that the agent opened takes no paste.
			d.fails(s.info.ID, err)
			break
		}
		d.drop()
		defer d.tellTyped(next)
		defer d.tell(true)
	}
	if s.look(now) {
		defer d.tell(false)
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	d.polling = len(d.waiting) > 0
	return d.polling
}

// fails logs once that the first prompt could not be typed.
func (d *delivery) fails(id string, err error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if !d.failing {
		log.Printf("session %s: a waiting prompt cannot be typed yet: %v", id, err)
	}
	d.failing = true
}

// look keeps why the first prompt waits, and reports whether that changed.
func (s *ptySession) look(now time.Time) bool {
	d := &s.delivery
	reason := s.blocked(now)
	d.mu.Lock()
	defer d.mu.Unlock()
	if reason == "" {
		reason = session.WaitQuiet
		if d.failing {
			reason = session.WaitPanel
		}
	}
	changed := len(d.waiting) > 0 && d.reason != reason
	d.reason = reason
	return changed
}

// restore puts back the prompts that waited when the last core stopped.
func (d *delivery) restore(prompts []savedPrompt) {
	for _, p := range prompts {
		d.waiting = append(d.waiting, waitingPrompt{text: p.Text, submit: p.Submit, key: p.Key})
	}
	d.reason = session.WaitTurn
}

// line is all that waits, for the program that takes the place of this one.
func (d *delivery) line() []waitingPrompt {
	d.mu.Lock()
	defer d.mu.Unlock()
	return slices.Clone(d.waiting)
}

// prompts are the ones that wait, without the closes: the next core resumes
// an agent whose turn was cut off, and its session must stay for what it has
// left to do.
func (d *delivery) prompts() []savedPrompt {
	d.mu.Lock()
	defer d.mu.Unlock()
	var out []savedPrompt
	for _, p := range d.waiting {
		if !p.close {
			out = append(out, savedPrompt{Text: p.text, Submit: p.submit, Key: p.key})
		}
	}
	return out
}

// info says what waits; nil when no prompt does.
func (d *delivery) info() *session.Waiting {
	prompts := d.prompts()
	if len(prompts) == 0 {
		return nil
	}
	out := &session.Waiting{Count: len(prompts), First: firstWords(prompts[0].Text)}
	for _, p := range prompts {
		if p.Key != "" {
			out.Keys = append(out.Keys, p.Key)
		}
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	out.Reason = d.reason
	return out
}

// maxFirst is how many characters of a waiting prompt the windows show.
const maxFirst = 120

// firstWords is the start of text on one line.
func firstWords(text string) string {
	line := []rune(strings.Join(strings.Fields(text), " "))
	if len(line) > maxFirst {
		return fmt.Sprintf("%s…", strings.TrimSpace(string(line[:maxFirst])))
	}
	return string(line)
}

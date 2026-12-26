// Package memsync starts the memory sync of the Operator's machines by itself, so that
// they never have to think of it. kalfa does the sync; this package only says when, and
// keeps what kalfa answered last.
//
// An event asks for a run: the core's start, a wake from sleep, a window that gets the
// focus, the network that came back, or a card that booster itself wrote. Beside them a
// run comes every two minutes while a window is open, and one before the machine sleeps.
// Events that come together share one run, and there is one run at a time. Each run takes
// unfinished code too, which the Operator may have edited with no agent.
package memsync

import (
	"cmp"
	"context"
	"errors"
	"log"
	"reflect"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
)

// Event is a reason for a run.
type Event string

const (
	Start   Event = "the core's start"
	Wake    Event = "a wake from sleep"
	Network Event = "the network"
	Focus   Event = "the focus"
	Card    Event = "a card"
	Update  Event = "an update of kalfa"
)

const (
	// gather is how long an event waits for others that share its run.
	gather = time.Second
	// every is how often a run comes with no event while a window is open.
	every = 2 * time.Minute
	// fresh is how long after a good run the focus asks for no other one: the Operator
	// can go to another window and back many times in a minute.
	fresh = 20 * time.Second
	// again is how long after a failed run the next one comes, twice as long after each
	// more, up to againAtMost.
	again       = 5 * time.Second
	againAtMost = 5 * time.Minute
	// limit is how long a run may take. After a wake one from before the sleep may have
	// to end first, and the reason of a block is to be here in less than a minute.
	limit = 20 * time.Second
	// offFor is the least time between two questions whether this machine syncs now, when
	// it did not.
	offFor = time.Minute
)

// Kalfa does the syncs; *kalfa.Client is the one that runs kalfa.
type Kalfa interface {
	RunSync(ctx context.Context, ask kalfa.SyncAsk) (kalfa.SyncAnswer, error)
	SyncState(ctx context.Context) (kalfa.SyncAnswer, error)
	OtherMachines(ctx context.Context) ([]string, error)
}

// Options is what a Runner needs.
type Options struct {
	// Kalfa is nil for a core that starts no sync.
	Kalfa Kalfa
	// Window says that a window is open; nil for never.
	Window func() bool
	// Took runs after a sync brought something here, also one of another process. paths
	// are the changed files of the Shared home; none where kalfa did not name them.
	Took func(paths []string)
	// File keeps which block the Operator was told of; none for a core that forgets it.
	File string
}

// Stand says whether there is a sync to tell of.
type Stand string

const (
	Asking  Stand = "asking"  // kalfa did not say yet
	Off     Stand = "off"     // this machine does not sync, or this core starts no sync
	Missing Stand = "missing" // there is no kalfa
	Old     Stand = "old"     // this kalfa has no command for it
	On      Stand = "on"
)

// View is how this machine stands with the Operator's others.
type View struct {
	Stand Stand `json:"stand"`
	// Sync is what kalfa said last; nil unless the stand is On. It is busy also while a
	// run of this core goes on.
	Sync *kalfa.Sync `json:"sync,omitempty"`
	// Block is what a person has to repair; nil for nothing.
	Block *Block `json:"block,omitempty"`
	// Machines are the names of the others.
	Machines []string `json:"machines"`
	// Fault is why the last run gave no answer; Sync is then the one before it.
	Fault string `json:"fault,omitempty"`
}

// Runner starts the syncs. Run must run for the events to start any.
type Runner struct {
	opts  Options
	clock *clock
	wake  chan struct{} // what is due has changed
	one   chan struct{} // held by the one run that goes on

	mu     sync.Mutex
	due    time.Time // when the run comes that events asked for; zero for none
	retry  time.Time // when a failed run comes again; zero for never
	timed  time.Time // when the next run with no event comes
	asked  time.Time // when kalfa answered last
	failed int       // the runs in a row that failed
	others []string  // the names of the other machines; nil until kalfa said them
	told   told      // the block that the Operator was told of last
	view   View
	subs   map[chan View]struct{}
}

func New(opts Options) *Runner {
	r := &Runner{opts: opts, wake: make(chan struct{}, 1), one: make(chan struct{}, 1), told: readTold(opts.File), view: View{Stand: Asking, Machines: []string{}}, subs: map[chan View]struct{}{}}
	r.clock = newClock(r.Say)
	if opts.Kalfa == nil {
		r.view.Stand = Off
	}
	return r
}

// View is what is known now.
func (r *Runner) View() View {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.view
}

// Subscribe gives the View and then each new one; a subscriber that falls behind gets
// only the newest. stop ends it.
func (r *Runner) Subscribe() (views <-chan View, stop func()) {
	c := make(chan View, 1)
	r.mu.Lock()
	defer r.mu.Unlock()
	c <- r.view
	r.subs[c] = struct{}{}
	return c, func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		delete(r.subs, c)
	}
}

// Say tells of an event. It does not block.
func (r *Runner) Say(e Event) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.wants(e) {
		return
	}
	if e != Focus && e != Card { // what made the last runs fail can be over
		r.failed = 0
	}
	if r.due.IsZero() {
		r.due = time.Now().Add(gather)
	}
	r.poke()
}

// wants says that an event is a reason for a run now. The lock is held.
func (r *Runner) wants(e Event) bool {
	since := time.Since(r.asked)
	switch s := r.view.Sync; {
	case r.opts.Kalfa == nil:
		return false
	case r.view.Stand == Asking, e == Update:
		return true
	case s == nil: // only whether it syncs now is a question
		return e != Card && e != Network && since >= offFor
	case e == Focus: // one that goes on is for it too
		return !s.Busy && (s.State != kalfa.SyncInStep || since >= fresh)
	}
	return true
}

func (r *Runner) poke() {
	select {
	case r.wake <- struct{}{}:
	default: // one is waiting already
	}
}

// Run starts the syncs until ctx ends.
func (r *Runner) Run(ctx context.Context) {
	if r.opts.Kalfa == nil {
		return
	}
	r.mu.Lock()
	r.timed = time.Now().Add(every)
	r.mu.Unlock()
	go r.clock.run(ctx)
	r.Say(Start)
	for {
		next := time.NewTimer(time.Until(r.next()))
		select {
		case <-ctx.Done():
			next.Stop()
			return
		case <-r.wake:
			next.Stop()
		case <-next.C:
			r.turn(ctx)
		}
	}
}

// next is when the loop has to look again.
func (r *Runner) next() time.Time {
	r.mu.Lock()
	defer r.mu.Unlock()
	at := r.timed
	for _, t := range []time.Time{r.due, r.retry} {
		if !t.IsZero() && t.Before(at) {
			at = t
		}
	}
	return at
}

// turn does the run that is due now, if there is one.
func (r *Runner) turn(ctx context.Context) {
	r.one <- struct{}{}
	defer func() { <-r.one }()
	if r.isDue(r.opts.Window != nil && r.opts.Window()) {
		r.do(ctx, kalfa.SyncAsk{Code: true, Limit: limit})
	}
}

func (r *Runner) isDue(window bool) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	came := func(t time.Time) bool { return !t.IsZero() && !now.Before(t) }
	if came(r.due) || came(r.retry) {
		return true
	}
	if !came(r.timed) { // another run came before this one
		return false
	}
	r.timed = now.Add(every)
	return window && r.view.Sync != nil
}

// Now does a run and waits for it, with a Limit of 0 as long as for any other one. It
// comes after one that goes on, which may have begun before the last change; that wait
// is in the limit too, and when nothing is left of it there is no run.
func (r *Runner) Now(ctx context.Context, ask kalfa.SyncAsk) View {
	if r.opts.Kalfa == nil {
		return r.View()
	}
	end := time.Now().Add(cmp.Or(ask.Limit, limit))
	waits, cancel := context.WithDeadline(ctx, end)
	defer cancel()
	select {
	case r.one <- struct{}{}:
	case <-waits.Done():
		return r.View()
	}
	defer func() { <-r.one }()
	ask.Limit = time.Until(end).Round(time.Second) // kalfa counts whole ones, and the way here took a moment
	r.do(ctx, ask)
	return r.View()
}

// do has kalfa do one sync. Where it is not known that this machine syncs, that is the
// first question. The one run is held.
//
// A run ends by itself at its limit, so nothing stops it before: a sync that is cut off
// can leave a lock behind.
func (r *Runner) do(ctx context.Context, ask kalfa.SyncAsk) {
	ctx = context.WithoutCancel(ctx)
	defer r.plan()
	r.mu.Lock()
	r.due, r.retry = time.Time{}, time.Time{}
	syncs := r.view.Sync != nil
	r.mu.Unlock()
	if !syncs {
		if on, _ := r.take(r.opts.Kalfa.SyncState(ctx)); !on {
			r.meet(ctx, true) // the machine of an old kalfa may share its memory all the same
			return
		}
	}
	r.busy()
	_, took := r.take(r.opts.Kalfa.RunSync(ctx, ask))
	r.meet(ctx, took) // a machine says its name with the first thing that it sends
}

// meet learns the names of the other machines, where they are not known or new.
func (r *Runner) meet(ctx context.Context, anew bool) {
	v := r.View()
	if v.Stand != On && v.Stand != Old || !anew && r.knows() {
		return
	}
	names, err := r.opts.Kalfa.OtherMachines(ctx)
	if err != nil && !errors.Is(err, kalfa.ErrOld) { // those from before stay
		log.Printf("memory sync: the names of the other machines: %v", err)
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.others = append([]string{}, names...)
	r.publish(r.view)
}

func (r *Runner) knows() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.others != nil
}

// busy shows that a run goes on.
func (r *Runner) busy() {
	r.mu.Lock()
	defer r.mu.Unlock()
	next := *r.view.Sync
	next.Busy = true
	r.publish(View{Stand: On, Sync: &next, Fault: r.view.Fault})
}

// take keeps an answer of kalfa's. It says whether this machine syncs, and whether the
// sync brought something here.
func (r *Runner) take(answer kalfa.SyncAnswer, err error) (syncs, took bool) {
	r.mu.Lock()
	was := r.view.Sync
	next := View{Stand: On, Sync: &answer.Sync}
	switch {
	case errors.Is(err, kalfa.ErrOld):
		next = View{Stand: Old}
	case errors.Is(err, kalfa.ErrNotInstalled):
		next = View{Stand: Missing}
	case err != nil && was == nil && r.view.Stand != Asking: // there was no sync to tell of
		next = r.view
	case err != nil:
		next = View{Stand: r.view.Stand, Fault: err.Error()}
		if was != nil {
			before := *was
			before.Busy = false
			next.Sync = &before
		}
	case !answer.Syncs:
		next = View{Stand: Off}
	}
	r.asked = time.Now()
	r.publish(next)
	r.mu.Unlock()
	took = len(answer.Changed) > 0 || was != nil && next.Sync != nil && !same(was.Taken, next.Sync.Taken)
	if took && r.opts.Took != nil {
		r.opts.Took(answer.Changed)
	}
	return next.Sync != nil, took
}

func same(a, b *time.Time) bool { return a == b || a != nil && b != nil && a.Equal(*b) }

// plan says when the next run comes after one that ended. What blocks a sync is still
// there in a moment, since a person has to take it away: such a run did not fail.
func (r *Runner) plan() {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	r.timed = now.Add(every)
	s := r.view.Sync
	failed := r.view.Fault != "" || s != nil && (s.Busy || s.State == kalfa.SyncWaiting || s.State == kalfa.SyncOffline)
	if !failed {
		r.failed = 0
		return
	}
	r.retry = now.Add(min(again<<min(r.failed, 10), againAtMost))
	r.failed++
	r.poke()
}

// publish completes the View with the other machines and the block, and hands it to the
// subscribers when it differs from the last one. The lock is held.
func (r *Runner) publish(next View) {
	next.Machines = []string{}
	if next.Stand == On || next.Stand == Old {
		next.Machines = append(next.Machines, r.others...)
	}
	next.Block = r.blockIn(next)
	was := r.view
	if reflect.DeepEqual(was, next) {
		return
	}
	if says(was) != says(next) {
		log.Printf("memory sync: %s", says(next))
	}
	r.view = next
	for c := range r.subs {
		select { // only the newest View counts
		case <-c:
		default:
		}
		c <- next
	}
}

// says is a View for the log. The reason of a block can name what the Operator wrote.
func says(v View) string {
	switch s := v.Sync; {
	case v.Fault != "":
		return "no answer: " + v.Fault
	case s == nil:
		return string(v.Stand)
	case v.Block != nil:
		return s.State + " (" + v.Block.Kind + ")"
	default:
		return s.State
	}
}

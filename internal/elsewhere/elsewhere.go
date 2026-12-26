// Package elsewhere has the work that a session on another machine of the Operator's
// holds, and goes on with it here at their click (Continue here). kalfa lists the work and
// moves it; this package only keeps the list as new as the last sync, and what became of
// each click, since a click outlives the island that it was made in.
package elsewhere

import (
	"context"
	"errors"
	"log"
	"reflect"
	"slices"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/memsync"
)

// Kalfa lists the work and moves it; *kalfa.Client is the one that runs kalfa.
type Kalfa interface {
	Elsewhere(ctx context.Context) (kalfa.Elsewhere, error)
	ContinueHere(ctx context.Context, project, id string) (kalfa.Continued, error)
}

// Options is what an Elsewhere needs.
type Options struct {
	Kalfa Kalfa
	// Ended runs after each click, also one that was refused: kalfa took in what the other
	// machines sent, and a Task of the project may be here now.
	Ended func(project string)
}

// View is the work of the other machines.
type View struct {
	// Stand is On where there is a list. The others are those of the memory sync, and Old
	// also for a kalfa that syncs and has no such list yet.
	Stand   memsync.Stand         `json:"stand"`
	Machine string                `json:"machine,omitempty"` // what the others call this one
	Works   []kalfa.WorkElsewhere `json:"works"`             // the last written first
	// Clicks has the last click on each work, the first one first.
	Clicks   []Click  `json:"clicks"`
	Problems []string `json:"problems"` // what kalfa could not read
	// Fault is why the last read gave no list; Works are then those of the one before it.
	Fault string `json:"fault,omitempty"`
}

// Click is the Operator's yes to go on with a work here, and what became of it. It goes on
// for as long as it has neither Came nor Refused.
type Click struct {
	At time.Time `json:"at"`
	// Work is as the Operator saw it when they clicked; it leaves the list once it is here.
	Work    kalfa.WorkElsewhere `json:"work"`
	Came    *kalfa.Continued    `json:"came,omitempty"`
	Refused *kalfa.Refusal      `json:"refused,omitempty"`
}

func (c Click) goesOn() bool { return c.Came == nil && c.Refused == nil }

func (c Click) isOf(project, id string) bool { return c.Work.Project == project && c.Work.ID == id }

// kept is how many clicks that ended stay in the View.
const kept = 10

// Elsewhere keeps the work of the other machines. Its methods may run side by side.
type Elsewhere struct {
	opts Options
	one  chan struct{} // held by the one click that kalfa works on

	mu      sync.Mutex
	view    View
	reading bool // a read goes on
	again   bool // and another one is asked for since it began
	subs    map[chan View]struct{}
}

func New(opts Options) *Elsewhere {
	stand := memsync.Asking
	if opts.Kalfa == nil {
		stand = memsync.Off
	}
	return &Elsewhere{opts: opts, one: make(chan struct{}, 1), view: View{Stand: stand, Works: []kalfa.WorkElsewhere{}, Clicks: []Click{}, Problems: []string{}}, subs: map[chan View]struct{}{}}
}

// Follow reads the list after each sync until ctx ends, since a sync is what brings it. A
// machine that does not sync has no list, and kalfa is not asked.
func (e *Elsewhere) Follow(ctx context.Context, syncs *memsync.Runner) {
	views, stop := syncs.Subscribe()
	defer stop()
	for {
		select {
		case <-ctx.Done():
			return
		case v := <-views:
			switch {
			case v.Stand != memsync.On:
				e.stands(v.Stand)
			case !v.Sync.Busy:
				e.Look()
			}
		}
	}
}

// stands empties the list, where there is no sync to tell of. The clicks stay: one may
// still go on.
func (e *Elsewhere) stands(stand memsync.Stand) {
	if e.opts.Kalfa == nil {
		return
	}
	e.change(func(v *View) {
		*v = View{Stand: stand, Works: []kalfa.WorkElsewhere{}, Clicks: v.Clicks, Problems: []string{}}
	})
}

// View is what is known now.
func (e *Elsewhere) View() View {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.view
}

// Subscribe gives the View and then each new one; a subscriber that falls behind gets only
// the newest. stop ends it.
func (e *Elsewhere) Subscribe() (views <-chan View, stop func()) {
	c := make(chan View, 1)
	e.mu.Lock()
	defer e.mu.Unlock()
	c <- e.view
	e.subs[c] = struct{}{}
	return c, func() {
		e.mu.Lock()
		defer e.mu.Unlock()
		delete(e.subs, c)
	}
}

// change makes the next View from the one of now, and hands it to the subscribers when it
// differs. next must not write to the lists that it finds.
func (e *Elsewhere) change(next func(*View)) {
	e.mu.Lock()
	defer e.mu.Unlock()
	was := e.view
	next(&e.view)
	if reflect.DeepEqual(was, e.view) {
		return
	}
	for c := range e.subs {
		select { // only the newest View counts
		case <-c:
		default:
		}
		c <- e.view
	}
}

// Look reads the list again, where there is one. It does not block; looks that come during
// a read share the one after it.
func (e *Elsewhere) Look() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.opts.Kalfa == nil {
		return
	}
	if e.reading {
		e.again = true
		return
	}
	e.reading = true
	go e.read()
}

func (e *Elsewhere) read() {
	for {
		list, err := e.opts.Kalfa.Elsewhere(context.Background())
		e.change(func(v *View) { take(v, list, err) })
		e.mu.Lock()
		if !e.again {
			e.reading = false
			e.mu.Unlock()
			return
		}
		e.again = false
		e.mu.Unlock()
	}
}

// take puts an answer of kalfa's into the View. In JSON a list is never null.
func take(v *View, list kalfa.Elsewhere, err error) {
	none := View{Works: []kalfa.WorkElsewhere{}, Clicks: v.Clicks, Problems: []string{}}
	switch {
	case errors.Is(err, kalfa.ErrOld):
		none.Stand = memsync.Old
	case errors.Is(err, kalfa.ErrNotInstalled):
		none.Stand = memsync.Missing
	case err != nil:
		if v.Fault != err.Error() { // each sync asks again
			log.Printf("the work of the other machines: %v", err)
		}
		v.Fault = err.Error()
		return
	case !list.Syncs:
		none.Stand = memsync.Off
	default:
		*v = View{Stand: memsync.On, Machine: list.Machine, Works: append(none.Works, list.Works...), Clicks: v.Clicks, Problems: append(none.Problems, list.Problems...)}
		return
	}
	*v = none
}

// Continue goes on here with a work of another machine, by its project's key and its id. It
// does not wait: the View has the click, and what became of it. A click on a work that is
// already on its way does nothing more.
func (e *Elsewhere) Continue(project, id string) error {
	if e.opts.Kalfa == nil {
		return ErrOff
	}
	click, isNew := Click{At: time.Now(), Work: kalfa.WorkElsewhere{Project: project, ID: id}}, true
	e.change(func(v *View) {
		if i := slices.IndexFunc(v.Clicks, func(c Click) bool { return c.isOf(project, id) }); i >= 0 && v.Clicks[i].goesOn() {
			isNew = false
			return
		}
		if i := slices.IndexFunc(v.Works, func(w kalfa.WorkElsewhere) bool { return w.Project == project && w.ID == id }); i >= 0 {
			click.Work = v.Works[i]
		}
		v.Clicks = withClick(v.Clicks, click)
	})
	if isNew {
		go e.run(click)
	}
	return nil
}

// ErrOff says that this core goes on with no work of another machine.
var ErrOff = errors.New("this booster takes no work of another machine")

// withClick is the clicks with one more in the place of the last one on its work, and
// without the oldest ones that ended.
func withClick(clicks []Click, next Click) []Click {
	out := slices.DeleteFunc(slices.Clone(clicks), func(c Click) bool { return c.isOf(next.Work.Project, next.Work.ID) })
	for len(out) >= kept {
		i := slices.IndexFunc(out, func(c Click) bool { return !c.goesOn() })
		if i < 0 {
			break
		}
		out = slices.Delete(out, i, i+1)
	}
	return append(out, next)
}

// run has kalfa move the work here. One at a time: a second run of kalfa would only wait
// for the first, inside its own limit.
func (e *Elsewhere) run(click Click) {
	e.one <- struct{}{}
	came, err := e.opts.Kalfa.ContinueHere(context.Background(), click.Work.Project, click.Work.ID)
	<-e.one
	if err != nil {
		var refused *kalfa.Refusal
		if !errors.As(err, &refused) {
			refused = &kalfa.Refusal{Reason: kalfa.RefusedOther, Message: err.Error()}
		}
		click.Refused = refused
	} else {
		came.Notes = append([]string{}, came.Notes...)
		click.Came = &came
	}
	if e.opts.Ended != nil {
		e.opts.Ended(click.Work.Project)
	}
	e.change(func(v *View) {
		v.Clicks = slices.Clone(v.Clicks)
		for i, c := range v.Clicks {
			if c.isOf(click.Work.Project, click.Work.ID) {
				v.Clicks[i] = click
			}
		}
		if click.Came != nil { // the next read says so too
			v.Works = slices.DeleteFunc(slices.Clone(v.Works), func(w kalfa.WorkElsewhere) bool { return click.isOf(w.Project, w.ID) })
		}
	})
	e.Look()
}

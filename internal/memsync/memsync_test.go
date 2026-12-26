package memsync

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
)

// machine is a Runner with a stand-in for kalfa, in a bubble of synctest whose clock
// goes on by itself. The test holds mu, but for the time that it lets go on.
type machine struct {
	*Runner
	t     *testing.T
	began time.Time
	mu    sync.Mutex
	// answer is what kalfa says from now on, and takes how long a run of it is.
	answer kalfa.SyncAnswer
	err    error
	takes  time.Duration
	window bool
	slept  time.Duration // how much further the time of day is than the timers
	way    string
	others []string // the other machines, and why kalfa does not say them
	unsaid error
	file   string // what the Operator was told

	states []time.Duration // when kalfa was asked with no network, since the start
	named  []time.Duration // when it was asked for the other machines
	runs   []time.Duration // when each run began
	asks   []kalfa.SyncAsk
	going  bool
	took   [][]string
}

func (m *machine) SyncState(context.Context) (kalfa.SyncAnswer, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.states = append(m.states, time.Since(m.began))
	answer := m.answer
	answer.Changed = nil
	return answer, m.err
}

func (m *machine) RunSync(_ context.Context, ask kalfa.SyncAsk) (kalfa.SyncAnswer, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.going {
		m.t.Error("two runs at a time")
	}
	m.going = true
	m.runs, m.asks = append(m.runs, time.Since(m.began)), append(m.asks, ask)
	takes := m.takes
	m.mu.Unlock()
	time.Sleep(takes)
	m.mu.Lock()
	m.going = false
	return m.answer, m.err
}

func (m *machine) OtherMachines(context.Context) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.named = append(m.named, time.Since(m.began))
	return m.others, m.unsaid
}

// stands is an answer with a state.
func stands(state string) kalfa.SyncAnswer {
	a := kalfa.SyncAnswer{Syncs: true, Sync: kalfa.Sync{State: state, OldKalfaOn: []string{}}}
	if state == kalfa.SyncBlocked {
		a.Block = &kalfa.SyncBlock{Kind: "old-kalfa", Reason: "the home has the form 9", Files: []string{}}
	}
	return a
}

// inBubble runs a core whose kalfa is as set makes it, and then test.
func inBubble(t *testing.T, set func(*machine), test func(*machine)) {
	t.Helper()
	synctest.Test(t, func(t *testing.T) {
		m := &machine{t: t, began: time.Now(), answer: stands(kalfa.SyncInStep), takes: time.Second, way: "10.0.0.2"}
		if set != nil {
			set(m)
		}
		held := func(f func()) { m.mu.Lock(); defer m.mu.Unlock(); f() }
		m.Runner = New(Options{
			Kalfa:  m,
			Window: func() (open bool) { held(func() { open = m.window }); return open },
			Took:   func(paths []string) { held(func() { m.took = append(m.took, paths) }) },
			File:   m.file,
		})
		m.clock.wall = func() (now time.Time) { held(func() { now = time.Now().Add(m.slept) }); return now }
		m.clock.way = func() (way string) { held(func() { way = m.way }); return way }
		ctx, stop := context.WithCancel(t.Context())
		go m.Run(ctx)
		m.mu.Lock()
		test(m)
		stop()
		m.pass(m.takes) // the run that goes on ends by itself
	})
}

// pass lets the time go on, until all that comes with it is done.
func (m *machine) pass(d time.Duration) {
	m.mu.Unlock()
	defer m.mu.Lock()
	time.Sleep(d)
	synctest.Wait()
}

func (m *machine) now(ask kalfa.SyncAsk) View {
	m.mu.Unlock()
	defer m.mu.Lock()
	return m.Now(m.t.Context(), ask)
}

// after lets the time go on, and gives the runs that began in it.
func (m *machine) after(d time.Duration) []time.Duration {
	m.t.Helper()
	had := len(m.runs)
	from := time.Since(m.began)
	m.pass(d)
	var out []time.Duration
	for _, at := range m.runs[had:] {
		out = append(out, at-from)
	}
	return out
}

func (m *machine) want(what string, got []time.Duration, want ...time.Duration) {
	m.t.Helper()
	if !slices.Equal(got, want) {
		m.t.Errorf("%s: runs after %v, want %v", what, got, want)
	}
}

func TestEachEventStartsARun(t *testing.T) {
	for event, happens := range map[Event]func(*machine){
		Wake:    func(m *machine) { m.slept += time.Hour },
		Network: func(m *machine) { m.way = "10.0.0.7" },
		Focus:   func(m *machine) { m.Say(Focus) },
		Card:    func(m *machine) { m.Say(Card) },
	} {
		t.Run(string(event), func(t *testing.T) {
			inBubble(t, nil, func(m *machine) {
				m.want("the core's start", m.after(time.Minute+time.Second), gather)
				m.want("with no event and no window", m.after(time.Hour))
				happens(m)
				if got := m.after(time.Minute); len(got) != 1 || got[0] > lookEvery+gather {
					t.Errorf("runs after %v, want one within %v", got, lookEvery+gather)
				}
				m.want("after that", m.after(time.Hour))
			})
		})
	}
}

func TestARunComesByItselfWhileAWindowIsOpen(t *testing.T) {
	inBubble(t, func(m *machine) { m.window = true }, func(m *machine) {
		m.after(gather + m.takes)
		m.want("six minutes", m.after(6*every/2+10*time.Second), every, 2*every+m.takes, 3*every+2*m.takes)
		m.window = false
		m.want("with the window closed", m.after(time.Hour))
		m.window = true
		if got := m.after(every); len(got) != 1 {
			t.Errorf("a window that opened again: runs after %v, want one", got)
		}
	})
}

// TestNoNetworkIsNoEvent: only a way to the internet that is there again is one.
func TestNoNetworkIsNoEvent(t *testing.T) {
	inBubble(t, nil, func(m *machine) {
		m.after(time.Minute)
		m.way = ""
		m.want("with no network", m.after(time.Minute))
		m.way = "10.0.0.2"
		if got := m.after(time.Minute); len(got) != 1 {
			t.Errorf("the same network again: runs after %v, want one", got)
		}
	})
}

// TestAMachineThatIsLateDidNotSleep: a look can come late under a load.
func TestAMachineThatIsLateDidNotSleep(t *testing.T) {
	inBubble(t, nil, func(m *machine) {
		m.after(time.Minute)
		m.slept += asleep
		m.want("ten seconds late", m.after(time.Minute))
	})
}

func TestEventsShareARun(t *testing.T) {
	inBubble(t, nil, func(m *machine) {
		m.after(time.Minute)
		for range 5 {
			m.Say(Card)
			m.Say(Wake)
			m.Say(Focus)
			m.pass(gather / 10)
		}
		m.want("events that come together", m.after(time.Minute), gather/2)

		m.takes = 10 * time.Second
		m.Say(Card)
		m.pass(2 * gather)
		for range 5 {
			m.Say(Card) // the run that goes on may be past it
			m.pass(gather / 10)
		}
		m.want("events while a run goes on", m.after(time.Minute), gather+m.takes-2*gather-gather/2)
	})
}

func TestTheFocusOfAFreshMachineStartsNoRun(t *testing.T) {
	inBubble(t, nil, func(m *machine) {
		m.after(gather + m.takes)
		for range 5 {
			m.Say(Focus)
			m.want("in step a moment ago", m.after(3*time.Second))
		}
		m.after(fresh)
		m.Say(Focus)
		m.want("later", m.after(time.Minute), gather)

		m.takes = 10 * time.Second
		m.Say(Card)
		m.pass(2 * gather)
		m.Say(Focus)
		m.want("while a run goes on", m.after(time.Minute))
	})
}

// TestAFailedRunComesAgain: after a wait that doubles, and that an event which changes
// what there was begins anew.
func TestAFailedRunComesAgain(t *testing.T) {
	fault := errors.New("kalfa sync run did not answer within 25s")
	busy := stands(kalfa.SyncInStep)
	busy.Busy = true
	for name, set := range map[string]func(*machine){
		"offline":                      func(m *machine) { m.answer = stands(kalfa.SyncOffline) },
		"something still waits":        func(m *machine) { m.answer = stands(kalfa.SyncWaiting) },
		"another process is at a sync": func(m *machine) { m.answer = busy },
		"no answer":                    func(m *machine) { m.answer, m.err = kalfa.SyncAnswer{}, fault },
	} {
		t.Run(name, func(t *testing.T) {
			inBubble(t, func(m *machine) { m.takes = 0 }, func(m *machine) {
				m.after(gather / 2)
				m.after(gather)
				set(m)
				m.Say(Card)
				at := gather
				want := []time.Duration{at}
				for _, wait := range []time.Duration{5, 10, 20, 40, 80, 160, 300, 300} {
					at += wait * time.Second
					want = append(want, at)
				}
				m.want("in a row", m.after(at+time.Second), want...)
				m.slept += time.Hour
				if got := m.after(30 * time.Second); len(got) < 3 || got[1]-got[0] != again || got[2]-got[1] != 2*again {
					t.Errorf("after a wake: %v, want the short waits again", got)
				}
				m.answer, m.err = stands(kalfa.SyncInStep), nil
				m.after(time.Minute)
				m.want("once it is in step", m.after(time.Hour))
			})
		})
	}
}

// TestABlockWaitsForAPerson: no run comes again by itself, and the usual events start
// one all the same, the focus at once: the Operator comes back from the repair.
func TestABlockWaitsForAPerson(t *testing.T) {
	inBubble(t, func(m *machine) { m.answer = stands(kalfa.SyncBlocked) }, func(m *machine) {
		m.after(gather + m.takes)
		if v := m.View(); v.Stand != On || v.Sync.Block == nil || v.Sync.Block.Kind != "old-kalfa" {
			t.Fatalf("the view: %+v", v)
		}
		m.want("with no event", m.after(time.Hour))
		for _, e := range []Event{Card, Focus, Network, Wake} {
			m.Say(e)
			m.want(string(e), m.after(gather+m.takes), gather)
		}
		m.answer = stands(kalfa.SyncInStep)
		m.Say(Focus)
		m.after(gather + m.takes)
		if v := m.View(); v.Sync.State != kalfa.SyncInStep || v.Sync.Block != nil {
			t.Errorf("after the repair: %+v", v.Sync)
		}
	})
}

// TestNoSyncToTellOf: such a core starts no run, and asks now and then whether that is
// still so.
func TestNoSyncToTellOf(t *testing.T) {
	for stand, set := range map[Stand]func(*machine){
		Off:     func(m *machine) { m.answer = kalfa.SyncAnswer{} },
		Old:     func(m *machine) { m.err = kalfa.ErrOld },
		Missing: func(m *machine) { m.err = kalfa.ErrNotInstalled },
	} {
		t.Run(string(stand), func(t *testing.T) {
			inBubble(t, func(m *machine) { set(m); m.window = true }, func(m *machine) {
				m.want("the start", m.after(time.Hour))
				if want := (View{Stand: stand, Machines: []string{}}); !reflect.DeepEqual(m.View(), want) {
					t.Errorf("the view: %+v, want %+v", m.View(), want)
				}
				m.Say(Card)
				m.way = "10.0.0.7"
				m.want("a card and the network", m.after(time.Minute))
				if len(m.states) != 1 {
					t.Errorf("kalfa was asked %d times before a focus, want once", len(m.states))
				}
				for range 30 {
					m.Say(Focus)
					m.after(3 * time.Second)
				}
				if n := len(m.states); n != 3 { // at once, and after a minute
					t.Errorf("kalfa was asked %d times, want 3", n)
				}
				m.err = errors.New("no disk")
				m.after(offFor)
				m.Say(Focus)
				m.want("a kalfa that fails", m.after(time.Hour))
				if want := (View{Stand: stand, Machines: []string{}}); !reflect.DeepEqual(m.View(), want) {
					t.Errorf("a kalfa that fails: %+v, want no word of it", m.View())
				}
				m.answer, m.err = stands(kalfa.SyncInStep), nil
				m.Say(Focus)
				m.want("once it syncs", m.after(gather+m.takes), gather)
				if m.View().Stand != On {
					t.Errorf("the view: %+v", m.View())
				}
			})
		})
	}
}

func TestACoreThatStartsNoSync(t *testing.T) {
	r := New(Options{})
	r.Say(Start)
	r.Run(t.Context()) // it ends at once
	if v := r.Now(t.Context(), kalfa.SyncAsk{}); v.Stand != Off || v.Sync != nil || v.Block != nil {
		t.Errorf("the view: %+v", v)
	}
}

// TestAKalfaThatGivesNoAnswer keeps what it said before, with the reason.
func TestAKalfaThatGivesNoAnswer(t *testing.T) {
	inBubble(t, func(m *machine) { m.err = errors.New("no disk") }, func(m *machine) {
		m.after(gather)
		if want := (View{Stand: Asking, Machines: []string{}, Fault: "no disk"}); !reflect.DeepEqual(m.View(), want) {
			t.Errorf("before the first answer: %+v, want %+v", m.View(), want)
		}
		m.err = nil
		m.want("after it", m.after(time.Minute), again)
		m.err = errors.New("no disk")
		m.Say(Card)
		m.after(gather + m.takes)
		if v := m.View(); v.Stand != On || v.Fault != "no disk" || v.Sync == nil || v.Sync.State != kalfa.SyncInStep || v.Sync.Busy {
			t.Errorf("after an answer: %+v, %+v", v, v.Sync)
		}
	})
}

func TestTheViewsOfARun(t *testing.T) {
	inBubble(t, nil, func(m *machine) {
		views, stop := m.Subscribe()
		defer stop()
		next := func(want View) {
			t.Helper()
			m.pass(0)
			if got := <-views; !reflect.DeepEqual(got, want) {
				t.Errorf("the view: %+v %+v, want %+v %+v", got, got.Sync, want, want.Sync)
			}
		}
		inStep := func(busy bool, old ...string) View {
			return View{Stand: On, Machines: []string{}, Sync: &kalfa.Sync{State: kalfa.SyncInStep, Busy: busy, OldKalfaOn: append([]string{}, old...)}}
		}
		next(View{Stand: Asking, Machines: []string{}})
		m.pass(gather)
		next(inStep(true))
		m.pass(m.takes)
		next(inStep(false))
		m.answer.OldKalfaOn = []string{"desk"}
		m.Say(Card)
		m.pass(gather)
		next(inStep(true))
		m.pass(m.takes)
		next(inStep(false, "desk"))
	})
}

// TestWhatASyncBrought: the paths of the run, and none where another process took it.
func TestWhatASyncBrought(t *testing.T) {
	inBubble(t, nil, func(m *machine) {
		m.after(time.Minute)
		if len(m.took) != 0 {
			t.Fatalf("at the start: %v", m.took)
		}
		m.answer.Changed = []string{"projects/a/tasks/x.md"}
		m.Say(Card)
		m.after(time.Minute)
		m.answer.Changed = nil
		at := time.Now()
		m.answer.Taken = &at
		m.Say(Card)
		m.after(time.Minute)
		m.Say(Card)
		m.after(time.Minute)
		if want := [][]string{{"projects/a/tasks/x.md"}, nil}; !reflect.DeepEqual(m.took, want) {
			t.Errorf("told %q, want %q", m.took, want)
		}
	})
}

// TestARunBeforeSleep: it waits for the one that goes on, inside its own limit.
func TestARunBeforeSleep(t *testing.T) {
	before := kalfa.SyncAsk{Code: true, Limit: 4 * time.Second}
	inBubble(t, func(m *machine) { m.takes = 3 * time.Second }, func(m *machine) {
		m.after(time.Minute)
		m.Say(Card)
		m.pass(gather + time.Second)
		began := time.Now()
		if v := m.now(before); v.Sync.Busy || v.Sync.State != kalfa.SyncInStep {
			t.Errorf("the view: %+v", v.Sync)
		}
		if ask := m.asks[len(m.asks)-1]; ask != (kalfa.SyncAsk{Code: true, Limit: 2 * time.Second}) {
			t.Errorf("it asked for %+v after %v, want the code and the rest of the limit", ask, time.Since(began))
		}
		m.want("after it", m.after(time.Hour))

		m.takes = 10 * time.Second
		m.Say(Card)
		m.pass(gather + time.Second)
		had := len(m.runs)
		began = time.Now()
		if v := m.now(before); !v.Sync.Busy || len(m.runs) != had || time.Since(began) != before.Limit {
			t.Errorf("behind a long run: %+v after %v", v.Sync, time.Since(began))
		}
	})
}

// TestAWakeAfterTheRunBeforeSleep is one wake, with one run.
func TestAWakeAfterTheRunBeforeSleep(t *testing.T) {
	inBubble(t, nil, func(m *machine) {
		m.after(time.Minute)
		m.now(kalfa.SyncAsk{Code: true, Limit: 4 * time.Second})
		m.slept += 8 * time.Hour
		if got := m.after(time.Minute); len(got) != 1 || got[0] > lookEvery+gather {
			t.Errorf("runs after %v, want one within %v", got, lookEvery+gather)
		}
		m.want("after that", m.after(time.Hour))
	})
}

// TestEachRunTakesTheCode that the Operator edited with no agent.
func TestEachRunTakesTheCode(t *testing.T) {
	inBubble(t, func(m *machine) { m.window = true }, func(m *machine) {
		m.after(gather)
		m.Say(Card)
		m.after(2 * every)
		if len(m.asks) < 3 {
			t.Fatalf("%d runs, want one of the start, one of the card and one with no event", len(m.asks))
		}
		for _, ask := range m.asks {
			if ask != (kalfa.SyncAsk{Code: true, Limit: limit}) {
				t.Errorf("it asked for %+v", ask)
			}
		}
	})
}

// TestARunNowTakesTheEvents that waited, and turns a sync on that was not there.
func TestARunNowTakesTheEvents(t *testing.T) {
	inBubble(t, func(m *machine) { m.err = kalfa.ErrOld }, func(m *machine) {
		m.after(gather)
		m.err = nil // kalfa has its update
		if v := m.now(kalfa.SyncAsk{}); v.Stand != On || len(m.runs) != 1 || m.asks[0].Limit != limit {
			t.Fatalf("the view: %+v after the runs %v, %+v", v, m.runs, m.asks)
		}
		m.Say(Card)
		m.now(kalfa.SyncAsk{})
		m.want("the card", m.after(time.Minute))
	})
}

// TestFromAWakeToTheReason: at the worst a run from before the sleep has to end first, and
// the network is not there yet.
func TestFromAWakeToTheReason(t *testing.T) {
	inBubble(t, nil, func(m *machine) {
		m.after(time.Minute)
		m.takes = limit
		m.Say(Card)
		m.pass(gather)
		m.answer = stands(kalfa.SyncBlocked)
		m.answer.Block = nil
		m.answer.State = kalfa.SyncOffline
		m.slept, m.way = 8*time.Hour, ""
		woke := time.Now()
		m.pass(limit)
		m.answer = stands(kalfa.SyncBlocked)
		m.way = "10.0.0.2"
		for m.View().Sync.Block == nil {
			m.pass(time.Second)
		}
		if took := time.Since(woke); took > time.Minute {
			t.Errorf("%v from the wake to the reason, want a minute at most", took)
		} else {
			t.Logf("%v from the wake to the reason", took)
		}
	})
}

func TestOutwardIsAnAddressOrNone(t *testing.T) {
	if a, b := outward(), outward(); a != b {
		t.Errorf("two looks at one network: %q and %q", a, b)
	}
}

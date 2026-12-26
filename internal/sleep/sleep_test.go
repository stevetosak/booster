package sleep

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// bed is a stand-in for a machine, in a bubble of synctest.
type bed struct {
	t       *testing.T
	news    chan bool
	heard   chan sign
	allowed time.Duration
	takes   time.Duration // how long the work is

	mu     sync.Mutex
	err    error
	held   bool
	taken  int
	limits []time.Duration // what the work got each time
}

func (b *bed) take() (time.Duration, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.err != nil {
		return 0, b.err
	}
	b.held = true
	b.taken++
	return b.allowed, nil
}

func (b *bed) free() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.held = false
}

func (b *bed) signs() <-chan sign { return b.heard }

func (b *bed) work(limit time.Duration) {
	b.mu.Lock()
	b.limits = append(b.limits, limit)
	b.mu.Unlock()
	time.Sleep(b.takes)
}

func inBed(t *testing.T, allowed, takes time.Duration, test func(*bed)) {
	t.Helper()
	synctest.Test(t, func(t *testing.T) {
		b := &bed{t: t, news: make(chan bool), heard: make(chan sign, 4), allowed: allowed, takes: takes}
		ctx, stop := context.WithCancel(t.Context())
		ended := make(chan struct{})
		go func() {
			defer close(ended)
			hold(ctx, b, b.news, func(want bool) bool { return want }, b.work)
		}()
		test(b)
		stop()
		<-ended
		if b.isHeld() {
			t.Error("a sleep is held after the end")
		}
		time.Sleep(takes) // the work that hangs ends in the bubble
	})
}

func (b *bed) isHeld() bool {
	synctest.Wait()
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.held
}

// falls has the machine tell of its sleep, and gives how long it was held.
func (b *bed) falls() time.Duration { return b.says(falls) }

func (b *bed) says(s sign) time.Duration {
	began := time.Now()
	b.heard <- s
	for b.isHeld() {
		time.Sleep(10 * time.Millisecond)
	}
	return time.Since(began).Round(100 * time.Millisecond)
}

func (b *bed) wantHeld(what string, want bool) {
	b.t.Helper()
	if got := b.isHeld(); got != want {
		b.t.Errorf("%s: held is %v, want %v", what, got, want)
	}
}

func TestASleepWaitsForTheWork(t *testing.T) {
	for name, c := range map[string]struct{ allowed, takes, limit, held time.Duration }{
		"that ends":             {5 * time.Second, 1500 * time.Millisecond, 4 * time.Second, 1500 * time.Millisecond},
		"that hangs":            {5 * time.Second, time.Hour, 4 * time.Second, 4500 * time.Millisecond},
		"with much time":        {30 * time.Second, 6 * time.Second, atMost, 6 * time.Second},
		"that hangs, with much": {30 * time.Second, time.Hour, atMost, atMost + rest/2},
	} {
		t.Run(name, func(t *testing.T) {
			inBed(t, c.allowed, c.takes, func(b *bed) {
				b.news <- true
				b.wantHeld("before the sleep", true)
				if got := b.falls(); got != c.held {
					t.Errorf("the sleep waited %v, want %v", got, c.held)
				}
				if !slices.Equal(b.limits, []time.Duration{c.limit}) {
					t.Errorf("the work got %v, want %v", b.limits, c.limit)
				}
			})
		})
	}
}

// TestALidWaitsLonger: the system has no limit for it, so the work has its own.
func TestALidWaitsLonger(t *testing.T) {
	for name, c := range map[string]struct{ takes, held time.Duration }{
		"for work that ends":  {7 * time.Second, 7 * time.Second},
		"for work that hangs": {time.Hour, atMost + rest/2},
	} {
		t.Run(name, func(t *testing.T) {
			inBed(t, 5*time.Second, c.takes, func(b *bed) {
				b.news <- true
				b.wantHeld("before the lid closes", true)
				if got := b.says(closes); got != c.held {
					t.Errorf("the lid waited %v, want %v", got, c.held)
				}
				b.falls() // the sleep itself, which needs no more work
				if !slices.Equal(b.limits, []time.Duration{atMost}) {
					t.Errorf("the work got %v, want %v once", b.limits, atMost)
				}
				b.wantHeld("in the sleep", false)
				b.heard <- woke
				b.wantHeld("after the wake", true)
				b.heard <- woke // the lid, after the machine
				b.wantHeld("after the lid is open", true)
				if b.taken != 3 {
					t.Errorf("taken %d times, want anew at each sign", b.taken)
				}
			})
		})
	}
}

// TestTheNextSleepWaitsToo: from the wake on, and not before.
func TestTheNextSleepWaitsToo(t *testing.T) {
	inBed(t, 5*time.Second, time.Second, func(b *bed) {
		b.news <- true
		for n := range 3 {
			b.falls()
			b.news <- true // the work has news of its own
			b.wantHeld("in the sleep", false)
			b.heard <- woke
			b.wantHeld("after the wake", true)
			if got := len(b.limits); got != n+1 {
				t.Errorf("the work ran %d times in %d sleeps", got, n+1)
			}
		}
	})
}

func TestWithNothingToDoNoSleepWaits(t *testing.T) {
	inBed(t, 5*time.Second, time.Second, func(b *bed) {
		b.wantHeld("before any news", false)
		b.news <- false
		b.falls()
		b.heard <- woke
		b.wantHeld("with nothing to do", false)
		b.news <- true
		b.wantHeld("with something to do", true)
		b.news <- false
		b.wantHeld("with nothing again", false)
		b.falls()
		if len(b.limits) != 0 {
			t.Errorf("the work ran %d times", len(b.limits))
		}
	})
}

// TestAMachineThatGivesNoTime: the sleep is not held at all.
func TestAMachineThatGivesNoTime(t *testing.T) {
	inBed(t, rest, time.Second, func(b *bed) {
		b.news <- true
		b.wantHeld("with a second", false)
		b.falls()
		if len(b.limits) != 0 {
			t.Error("the work ran")
		}
	})
}

// TestAMachineThatRefuses is asked again at the next news, and after its service was gone.
func TestAMachineThatRefuses(t *testing.T) {
	inBed(t, 5*time.Second, time.Second, func(b *bed) {
		b.err = errors.New("no permission")
		b.news <- true
		b.news <- true
		b.falls()
		b.heard <- woke
		b.wantHeld("refused", false)
		b.mu.Lock()
		b.err = nil
		b.mu.Unlock()
		b.news <- true
		b.wantHeld("allowed", true)
		b.heard <- lost
		b.wantHeld("after the service came back", true)
		if b.taken != 2 {
			t.Errorf("taken %d times, want 2", b.taken)
		}
	})
}

// TestTheEndLetsTheSleepGo: a core that stops during the work.
func TestTheEndLetsTheSleepGo(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := &bed{t: t, news: make(chan bool), heard: make(chan sign, 4), allowed: 30 * time.Second, takes: 10 * time.Second}
		ctx, stop := context.WithCancel(t.Context())
		go hold(ctx, b, b.news, func(want bool) bool { return want }, b.work)
		b.news <- true
		b.heard <- falls
		b.wantHeld("during the work", true)
		stop()
		b.wantHeld("after the end", false)
		time.Sleep(b.takes)
	})
}

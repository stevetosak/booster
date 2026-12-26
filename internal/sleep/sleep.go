// Package sleep has the machine wait with its sleep until something is done.
//
// Every system tells its programs before it sleeps, and waits for those that asked for
// it, but not for long: logind five seconds where nobody set it otherwise, macOS thirty.
package sleep

import (
	"context"
	"log"
	"time"
)

const (
	// atMost is how long a sleep waits where the system would wait longer: the Operator
	// has closed the lid and goes.
	atMost = 20 * time.Second
	// rest is what stays of the system's time, so that the work ends before it.
	rest = time.Second
)

// sign is what the machine says of its sleep.
type sign int

const (
	falls sign = iota // it is about to sleep
	woke              // it is awake again, or did not sleep after all
	lost              // what told of the sleep is gone, and nothing is held any more
)

// machine is a system's side of a sleep. Hold alone uses it.
type machine interface {
	// take has the next sleep wait for this program, and says for how long at most.
	take() (time.Duration, error)
	// free lets the sleep go on: the one that waits now, or the next one.
	free()
	signs() <-chan sign
}

// Hold has each sleep of the machine wait for do, which gets the time that it has. It
// goes by the last of the news: while that is not wanted, no sleep waits. What hangs in
// do holds no sleep for longer than that time and a moment. Hold returns when ctx ends.
func Hold[T any](ctx context.Context, news <-chan T, wanted func(T) bool, do func(limit time.Duration)) {
	hold(ctx, newMachine(), news, wanted, do)
}

func hold[T any](ctx context.Context, m machine, news <-chan T, wanted func(T) bool, do func(limit time.Duration)) {
	defer m.free()
	var (
		want, asleep bool
		limit        time.Duration // what do gets before the next sleep; 0 while none is held
		fault        string        // why none could be held, as the log has it
	)
	for {
		switch {
		case !want && limit > 0:
			m.free()
			limit = 0
		case want && limit == 0 && !asleep:
			allowed, err := m.take()
			if err != nil {
				if err.Error() != fault { // once, and not at each try
					fault = err.Error()
					log.Printf("sleep: the machine does not wait for the work before it: %s", fault)
				}
				break
			}
			fault, limit = "", min(allowed-rest, atMost)
			if limit < rest { // too short for any work
				m.free()
				limit = 0
			}
		}
		select {
		case <-ctx.Done():
			return
		case n := <-news:
			want = wanted(n)
		case s := <-m.signs():
			asleep = s == falls
			if asleep && limit > 0 {
				work(ctx, limit, do)
			}
			if s != woke { // each sleep uses up what held it, and so does a service that ends
				m.free()
				limit = 0
			}
		}
	}
}

// work runs do, and stops waiting for it a moment after its limit.
func work(ctx context.Context, limit time.Duration, do func(time.Duration)) {
	began := time.Now()
	done := make(chan struct{})
	go func() {
		defer close(done)
		do(limit)
	}()
	late := time.NewTimer(limit + rest/2)
	defer late.Stop()
	select {
	case <-ctx.Done():
	case <-done:
		log.Printf("sleep: it waited %v for the work before it", time.Since(began).Round(time.Millisecond))
	case <-late.C:
		log.Printf("sleep: the work before it did not end in %v, and the machine sleeps", limit)
	}
}

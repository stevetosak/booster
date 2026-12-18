package cards

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
)

// quietKalfa has no Notes, and counts how often it is asked for them.
type quietKalfa struct {
	mu    sync.Mutex
	fault error
	lists []time.Time
}

func (q *quietKalfa) ListNotes(context.Context) (kalfa.NoteList, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.lists = append(q.lists, time.Now())
	return kalfa.NoteList{}, q.fault
}

func (q *quietKalfa) ApplyNotes(context.Context, bool, []kalfa.Change) (kalfa.NoteList, error) {
	return kalfa.NoteList{}, errors.New("no change is expected")
}

func (q *quietKalfa) answers(fault error) (asked []time.Time) {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.fault = fault
	return append([]time.Time{}, q.lists...)
}

// countedHomes counts the looks of a store: each one asks for the version.
type countedHomes struct {
	*homes
	mu    sync.Mutex
	looks int
}

func (c *countedHomes) Version() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.looks++
	return c.homes.Version()
}

func (c *countedHomes) count() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.looks
}

// TestAFailedListIsAskedForAgain: after a list that failed, with no file changed, the
// store asks kalfa again after one second, then two, then four, and looks no more often
// than that. Once kalfa answers it is still.
func TestAFailedListIsAskedForAgain(t *testing.T) {
	t.Parallel()
	h := &countedHomes{homes: newHomes(t)}
	q := &quietKalfa{}
	s := New(t.TempDir(), h, nil)
	s.UseNotes(q)
	if err := s.Load(); err != nil {
		t.Fatal(err)
	}
	q.answers(errors.New("the lock cannot be taken"))
	if _, err := s.apply(change{all: true}); err != nil { // the look of each minute
		t.Fatal(err)
	}
	first := len(q.answers(errors.New("the lock cannot be taken")))
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		s.Run(ctx)
	}()
	defer func() { cancel(); <-ended }()
	before := h.count()
	time.Sleep(4 * time.Second) // asked after 1 s and after 3 s
	asked := q.answers(nil)
	looks := h.count() - before
	if n := len(asked) - first; n != 2 {
		t.Errorf("kalfa is asked %d times in 4 s, want 2", n)
	}
	for i, wait := range []time.Duration{time.Second, 2 * time.Second} {
		if at := first + i; at < len(asked) && asked[at].Sub(asked[at-1]) < wait-50*time.Millisecond {
			t.Errorf("the next time is after %s, want %s", asked[at].Sub(asked[at-1]), wait)
		}
	}
	if looks > 12 {
		t.Errorf("%d looks in 4 s", looks)
	}
	t.Logf("%d looks, and kalfa was asked %d times", looks, len(asked)-first)
	time.Sleep(4 * time.Second) // the third time, at 7 s
	if p := s.Problems(); len(p) > 0 {
		t.Errorf("kalfa answers, and the Operator is told %q", p)
	}
	still, n := h.count(), len(q.answers(nil))
	time.Sleep(500 * time.Millisecond)
	if h.count() != still || len(q.answers(nil)) != n {
		t.Error("the store goes on looking after kalfa answered")
	}
}

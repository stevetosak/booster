package changes

import (
	"errors"
	"sync"
	"testing"
	"time"
)

// fakeReads is a read whose results the test hands out, to the reads in the
// order they started.
type fakeReads struct {
	mu      sync.Mutex
	started map[string]int
	waiting []chan result
}

type result struct {
	c   Changes
	err error
}

func newFakeReads() *fakeReads {
	return &fakeReads{started: map[string]int{}}
}

func (f *fakeReads) read(dir string) (Changes, error) {
	answer := make(chan result)
	f.mu.Lock()
	f.started[dir]++
	f.waiting = append(f.waiting, answer)
	f.mu.Unlock()
	r := <-answer
	return r.c, r.err
}

func (f *fakeReads) count(dir string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.started[dir]
}

// give ends the first read that waits with these changes.
func (f *fakeReads) give(t *testing.T, c Changes, err error) {
	t.Helper()
	var answer chan result
	waitFor(t, func() bool {
		f.mu.Lock()
		defer f.mu.Unlock()
		if len(f.waiting) == 0 {
			return false
		}
		answer, f.waiting = f.waiting[0], f.waiting[1:]
		return true
	})
	answer <- result{c, err}
}

func files1(dir, path string) Changes {
	return Changes{Dir: dir, Base: "b", Files: []File{{Path: path, Status: Modified, Added: 1}}}
}

func ready(t *testing.T, v *View) Changes {
	t.Helper()
	select {
	case <-v.Ready():
	case <-time.After(5 * time.Second):
		t.Fatal("the view was not told")
	}
	c, ok := v.Take()
	if !ok {
		t.Fatal("told, but nothing to take")
	}
	return c
}

func quiet(t *testing.T, v *View) {
	t.Helper()
	select {
	case <-v.Ready():
		t.Fatal("the view was told of no change")
	case <-time.After(50 * time.Millisecond):
	}
}

// TestTrackerTellsTheViewsOfAChange reads a checkout when a view shows it,
// tells each view of it once, and tells none when a read finds the same.
func TestTrackerTellsTheViewsOfAChange(t *testing.T) {
	f := newFakeReads()
	tr := NewTracker(f.read)
	a, b := tr.View(), tr.View()
	defer a.Close()
	defer b.Close()
	if _, ok := a.Take(); ok {
		t.Fatal("a view that shows nothing has changes")
	}
	a.Show("/w")
	f.give(t, files1("/w", "x.go"), nil)
	if c := ready(t, a); c.Files[0].Path != "x.go" {
		t.Fatalf("got %+v", c)
	}

	b.Show("/w") // the second view reads it again, and has the last changes at once
	if c := ready(t, b); c.Files[0].Path != "x.go" {
		t.Fatalf("the second view got %+v", c)
	}
	f.give(t, files1("/w", "x.go"), nil)
	quiet(t, a)

	tr.Refresh("/w")
	f.give(t, files1("/w", "y.go"), nil)
	for _, v := range []*View{a, b} {
		if c := ready(t, v); c.Files[0].Path != "y.go" {
			t.Fatalf("after the refresh: %+v", c)
		}
	}
}

// TestTrackerReadsOnceMoreAfterTheRead asks for reads while one runs: they
// make one more read, after it.
func TestTrackerReadsOnceMoreAfterTheRead(t *testing.T) {
	f := newFakeReads()
	tr := NewTracker(f.read)
	v := tr.View()
	defer v.Close()
	v.Show("/w")
	waitFor(t, func() bool { return f.count("/w") == 1 })
	tr.Refresh("/w")
	tr.Refresh("/w")
	v.Show("/w")
	f.give(t, files1("/w", "x.go"), nil)
	f.give(t, files1("/w", "y.go"), nil)
	waitFor(t, func() bool { c, ok := v.Take(); return ok && c.Files[0].Path == "y.go" })
	time.Sleep(50 * time.Millisecond)
	if n := f.count("/w"); n != 2 {
		t.Fatalf("%d reads, want 2", n)
	}
}

// TestTrackerForgetsACheckoutNoViewShows reads no checkout that no view
// shows, and a view that moves on gets the new checkout's changes only.
func TestTrackerForgetsACheckoutNoViewShows(t *testing.T) {
	f := newFakeReads()
	tr := NewTracker(f.read)
	v := tr.View()
	defer v.Close()
	tr.Refresh("/w")
	v.Show("/w")
	f.give(t, files1("/w", "x.go"), nil)
	v.Show("/main") // the change of /w waits unread
	if _, ok := v.Take(); ok {
		t.Fatal("changes before the first read of /main")
	}
	quiet(t, v)
	f.give(t, Changes{}, errors.New("git failed"))
	if c := ready(t, v); c.Dir != "/main" || c.Error != "git failed" || c.Files == nil {
		t.Fatalf("a failed read: %+v", c)
	}

	v.Close()
	tr.Refresh("/main")
	tr.Refresh("/w")
	time.Sleep(50 * time.Millisecond)
	if w, main := f.count("/w"), f.count("/main"); w != 1 || main != 1 {
		t.Fatalf("reads of checkouts no view shows: /w %d, /main %d, want 1 each", w, main)
	}
}

// TestTrackerDropsTheReadOfAForgottenCheckout lets a read end after its
// checkout was forgotten and shown again: the old read neither tells the view
// nor reads once more, though a refresh asked for that before.
func TestTrackerDropsTheReadOfAForgottenCheckout(t *testing.T) {
	f := newFakeReads()
	tr := NewTracker(f.read)
	v := tr.View()
	defer v.Close()
	v.Show("/w")
	waitFor(t, func() bool { return f.count("/w") == 1 })
	tr.Refresh("/w")
	v.Show("")
	v.Show("/w")
	waitFor(t, func() bool { return f.count("/w") == 2 })
	f.give(t, files1("/w", "old.go"), nil)
	f.give(t, files1("/w", "new.go"), nil)
	if c := ready(t, v); c.Files[0].Path != "new.go" {
		t.Fatalf("got %+v", c)
	}
	time.Sleep(50 * time.Millisecond)
	if n := f.count("/w"); n != 2 {
		t.Fatalf("%d reads, want 2", n)
	}
}

func waitFor(t *testing.T, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); !ok(); {
		if time.Now().After(end) {
			t.Fatal("timed out")
		}
		time.Sleep(time.Millisecond)
	}
}

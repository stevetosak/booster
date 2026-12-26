package overview

import (
	"slices"
	"testing"
	"time"
)

// TestWhatASyncBroughtIsReadAgain, and what it did not touch is not.
func TestWhatASyncBroughtIsReadAgain(t *testing.T) {
	w, _ := tasksWorld(t)
	w.view(t, false)
	runs := func() []string {
		w.kalfa.mu.Lock()
		defer w.kalfa.mu.Unlock()
		return slices.Sorted(slices.Values(w.kalfa.ran))
	}
	ran := func(asks func()) []string {
		t.Helper()
		w.kalfa.mu.Lock()
		w.kalfa.ran = nil
		w.kalfa.mu.Unlock()
		asks()
		return runs()
	}
	soon := func(n int) {
		until(t, func() bool { return len(runs()) >= n })
		time.Sleep(20 * time.Millisecond) // for one too many
	}

	if got := ran(func() { w.TookIn([]string{"projects/o/app/tasks/feat-gate.md"}); soon(1) }); !slices.Equal(got, []string{"tasks"}) {
		t.Errorf("a file of app: %q, want its Tasks at once", got)
	}
	if got, want := ran(func() { w.view(t, false) }), []string{"deferred", "deferred", "deferred", "plans", "plans"}; !slices.Equal(got, want) {
		t.Errorf("the next question after it: %q, want %q", got, want)
	}
	if got := ran(func() { w.TookIn([]string{"/home/op/shared/requests/r-1.md", "projects/o/gone/a.md"}); soon(2) }); !slices.Equal(got, []string{"agents", "requests"}) {
		t.Errorf("a thread: %q, want the registry with its threads", got)
	}
	w.view(t, false)
	if got := ran(func() { w.TookIn(nil); time.Sleep(20 * time.Millisecond) }); len(got) != 0 {
		t.Errorf("with no paths: %q at once, want nothing", got)
	}
	if got, want := ran(func() { w.view(t, false) }), 9; len(got) != want {
		t.Errorf("the next question after it: %q, want all of the %d", got, want)
	}
}

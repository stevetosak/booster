package ptyhost

import (
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// TestExpiry plays a shell's messages against a clock that jumps, and checks
// that the shell ends only after it was quiet for the whole time.
func TestExpiry(t *testing.T) {
	const after = 10 * time.Minute
	type step struct {
		mark  string        // what the shell says, "" for nothing
		wait  time.Duration // how long it is quiet then
		ended bool          // whether it has ended after that
	}
	cases := []struct {
		name  string
		steps []step
	}{
		{"never used", []step{{"", after - time.Second, false}, {"", time.Second, true}}},
		{"a long command keeps it", []step{{"C", 5 * after, false}, {"D;0", after - time.Second, false}, {"", time.Second, true}}},
		{"a failed command counts too", []step{{"C", after, false}, {"D;1", after, true}}},
		{"each command starts the time again", []step{{"D", after - time.Second, false}, {"C", 0, false}, {"D;0", after - time.Second, false}, {"", time.Second, true}}},
		{"a prompt with no command before it", []step{{"D", after - time.Second, false}, {"D", after - time.Second, false}, {"", time.Second, true}}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var ended atomic.Bool // the timer calls from a goroutine of its own
				e := newExpiry(after, func() { ended.Store(true) })
				defer e.timer.Stop()
				for i, s := range c.steps {
					if s.mark != "" {
						e.heard(s.mark)
					}
					time.Sleep(s.wait)
					synctest.Wait()
					if got := ended.Load(); got != s.ended {
						t.Fatalf("step %d (%q, then %v quiet): ended %v, want %v", i, s.mark, s.wait, got, s.ended)
					}
				}
			})
		})
	}
}

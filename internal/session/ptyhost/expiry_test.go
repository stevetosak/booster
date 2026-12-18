package ptyhost

import (
	"os"
	"slices"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stevetosak/booster/internal/session"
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
		{"a shell that says nothing stays", []step{{"", 5 * after, false}}},
		{"no command after the first prompt", []step{{"D", after - time.Second, false}, {"", time.Second, true}}},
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

// TestTemporaryShell plays a shell with a command that runs longer than the
// quiet time: a temporary one stays until the command finished and ends after
// that, and a normal one stays.
func TestTemporaryShell(t *testing.T) {
	quiet := quietTime
	quietTime = 400 * time.Millisecond
	t.Cleanup(func() { quietTime = quiet })

	const command = 1200 * time.Millisecond
	script := `printf '\033]133;C\007'; sleep 1.2; printf '\033]133;D;0\007'; sleep 60`
	h := New(Options{
		Programs: map[session.Kind]Program{session.KindShell: {Argv: []string{"sh", "-c", script}}},
		Env:      os.Environ(),
	})
	t.Cleanup(h.Shutdown)
	start := time.Now()
	create := func(temporary bool) string {
		info, err := h.Create(session.Spec{Kind: session.KindShell, Dir: t.TempDir(), Temporary: temporary})
		if err != nil {
			t.Fatal(err)
		}
		return info.ID
	}
	normal, temporary := create(false), create(true)
	lives := func(id string) bool {
		return slices.ContainsFunc(h.List(), func(i session.Info) bool { return i.ID == id })
	}
	for lives(temporary) {
		if time.Since(start) > 8*time.Second {
			t.Fatal("the temporary shell did not end")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if took := time.Since(start); took < command+quietTime {
		t.Errorf("the temporary shell ended after %v, before its command finished and was quiet for %v", took, quietTime)
	}
	if !lives(normal) {
		t.Error("the normal shell ended too")
	}
}

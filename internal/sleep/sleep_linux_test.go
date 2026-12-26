package sleep

import (
	"bytes"
	"context"
	"log"
	"os"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"

	"github.com/stevetosak/booster/internal/bustest"
)

// sleeper is a Hold on a stand-in for logind.
type sleeper struct {
	news chan bool
	ran  chan time.Duration // the limit of each work
}

func newSleeper(t *testing.T, bus *bustest.Bus, takes time.Duration) *sleeper {
	t.Helper()
	s := &sleeper{news: make(chan bool), ran: make(chan time.Duration, 8)}
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		hold(ctx, newLogind(func() (*dbus.Conn, error) { return bus.Dial(inOrder()) }), s.news, func(want bool) bool { return want },
			func(limit time.Duration) { s.ran <- limit; time.Sleep(takes) })
	}()
	t.Cleanup(func() { stop(); <-done })
	return s
}

func eventually(t *testing.T, what string, so func() bool) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); !so(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("not in 10 s: %s", what)
		}
	}
}

func holds(t *testing.T, l *bustest.Logind, what string) {
	t.Helper()
	eventually(t, what, func() bool { return l.Held() == 1 })
}

func TestLogindWaitsForTheWork(t *testing.T) {
	t.Parallel()
	bus := bustest.Start(t)
	logind := bus.Logind(t, 5*time.Second)
	const takes = 300 * time.Millisecond
	s := newSleeper(t, bus, takes)
	s.news <- true
	for n := 1; n <= 3; n++ {
		holds(t, logind, "the inhibitor is taken")
		if waited := logind.Sleep(); waited < takes || waited > 3*time.Second {
			t.Errorf("the sleep waited %v for work of %v", waited, takes)
		}
		if limit := <-s.ran; limit != 4*time.Second {
			t.Errorf("the work got %v of logind's 5 s, want 4 s", limit)
		}
		s.news <- true
		if logind.Held() != 0 {
			t.Error("an inhibitor is held in the sleep")
		}
		logind.Wake()
	}
	holds(t, logind, "the inhibitor after the last wake")
	if got := logind.Taken(); len(got) != 4 || got[0] != "sleep booster delay" {
		t.Errorf("the inhibitors: %q", got)
	}
	s.news <- false
	eventually(t, "none is held with nothing to do", func() bool { return logind.Held() == 0 })
}

// TestAWorkThatHangs: the sleep goes on before logind's time is over.
func TestAWorkThatHangs(t *testing.T) {
	t.Parallel()
	bus := bustest.Start(t)
	logind := bus.Logind(t, 2*time.Second)
	s := newSleeper(t, bus, 5*time.Second)
	s.news <- true
	holds(t, logind, "the inhibitor is taken")
	if waited := logind.Sleep(); waited < time.Second || waited >= 2*time.Second || logind.Held() != 0 {
		t.Errorf("the sleep waited %v with %d still held, want less than logind's 2 s", waited, logind.Held())
	}
}

// TestNoLogind: the log says it once, and a logind that comes later is used.
func TestNoLogind(t *testing.T) {
	var said lines
	log.SetOutput(&said)
	defer log.SetOutput(os.Stderr)
	bus := bustest.Start(t)
	s := newSleeper(t, bus, 0)
	for range 3 {
		s.news <- true
	}
	logind := bus.Logind(t, 5*time.Second)
	logind.Refuse(true)
	for range 3 {
		s.news <- true
	}
	logind.Refuse(false)
	s.news <- true
	holds(t, logind, "the inhibitor of a logind that came later")
	if got := strings.Count(said.String(), "does not wait"); got != 2 { // no service, then no permission
		t.Errorf("%d lines, want one for each reason:\n%s", got, said.String())
	}
}

func TestNoBus(t *testing.T) {
	l := newLogind(func() (*dbus.Conn, error) { return dbus.Connect("unix:path=/nowhere") })
	if _, err := l.take(); err == nil || !strings.Contains(err.Error(), "the system bus") {
		t.Errorf("with no bus: %v", err)
	}
	l.free()
}

// TestABusThatEnds: nothing is held any more, and nothing hangs.
func TestABusThatEnds(t *testing.T) {
	t.Parallel()
	bus := bustest.Start(t)
	logind := bus.Logind(t, 5*time.Second)
	l := newLogind(func() (*dbus.Conn, error) { return bus.Dial(inOrder()) })
	if _, err := l.take(); err != nil {
		t.Fatal(err)
	}
	if logind.Held() != 1 {
		t.Fatal("nothing is held")
	}
	bus.Stop()
	select {
	case s := <-l.signs():
		if s != lost {
			t.Errorf("it says %v, want lost", s)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("no word of the end")
	}
	if _, err := l.take(); err == nil {
		t.Error("taken with no bus")
	}
}

// TestNoChildHoldsTheSleep: a program that the core starts must not get the inhibitor,
// which it would keep for as long as it runs.
func TestNoChildHoldsTheSleep(t *testing.T) {
	t.Parallel()
	bus := bustest.Start(t)
	bus.Logind(t, 5*time.Second)
	l := newLogind(func() (*dbus.Conn, error) { return bus.Dial(inOrder()) })
	if _, err := l.take(); err != nil {
		t.Fatal(err)
	}
	defer l.free()
	flags, _, errno := syscall.Syscall(syscall.SYS_FCNTL, l.lock.Fd(), syscall.F_GETFD, 0)
	if errno != 0 || flags&syscall.FD_CLOEXEC == 0 {
		t.Errorf("the flags of the inhibitor are %x (%v), want close-on-exec", flags, errno)
	}
}

// lines is a log that a test reads while others write.
type lines struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lines) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lines) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

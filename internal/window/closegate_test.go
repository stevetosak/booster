package window

import (
	"sync/atomic"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// gate is a close gate whose window records what it was told.
type gate struct {
	*closeGate
	asks   atomic.Int32
	closed chan struct{}
}

func newGate(limit time.Duration) *gate {
	g := &gate{closed: make(chan struct{}, 2)}
	g.closeGate = newCloseGate(func() { g.asks.Add(1) }, func() { g.closed <- struct{}{} }, limit)
	return g
}

// closeWindow runs the hook on a close of the window, and says whether the close went through.
func (g *gate) closeWindow() bool {
	e := application.NewWindowEvent()
	g.closing(e)
	return !e.IsCancelled()
}

func (g *gate) waitClosed(t *testing.T, within time.Duration) {
	t.Helper()
	select {
	case <-g.closed:
	case <-time.After(within):
		t.Fatalf("the window did not close within %v", within)
	}
}

func TestCloseWaitsForThePageToSave(t *testing.T) {
	g := newGate(time.Minute)
	if g.closeWindow() {
		t.Fatal("the first close went through before the page saved")
	}
	if g.asks.Load() != 1 {
		t.Fatalf("the page was asked %d times, want 1", g.asks.Load())
	}
	select {
	case <-g.closed:
		t.Fatal("the window closed before the page answered")
	case <-time.After(20 * time.Millisecond):
	}
	g.saved()
	g.waitClosed(t, time.Second)
	if !g.closeWindow() {
		t.Fatal("the gate's own close was held")
	}
}

func TestCloseGoesOnAfterTheLimit(t *testing.T) {
	g := newGate(30 * time.Millisecond)
	g.closeWindow()
	g.waitClosed(t, time.Second)
}

func TestCloseWhileThePageSavesAsksOnce(t *testing.T) {
	g := newGate(time.Minute)
	g.closeWindow()
	if g.closeWindow() {
		t.Fatal("a second close went through while the page saved")
	}
	if g.asks.Load() != 1 {
		t.Fatalf("the page was asked %d times, want 1", g.asks.Load())
	}
	g.saved()
	g.saved() // a late second answer is harmless
	g.waitClosed(t, time.Second)
	select {
	case <-g.closed:
		t.Fatal("the window was closed twice")
	case <-time.After(20 * time.Millisecond):
	}
}

// TestQuitWaitsForThePageToSave: a quit serves the main thread until the page
// answers, and a close that comes after it goes through.
func TestQuitWaitsForThePageToSave(t *testing.T) {
	g := newGate(time.Minute)
	turns := 0
	g.quitting(func() {
		if turns++; turns == 3 {
			g.saved()
		}
	})
	if turns != 3 || g.asks.Load() != 1 {
		t.Errorf("%d turns and %d asks, want 3 and 1", turns, g.asks.Load())
	}
	if !g.closeWindow() {
		t.Error("the close after the quit was held")
	}
	g.quitting(func() { t.Error("a second quit waited") })
}

func TestQuitGoesOnAfterTheLimit(t *testing.T) {
	g := newGate(20 * time.Millisecond)
	g.quitting(func() { time.Sleep(time.Millisecond) })
	if !g.closeWindow() {
		t.Error("the close after the quit was held")
	}
}

// TestQuitWhileTheWindowCloses: the page is asked once, and its one answer lets
// both go on.
func TestQuitWhileTheWindowCloses(t *testing.T) {
	g := newGate(time.Minute)
	if g.closeWindow() {
		t.Fatal("the first close went through before the page saved")
	}
	g.quitting(g.saved)
	if g.asks.Load() != 1 {
		t.Errorf("the page was asked %d times, want 1", g.asks.Load())
	}
	g.waitClosed(t, time.Second)
}

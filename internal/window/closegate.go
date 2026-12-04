package window

import (
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// closeGate holds the window's close until the page has saved the files
// with edits, or until the limit: a page that hangs or lost its core does
// not keep the window open.
type closeGate struct {
	// ask asks the page to save; the page answers through saved.
	ask func()
	// close closes the window, which runs the gate's hook again.
	close func()
	limit time.Duration

	asked  atomic.Bool
	open   atomic.Bool
	answer sync.Once
	done   chan struct{}
}

func newCloseGate(ask, close func(), limit time.Duration) *closeGate {
	return &closeGate{ask: ask, close: close, limit: limit, done: make(chan struct{})}
}

// closing is the window's close hook. It holds the first close and asks the
// page to save; a close while the page saves is held too. The close the gate
// makes goes through.
func (g *closeGate) closing(e *application.WindowEvent) {
	if g.open.Load() {
		return
	}
	e.Cancel()
	if !g.asked.CompareAndSwap(false, true) {
		return
	}
	g.ask()
	go func() {
		select {
		case <-g.done:
		case <-time.After(g.limit):
		}
		g.open.Store(true)
		g.close()
	}()
}

// saved is the page's answer: its saves ended.
func (g *closeGate) saved() {
	g.answer.Do(func() { close(g.done) })
}

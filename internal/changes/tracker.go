package changes

import (
	"reflect"
	"sync"
)

// Tracker keeps the changes of the checkouts that the windows show and tells
// each window when they change. It reads a checkout only when asked: when a
// window starts to show it, and on Refresh. The reads of one checkout run one
// at a time; one asked for while another runs starts when that one ends.
type Tracker struct {
	read func(dir string) (Changes, error)

	mu      sync.Mutex
	entries map[string]*entry // by checkout, while a window shows it
}

type entry struct {
	views   map[*View]struct{}
	last    *Changes // nil until the first read ends
	running bool
	again   bool
}

// NewTracker makes a tracker that reads a checkout's changes with read.
func NewTracker(read func(dir string) (Changes, error)) *Tracker {
	return &Tracker{read: read, entries: map[string]*entry{}}
}

// Refresh reads a checkout's changes again, when a window shows it.
func (t *Tracker) Refresh(dir string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if e := t.entries[dir]; e != nil {
		t.start(dir, e)
	}
}

// start reads a checkout, or reads it once more after the read that runs. The
// caller holds t.mu.
func (t *Tracker) start(dir string, e *entry) {
	if e.running {
		e.again = true
		return
	}
	e.running = true
	go t.run(dir, e)
}

func (t *Tracker) run(dir string, e *entry) {
	for {
		c, err := t.read(dir)
		if err != nil {
			c = Changes{Dir: dir, Files: []File{}, Error: err.Error()}
		}
		t.mu.Lock()
		if t.entries[dir] != e { // no window shows it any more
			t.mu.Unlock()
			return
		}
		if e.last == nil || !reflect.DeepEqual(*e.last, c) {
			e.last = &c
			for v := range e.views {
				v.poke()
			}
		}
		if !e.again {
			e.running = false
			t.mu.Unlock()
			return
		}
		e.again = false
		t.mu.Unlock()
	}
}

// View is one window's look at the changes of one checkout at a time.
type View struct {
	t     *Tracker
	ready chan struct{}
	dir   string // guarded by t.mu
}

// View makes a view that shows no checkout.
func (t *Tracker) View() *View {
	return &View{t: t, ready: make(chan struct{}, 1)}
}

// Show makes the view show a checkout ("" for none) and reads its changes
// again, also when the view shows it already.
func (v *View) Show(dir string) {
	t := v.t
	t.mu.Lock()
	defer t.mu.Unlock()
	if dir != v.dir {
		v.leave()
		v.dir = dir
		select { // a change of the last checkout is no change of this one
		case <-v.ready:
		default:
		}
		if dir != "" {
			e := t.entries[dir]
			if e == nil {
				e = &entry{views: map[*View]struct{}{}}
				t.entries[dir] = e
			}
			e.views[v] = struct{}{}
			if e.last != nil {
				v.poke()
			}
		}
	}
	if dir != "" {
		t.start(dir, t.entries[dir])
	}
}

// leave stops showing the view's checkout; the tracker forgets a checkout no
// view shows. The caller holds t.mu.
func (v *View) leave() {
	e := v.t.entries[v.dir]
	if e == nil {
		return
	}
	delete(e.views, v)
	if len(e.views) == 0 {
		delete(v.t.entries, v.dir)
	}
}

// Ready gets a value when the shown checkout's changes changed.
func (v *View) Ready() <-chan struct{} { return v.ready }

// Take gives the last changes of the shown checkout; false before the first
// read of it ended.
func (v *View) Take() (Changes, bool) {
	v.t.mu.Lock()
	defer v.t.mu.Unlock()
	e := v.t.entries[v.dir]
	if e == nil || e.last == nil {
		return Changes{}, false
	}
	return *e.last, true
}

// Close stops the view.
func (v *View) Close() { v.Show("") }

func (v *View) poke() {
	select {
	case v.ready <- struct{}{}:
	default: // one waits already
	}
}

// Package watch tells when files of a folder change: once the events of a
// save settle, since an editor writes, renames and changes the mode of a file
// in a burst.
package watch

import (
	"path/filepath"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

// Settle is how long a Folder gathers the events of one save.
const Settle = 150 * time.Millisecond

// Folder watches one folder and calls changed once the events of the files
// that match settle. It calls changed again after lost events, to be sure.
type Folder struct {
	w     *fsnotify.Watcher
	match func(name string) bool
	fn    func()

	mu     sync.Mutex
	timer  *time.Timer
	closed bool
}

// New watches dir. match takes a file's base name; changed runs on its own
// goroutine, never twice at once.
func New(dir string, match func(name string) bool, changed func()) (*Folder, error) {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	if err := w.Add(dir); err != nil { // the folder: a save renames a new file over the old one
		_ = w.Close()
		return nil, err
	}
	f := &Folder{w: w, match: match, fn: changed}
	go f.run()
	return f, nil
}

// Close ends the watch; a call of changed that waits to settle does not come.
func (f *Folder) Close() {
	_ = f.w.Close()
	f.mu.Lock()
	defer f.mu.Unlock()
	f.closed = true
	if f.timer != nil {
		f.timer.Stop()
	}
}

func (f *Folder) run() {
	for {
		select {
		case e, ok := <-f.w.Events:
			if !ok {
				return
			}
			if f.match(filepath.Base(e.Name)) {
				f.soon()
			}
		case _, ok := <-f.w.Errors:
			if !ok {
				return
			}
			f.soon()
		}
	}
}

// soon calls changed once the events settle.
func (f *Folder) soon() {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.timer != nil || f.closed {
		return
	}
	f.timer = time.AfterFunc(Settle, func() {
		f.mu.Lock()
		f.timer = nil
		closed := f.closed
		f.mu.Unlock()
		if !closed {
			f.fn()
		}
	})
}

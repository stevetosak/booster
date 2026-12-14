package watch

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

// Folders watches several folders, which may come and go, and calls changed once
// the events of the files that match settle. It may miss a change, so its caller
// also looks by the clock: a system has room for only so many watches.
type Folders struct {
	w     *fsnotify.Watcher
	match func(name string) bool
	fn    func()

	mu     sync.Mutex
	want   map[string]bool
	has    map[string]bool // the folders of want, and the nearest above those that are not there
	timer  *time.Timer
	closed bool
}

// NewFolders watches no folder until Set. match takes a file's base name; changed
// runs on a goroutine of its own. With an error the Folders watches nothing, and
// its methods still work.
func NewFolders(match func(name string) bool, changed func()) (*Folders, error) {
	f := &Folders{match: match, fn: changed, want: map[string]bool{}, has: map[string]bool{}}
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return f, err
	}
	f.w = w
	go f.run()
	return f, nil
}

// Set says which folders to watch from now on. It is called again after each
// change, since a folder may have come or gone with that.
func (f *Folders) Set(dirs []string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.w == nil || f.closed {
		return
	}
	f.want = map[string]bool{}
	next := map[string]bool{}
	for _, dir := range dirs {
		f.want[filepath.Clean(dir)] = true
		next[existing(filepath.Clean(dir))] = true
	}
	for dir := range f.has {
		if !next[dir] {
			_ = f.w.Remove(dir) // it may be gone
			delete(f.has, dir)
		}
	}
	for dir := range next {
		// Also one that is watched: another folder may have come under the name.
		if tooMany(dir) || f.w.Add(dir) != nil {
			delete(f.has, dir)
			continue
		}
		f.has[dir] = true
	}
}

// existing is the folder, or the nearest one above it that is there.
func existing(dir string) string {
	for {
		if info, err := os.Stat(dir); err == nil && info.IsDir() {
			return dir
		}
		up := filepath.Dir(dir)
		if up == dir {
			return dir
		}
		dir = up
	}
}

// Close ends the watch.
func (f *Folders) Close() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.closed = true
	if f.timer != nil {
		f.timer.Stop()
	}
	if f.w != nil {
		_ = f.w.Close()
	}
}

func (f *Folders) run() {
	for {
		select {
		case e, ok := <-f.w.Events:
			if !ok {
				return
			}
			if f.concerns(e) {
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

// concerns says that an event is of a file in a folder that is wanted, or of a
// folder on the way to one.
func (f *Folders) concerns(e fsnotify.Event) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.want[filepath.Dir(e.Name)] && f.match(filepath.Base(e.Name)) {
		return true
	}
	for dir := range f.want {
		if dir == e.Name || strings.HasPrefix(dir, e.Name+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

func (f *Folders) soon() {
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

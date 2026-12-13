package files

import (
	"errors"
	"log"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

// settle is how long a watch gathers changes before it reports them: an agent
// writes several files in one step, and a save is a burst of events.
const settle = 150 * time.Millisecond

// Changes are what changed in a checkout's watched folders since the last
// report: the paths of the entries that were made, written, removed or
// renamed, or All when events were lost and anything may have changed.
type Changes struct {
	Dir   string   `json:"dir"`
	Paths []string `json:"paths,omitempty"`
	All   bool     `json:"all,omitempty"`
}

// Watch reports the changes in the folders that one window shows: the open
// folders of its Files tree and the folders of its open files. inotify and
// kqueue watch one folder at a time, so it watches exactly those, as far as the
// system can (watchCost): a folder past the budget is shown and not followed.
type Watch struct {
	w     *fsnotify.Watcher
	ready chan struct{}

	mu      sync.Mutex
	dir     Checkout
	folders map[string]watched // by the real absolute folder
	budget  int                // what the watched folders may cost together
	costly  map[string]bool    // the folders that were past it, which the log has named
	pending map[string]bool
	all     bool
	timer   *time.Timer
}

// watched is a folder that is watched: its path in the checkout, and its cost.
type watched struct {
	rel  string
	cost int
}

// NewWatch starts a watch of no folders.
func NewWatch() (*Watch, error) {
	fw, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	w := &Watch{w: fw, ready: make(chan struct{}, 1), folders: map[string]watched{}, budget: watchBudget(), costly: map[string]bool{}, pending: map[string]bool{}}
	go w.run()
	return w, nil
}

// Ready gets a value when changes wait to be taken.
func (w *Watch) Ready() <-chan struct{} { return w.ready }

// Take gives the changes that wait, and forgets them.
func (w *Watch) Take() Changes {
	w.mu.Lock()
	defer w.mu.Unlock()
	c := Changes{Dir: string(w.dir), All: w.all}
	if !w.all {
		for p := range w.pending {
			c.Paths = append(c.Paths, p)
		}
		slices.Sort(c.Paths)
	}
	w.pending, w.all = map[string]bool{}, false
	return c
}

// Set makes the watch watch these folders of a checkout ("" for its top)
// and no others; a folder that is gone or not inside the checkout is left
// out. A new checkout drops the changes of the old one.
func (w *Watch) Set(c Checkout, folders []string) {
	want := map[string]string{}
	for _, f := range folders {
		if abs, rel, ok := c.folder(f); ok {
			want[abs] = rel
		}
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if c != w.dir {
		w.pending, w.all, w.dir = map[string]bool{}, false, c
	}
	for abs := range w.folders {
		if _, ok := want[abs]; !ok {
			_ = w.w.Remove(abs)
			delete(w.folders, abs)
		}
	}
	used := 0
	for _, f := range w.folders {
		used += f.cost
	}
	for abs, rel := range want {
		if f, ok := w.folders[abs]; ok {
			w.folders[abs] = watched{rel, f.cost}
			continue
		}
		cost := watchCost(abs)
		if used+cost > w.budget {
			if !w.costly[abs] {
				w.costly[abs] = true
				log.Printf("files: the changes in %s do not show by themselves: its watch takes %d open files, and %d of %d are in use", abs, cost, used, w.budget)
			}
			continue
		}
		if w.w.Add(abs) == nil {
			w.folders[abs] = watched{rel, cost}
			used += cost
		}
	}
}

// Close ends the watch.
func (w *Watch) Close() { _ = w.w.Close() }

func (w *Watch) run() {
	for {
		select {
		case e, ok := <-w.w.Events:
			if !ok {
				return
			}
			if e.Op == fsnotify.Chmod {
				continue
			}
			w.note(e.Name, false)
		case err, ok := <-w.w.Errors:
			if !ok {
				return
			}
			if errors.Is(err, fsnotify.ErrEventOverflow) {
				w.note("", true)
			}
		}
	}
}

// note keeps a changed path and reports the changes once they settle.
func (w *Watch) note(name string, all bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if all {
		w.all = true
	} else if folder, ok := w.folders[filepath.Dir(name)]; ok {
		w.pending[path.Join(folder.rel, filepath.Base(name))] = true
	} else {
		return // the folder was let go meanwhile
	}
	if w.timer == nil {
		w.timer = time.AfterFunc(settle, func() {
			w.mu.Lock()
			w.timer = nil
			w.mu.Unlock()
			select {
			case w.ready <- struct{}{}:
			default:
			}
		})
	}
}

// folder is a folder of the checkout by its real absolute path and by its
// path in the checkout ("" for the top), when it is one and lies inside it.
func (c Checkout) folder(name string) (abs, rel string, ok bool) {
	rel, err := clean(name, true)
	if err != nil {
		return "", "", false
	}
	root, err := os.OpenRoot(string(c))
	if err != nil {
		return "", "", false
	}
	defer root.Close()
	if fi, err := root.Stat(rel); err != nil || !fi.IsDir() {
		return "", "", false // os.Root follows links only inside the checkout
	}
	abs, err = filepath.EvalSymlinks(filepath.Join(string(c), rel))
	if err != nil {
		return "", "", false
	}
	if rel == "." {
		rel = ""
	}
	return abs, rel, true
}

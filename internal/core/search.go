package core

import (
	"cmp"
	"errors"
	"log"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/changes"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/recent"
	"github.com/stevetosak/booster/internal/search"
	"github.com/stevetosak/booster/internal/session"
)

// The window's overlays: Search Everywhere's files, find in files, Recent with
// its Changed view, and New session's folders.

// maxHits is the most lines that find in files gives.
const maxHits = 1000

// maxChanged is the most files of the Changed view.
const maxChanged = 100

// readsAtOnce is how many checkouts the Changed view reads at one time.
const readsAtOnce = 4

// recentFile is a file that the code room shows.
type recentFile struct {
	Project string `json:"project"`
	Dir     string `json:"dir"`
	Path    string `json:"path"`
}

// changedFile is a changed file of a checkout with a session, and when it last
// changed on disk.
type changedFile struct {
	Project string `json:"project"`
	Dir     string `json:"dir"`
	Branch  string `json:"branch,omitempty"`
	changes.File
	At time.Time `json:"at"`
}

// folder is a folder that New session offers, and the Project it is in.
type folder struct {
	search.Folder
	Project string `json:"project,omitempty"`
}

func (s *Server) searchRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/projects/{name}/paths", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		paths, err := search.Paths(r.Context(), string(c))
		s.replyFiles(w, err, paths)
	})
	mux.HandleFunc("GET /api/projects/{name}/find", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		q := r.URL.Query()
		on := func(k string) bool { return q.Get(k) == "1" }
		found, err := search.Find(r.Context(), string(c), search.Query{Text: q.Get("text"), Case: on("case"), Word: on("word"), Regex: on("regex"), Mask: q.Get("mask")}, maxHits)
		if errors.Is(err, search.ErrQuery) {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		s.replyFiles(w, err, found)
	})
	mux.HandleFunc("GET /api/recent", func(w http.ResponseWriter, r *http.Request) {
		l := s.recent.List()
		live := s.backend.List()
		l.Sessions = slices.DeleteFunc(l.Sessions, func(e recent.Session) bool {
			return !slices.ContainsFunc(live, func(i session.Info) bool { return i.ID == e.ID })
		})
		s.reply(w, nil, l)
	})
	mux.HandleFunc("POST /api/recent/files", func(w http.ResponseWriter, r *http.Request) {
		var f recentFile
		if !decode(w, r, &f) {
			return
		}
		err := s.recent.File(f.Project, f.Dir, f.Path)
		if errors.Is(err, recent.ErrInvalid) {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		s.reply(w, err, nil)
	})
	mux.HandleFunc("GET /api/changed", func(w http.ResponseWriter, r *http.Request) {
		o, err := s.projects.Overview()
		if err != nil {
			s.reply(w, err, nil)
			return
		}
		s.reply(w, nil, changedIn(o.Projects, s.backend.List()))
	})
	mux.HandleFunc("GET /api/folders", func(w http.ResponseWriter, r *http.Request) {
		found, err := search.Folders(r.URL.Query().Get("prefix"))
		if errors.Is(err, search.ErrNotAbsolute) {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if err != nil { // a parent that is not there yet, or not readable: nothing to offer
			s.reply(w, nil, []folder{})
			return
		}
		o, err := s.projects.Overview()
		out := make([]folder, 0, len(found))
		for _, f := range found {
			e := folder{Folder: f}
			if err == nil {
				if i, _ := project.Locate(f.Dir, o.Projects); i >= 0 {
					e.Project = o.Projects[i].Name
				}
			}
			out = append(out, e)
		}
		s.reply(w, nil, out)
	})
}

// changedIn gives the changed files of each checkout that has a session, the
// last changed first.
func changedIn(projects []project.Detail, sessions []session.Info) []changedFile {
	type place struct{ project, dir, branch string }
	var places []place
	for _, ses := range sessions {
		if i, j := project.Locate(ses.Dir, projects); i >= 0 {
			wt := projects[i].Worktrees[j]
			p := place{projects[i].Name, wt.Dir, wt.Branch}
			if !slices.Contains(places, p) {
				places = append(places, p)
			}
		}
	}
	var (
		mu   sync.Mutex
		out  = []changedFile{}
		wg   sync.WaitGroup
		gate = make(chan struct{}, readsAtOnce)
	)
	for _, p := range places {
		wg.Go(func() {
			gate <- struct{}{}
			defer func() { <-gate }()
			c, err := changes.Read(p.dir)
			if err != nil {
				log.Printf("changed: %s: %v", p.dir, err)
				return
			}
			files := make([]changedFile, 0, len(c.Files))
			for _, f := range c.Files {
				files = append(files, changedFile{Project: p.project, Dir: p.dir, Branch: p.branch, File: f, At: changes.LastChange(p.dir, f)})
			}
			mu.Lock()
			defer mu.Unlock()
			out = append(out, files...)
		})
	}
	wg.Wait()
	slices.SortFunc(out, func(a, b changedFile) int {
		return cmp.Or(b.At.Compare(a.At), strings.Compare(a.Dir, b.Dir), strings.Compare(a.Path, b.Path))
	})
	return out[:min(len(out), maxChanged)]
}

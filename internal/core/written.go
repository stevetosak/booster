package core

import (
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/realpath"
	"github.com/stevetosak/booster/internal/session"
)

// writtenHere is what the live agents wrote in a checkout, wherever each of
// them runs. A path is relative to the checkout, with slashes, and a file that
// is not there any more is left out.
type writtenHere struct {
	Last string `json:"last,omitempty"` // the file written last; none when there is none
	// Sessions are the sessions that wrote here, the first started first.
	Sessions []sessionWrites `json:"sessions"`
}

// sessionWrites are the files of one session, the first written first.
type sessionWrites struct {
	Session string   `json:"session"`
	Files   []string `json:"files"`
}

func (s *Server) writtenRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/projects/{name}/written", func(w http.ResponseWriter, r *http.Request) {
		p, err := s.projects.Get(r.PathValue("name"))
		if err != nil {
			s.reply(w, err, nil)
			return
		}
		c, err := checkoutIn(p, r.URL.Query().Get("dir"))
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		s.reply(w, nil, writtenIn(c, p, s.backend.List(), func(id string) []agentwork.File {
			written, _ := s.backend.Files(id) // a session that just ended wrote nothing
			return written
		}))
	})
}

// writtenIn gathers the files that sessions wrote in the checkout c of p.
func writtenIn(c files.Checkout, p project.Detail, sessions []session.Info, filesOf func(id string) []agentwork.File) writtenHere {
	here := writtenHere{Sessions: []sessionWrites{}}
	// Many files lie in few folders, and Locate asks the disk for each.
	folders := map[string]string{}
	pathIn := func(path string) string {
		dir := filepath.Dir(path)
		rel, known := folders[dir]
		if !known {
			rel = folderIn(c, p, dir)
			folders[dir] = rel
		}
		if rel == "" {
			return ""
		}
		return filepath.ToSlash(filepath.Join(rel, filepath.Base(path)))
	}
	var last time.Time
	for _, info := range sessions {
		w := sessionWrites{Session: info.ID}
		for _, f := range filesOf(info.ID) {
			path := pathIn(f.Path)
			if path == "" {
				continue
			}
			if _, err := os.Lstat(f.Path); err != nil {
				continue
			}
			w.Files = append(w.Files, path)
			if f.Last.After(last) {
				here.Last, last = path, f.Last
			}
		}
		if len(w.Files) > 0 {
			here.Sessions = append(here.Sessions, w)
		}
	}
	return here
}

// folderIn is a folder's path in the checkout c of p, "." for the checkout
// itself; "" for one outside it, or in another checkout that lies inside it.
func folderIn(c files.Checkout, p project.Detail, dir string) string {
	dir = realpath.Or(dir) // git names a checkout by its real path
	i, j := project.Locate(dir, []project.Detail{p})
	if i < 0 || p.Worktrees[j].Dir != string(c) {
		return ""
	}
	rel, err := filepath.Rel(string(c), dir)
	if err != nil {
		return ""
	}
	return rel
}

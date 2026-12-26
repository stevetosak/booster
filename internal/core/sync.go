package core

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/memsync"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

type (
	// shownRequest names the block that a window has before the Operator.
	shownRequest struct {
		Kind  string    `json:"kind"`
		Since time.Time `json:"since"`
	}
	joinRequest struct {
		Size session.Size `json:"size"`
	}
)

// joiner is the session that joins the two texts of a block with the Operator.
type joiner struct {
	mu      sync.Mutex
	since   time.Time
	session string
}

func (s *Server) syncRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/sync", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, s.syncs.View()) })
	// Only the Operator's window can say it: they get no other word of the block then.
	mux.HandleFunc("POST /api/sync/shown", s.operatorOnly(func(w http.ResponseWriter, r *http.Request) {
		var req shownRequest
		if decode(w, r, &req) {
			s.syncs.Shown(req.Kind, req.Since)
			s.reply(w, nil, nil)
		}
	}))
	mux.HandleFunc("POST /api/sync/join", s.operatorOnly(func(w http.ResponseWriter, r *http.Request) {
		var req joinRequest
		if decode(w, r, &req) {
			info, err := s.join(req.Size)
			s.reply(w, err, info)
		}
	}))
}

// join starts the agent that joins the two texts which block the sync, or gives the one
// that does it already.
func (s *Server) join(size session.Size) (session.Info, error) {
	b := s.syncs.View().Block
	if b == nil || b.Kind != kalfa.BlockMerge {
		return session.Info{}, fmt.Errorf("%w: no two texts wait to be joined any more", project.ErrConflict)
	}
	s.joins.mu.Lock()
	defer s.joins.mu.Unlock()
	if s.joins.since.Equal(b.Since) {
		live := s.backend.List()
		if i := slices.IndexFunc(live, func(i session.Info) bool { return i.ID == s.joins.session }); i >= 0 {
			return live[i], nil
		}
	}
	dir, err := s.folderOf(b.Files)
	if err != nil {
		return session.Info{}, err
	}
	info, err := s.backend.Create(session.Spec{Kind: session.KindClaude, Dir: dir, Size: size, Prompt: joinPrompt(b)})
	if err == nil {
		s.joins.since, s.joins.session = b.Since, info.ID
	}
	return info, err
}

// folderOf is where an agent works on files of kalfa's memory: in the first Project that
// one of them is about. kalfa finds the files from any folder, so for those of no Project
// here each one will do.
func (s *Server) folderOf(files []string) (string, error) {
	all, err := s.projects.Overview()
	if err != nil {
		return "", err
	}
	if len(all.Projects) == 0 {
		return "", fmt.Errorf("%w: an agent needs a Project to work in", project.ErrConflict)
	}
	for _, p := range all.Projects {
		if slices.ContainsFunc(files, p.HasMemory) {
			return p.Dir, nil
		}
	}
	return all.Projects[0].Dir, nil
}

func joinPrompt(b *memsync.Block) string {
	return "Two of my machines changed the same text in kalfa's memory, so its sync stands still. The files: " + strings.Join(b.Files, ", ") + ".\n\n" +
		"Run `kalfa sync now`: it shows both texts and says what to do. For each place where they differ, show me both and ask me which words stay; do not choose for me. " +
		"Write the file with what I choose, and run `kalfa sync now` again, until it says that this machine is in step. Change nothing else."
}

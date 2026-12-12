package core

import (
	"net/http"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/changes"
)

// A window names the checkout whose changes it shows (a "changes" message);
// the core sends them at once and again at each change. The core reads them
// again when the window asks (the same message), after a save through the
// API, when the window's watch reports a change in the checkout, when an
// agent in it ends its turn, and every few seconds while one works there: an
// agent writes in folders that no window watches.
type changesMessage struct {
	Type string `json:"type"` // "changes"
	changes.Changes
}

// busyEvery is how often the changes of a checkout in which an agent works
// are read again, by default.
const busyEvery = 3 * time.Second

// baseText is a file's text at the base of a checkout's changes.
type baseText struct {
	Text string `json:"text"`
}

func (s *Server) changeRoutes(mux *http.ServeMux) {
	// One read of a checkout's changes, for what shows them once: a window's
	// "changes" message names the checkout it follows.
	mux.HandleFunc("GET /api/projects/{name}/changes", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		read, err := changes.Read(string(c))
		s.replyFiles(w, err, read)
	})
	mux.HandleFunc("GET /api/projects/{name}/base", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		q := r.URL.Query()
		text, err := changes.BaseText(string(c), q.Get("base"), q.Get("path"))
		s.replyFiles(w, err, baseText{text})
	})
}

// followAgents reads a checkout's changes again when an agent in it ends its
// turn, and every s.busyEvery while one works there. The tracker reads only
// the checkouts that a window shows.
func (s *Server) followAgents() {
	views, stop := s.feed.Subscribe()
	defer stop()
	tick := time.NewTicker(s.busyEvery)
	defer tick.Stop()
	working := map[string]string{} // a working agent's session → its checkout
	for {
		select {
		case <-s.stopping:
			return
		case v := <-views:
			now := map[string]string{}
			for _, ses := range v.Sessions {
				if ses.Worktree != "" && ses.Status != nil && ses.Status.State == agentstate.Working {
					now[ses.ID] = ses.Worktree
				}
			}
			for id, dir := range working {
				if _, still := now[id]; !still {
					s.changes.Refresh(dir)
				}
			}
			working = now
		case <-tick.C:
			dirs := map[string]bool{} // two agents in one checkout make one read
			for _, dir := range working {
				dirs[dir] = true
			}
			for dir := range dirs {
				s.changes.Refresh(dir)
			}
		}
	}
}

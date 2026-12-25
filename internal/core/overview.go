package core

import (
	"net/http"

	"github.com/stevetosak/booster/internal/session"
)

// openRequest is what a window asks for when the Operator opens an Agent.
type openRequest struct {
	Size session.Size `json:"size"` // of the terminal of a main session that starts
}

// The Overview's API. `refresh=1` reads every Project again, whatever the age
// of what the core has.
func (s *Server) overviewRoutes(mux *http.ServeMux) {
	view := func(w http.ResponseWriter, r *http.Request) {
		v, err := s.overview.View(r.Context(), r.URL.Query().Get("refresh") == "1")
		s.reply(w, err, v)
	}
	mux.HandleFunc("GET /api/overview", view)
	// The name from before, which the page of an older booster asks for.
	mux.HandleFunc("GET /api/board", view)
	// The Agents tree, from the same reads of kalfa as the Overview; `past=1`
	// asks for the last past sessions of each Agent too. `known=1` waits for no
	// read: it answers by the last one, and null before the first.
	mux.HandleFunc("GET /api/agents", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		past := q.Get("past") == "1"
		if q.Get("known") == "1" {
			s.reply(w, nil, s.overview.KnownTree(past))
			return
		}
		v, err := s.overview.Tree(r.Context(), q.Get("refresh") == "1", past)
		s.reply(w, err, v)
	})
	// The main session of an Agent that the Operator opens: the one that lives,
	// else a new one.
	mux.HandleFunc("POST /api/agents/{name}/main", func(w http.ResponseWriter, r *http.Request) {
		var req openRequest
		if decode(w, r, &req) {
			info, err := s.keeper.Open(r.Context(), r.PathValue("name"), req.Size)
			s.reply(w, err, info)
		}
	})
}

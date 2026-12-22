package core

import (
	"net/http"
	"strconv"

	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/session"
)

// The past sessions: the list that the view of all of them shows, and one of
// them with how its Task was closed. What its agent wrote is at the transcript's
// own route, as for a live session (output.go).

// pastLimit is how many past sessions a list has where the page does not say.
const pastLimit = 100

func (s *Server) pastRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/past", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		limit, err := strconv.Atoi(q.Get("limit"))
		if err != nil || limit < 1 {
			limit = pastLimit
		}
		v, err := s.overview.Past(r.Context(), overview.PastQuery{Text: q.Get("text"), Agent: q.Get("agent"), Limit: limit})
		s.reply(w, err, v)
	})
	mux.HandleFunc("GET /api/past/{id}/back", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.returns.Way(r.PathValue("id"))
		s.reply(w, err, v)
	})
	mux.HandleFunc("POST /api/sessions/{id}/back", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Size session.Size `json:"size"`
		}
		if !decode(w, r, &req) {
			return
		}
		v, err := s.returns.Bring(r.PathValue("id"), req.Size)
		if err == nil {
			s.activity.TakeAway(v.ID)
		}
		s.reply(w, err, v)
	})
	mux.HandleFunc("GET /api/past/{id}", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.overview.PastOne(r.Context(), r.PathValue("id"))
		s.reply(w, err, v)
	})
}

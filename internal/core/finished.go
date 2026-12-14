package core

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/stevetosak/booster/internal/session"
)

// closeRequest is the body of a close that waits for the agent. A core from
// before it reads none and closes the session all the same.
type closeRequest struct {
	Finished *session.Finish `json:"finished,omitempty"`
}

// handleCloseWhenIdle ends a session once its agent's turn has ended. A call
// with no body is a close that says nothing of the session's work.
func (s *Server) handleCloseWhenIdle(w http.ResponseWriter, r *http.Request) {
	var req closeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil && !errors.Is(err, io.EOF) {
		http.Error(w, "bad request: "+err.Error(), http.StatusBadRequest)
		return
	}
	id := r.PathValue("id")
	if info, err := s.session(id); err == nil && req.Finished != nil {
		s.overview.ChangedIn(info.Dir)
	}
	delivery, err := s.backend.CloseWhenIdle(id, req.Finished)
	s.reply(w, err, delivery)
}

// finishedRoutes are of the rows that the sessions with finished work keep in
// the Agents tree (see package activity). The feed has them.
func (s *Server) finishedRoutes(mux *http.ServeMux) {
	mux.HandleFunc("DELETE /api/finished/{id}", func(w http.ResponseWriter, r *http.Request) {
		s.activity.TakeAway(r.PathValue("id"))
		s.reply(w, nil, nil) // also when the row went a moment before
	})
}

// looks takes what the Operator looks at in a window from now on, "" for no
// session. again says that they look at it since before: the window only lost
// the core for a while.
func (s *Server) looks(win *window, id string, again bool) {
	s.focus(win, id)
	if id != "" && !again {
		s.activity.Looked(id, s.backend.List())
	}
}

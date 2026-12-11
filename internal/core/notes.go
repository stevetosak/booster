package core

import (
	"fmt"
	"net/http"
	"time"

	"github.com/stevetosak/booster/internal/notes"
	"github.com/stevetosak/booster/internal/session"
)

// The notes API. The core frames a note and delivers it, and marks it sent
// only when the delivery succeeded.
type (
	noteRequest struct {
		Project string `json:"project"`
		Text    string `json:"text"`
		Context string `json:"context,omitempty"` // what the window shows
	}
	sendNoteRequest struct {
		Session string `json:"session"`
	}
	// startNoteReply is the note and the session it started.
	startNoteReply struct {
		Note    notes.Note   `json:"note"`
		Session session.Info `json:"session"`
	}
)

func (s *Server) noteRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/notes", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, s.notes.List()) })
	mux.HandleFunc("POST /api/notes", func(w http.ResponseWriter, r *http.Request) {
		var req noteRequest
		if !decode(w, r, &req) {
			return
		}
		name, err := s.projectName(req.Project)
		var n notes.Note
		if err == nil {
			n, err = s.notes.Add(name, req.Text, req.Context)
		}
		s.reply(w, err, n)
	})
	mux.HandleFunc("PUT /api/notes/{id}", func(w http.ResponseWriter, r *http.Request) {
		var req noteRequest
		if !decode(w, r, &req) {
			return
		}
		name, err := s.projectName(req.Project)
		var n notes.Note
		if err == nil {
			n, err = s.notes.Edit(r.PathValue("id"), name, req.Text)
		}
		s.reply(w, err, n)
	})
	mux.HandleFunc("DELETE /api/notes/{id}", func(w http.ResponseWriter, r *http.Request) {
		s.reply(w, s.notes.Remove(r.PathValue("id")), nil)
	})
	mux.HandleFunc("POST /api/notes/{id}/send", s.handleSendNote)
	mux.HandleFunc("POST /api/notes/{id}/start", s.handleStartNote)
}

// projectName is the registered name of a Project; a note's Project must be
// one, so that a new session for the note has its checkouts.
func (s *Server) projectName(name string) (string, error) {
	if name == "" {
		return "", fmt.Errorf("%w: it has no Project", notes.ErrInvalid)
	}
	d, err := s.projects.Get(name)
	return d.Name, err
}

// handleSendNote types a note into an agent session and submits it. A
// session with no agent (a shell) would run the note as commands, so it gets
// none.
func (s *Server) handleSendNote(w http.ResponseWriter, r *http.Request) {
	var req sendNoteRequest
	if !decode(w, r, &req) {
		return
	}
	n, err := s.notes.Send(r.PathValue("id"), func(n notes.Note) (notes.Sent, error) {
		info, err := s.session(req.Session)
		if err != nil {
			return notes.Sent{}, err
		}
		if info.Agent == "" {
			return notes.Sent{}, fmt.Errorf("%w: session %s runs no agent", session.ErrNoPrompt, info.ID)
		}
		if _, err := s.backend.Prompt(info.ID, session.Prompt{Text: notes.Prompt(n), Submit: true}); err != nil {
			return notes.Sent{}, err
		}
		return notes.Sent{Session: info.ID, Title: titleOf(info), At: time.Now()}, nil
	})
	s.reply(w, err, n)
}

// handleStartNote starts a new agent session with the note as its first
// prompt.
func (s *Server) handleStartNote(w http.ResponseWriter, r *http.Request) {
	var spec session.Spec
	if !decode(w, r, &spec) {
		return
	}
	var started session.Info
	n, err := s.notes.Send(r.PathValue("id"), func(n notes.Note) (notes.Sent, error) {
		spec.Prompt = notes.Prompt(n)
		info, err := s.backend.Create(spec)
		if err != nil {
			return notes.Sent{}, err
		}
		started = info
		return notes.Sent{Session: info.ID, Title: titleOf(info), At: time.Now()}, nil
	})
	s.reply(w, err, startNoteReply{Note: n, Session: started})
}

func (s *Server) session(id string) (session.Info, error) {
	for _, info := range s.backend.List() {
		if info.ID == id {
			return info, nil
		}
	}
	return session.Info{}, fmt.Errorf("%w: %s", session.ErrNoSession, id)
}

// titleOf names a session as its tab does: the Operator's name, else the
// program's title, else its kind.
func titleOf(info session.Info) string {
	switch {
	case info.Name != "":
		return info.Name
	case info.Title != "":
		return info.Title
	}
	return string(info.Kind)
}

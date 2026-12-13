package core

import (
	"fmt"
	"net/http"
	"time"

	"github.com/stevetosak/booster/internal/notes"
	"github.com/stevetosak/booster/internal/session"
)

// The notes API: the cards as the window's Notes show them. The core frames the
// notes and delivers them, one or several as one prompt, and marks them sent
// only when the delivery succeeded. As of the cards, none of a note goes to the
// log, no answer is to be stored, and only the window changes one.
type (
	noteRequest struct {
		Project string `json:"project"`
		Text    string `json:"text"`
		Context string `json:"context,omitempty"` // what the window shows
	}
	// sendNotesRequest names the notes in the order that the agent gets them.
	sendNotesRequest struct {
		Notes   []string `json:"notes"`
		Session string   `json:"session"`
	}
	startNotesRequest struct {
		Notes []string `json:"notes"`
		session.Spec
	}
	// startNotesReply is the notes and the session they started.
	startNotesReply struct {
		Notes   []notes.Note `json:"notes"`
		Session session.Info `json:"session"`
	}
)

func (s *Server) noteRoutes(mux *http.ServeMux) {
	operators := func(pattern string, h http.HandlerFunc) { mux.HandleFunc(pattern, private(s.operatorOnly(h))) }
	mux.HandleFunc("GET /api/notes", private(func(w http.ResponseWriter, r *http.Request) { writeJSON(w, s.cards.Notes()) }))
	operators("POST /api/notes", func(w http.ResponseWriter, r *http.Request) {
		var req noteRequest
		if !decode(w, r, &req) {
			return
		}
		name, err := s.projectName(req.Project)
		var n notes.Note
		if err == nil {
			n, err = s.cards.AddNote(name, req.Text, req.Context)
		}
		s.reply(w, err, n)
	})
	operators("PUT /api/notes/{id}", func(w http.ResponseWriter, r *http.Request) {
		var req noteRequest
		if !decode(w, r, &req) {
			return
		}
		name, err := s.projectName(req.Project)
		var n notes.Note
		if err == nil {
			n, err = s.cards.EditNote(r.PathValue("id"), name, req.Text)
		}
		s.reply(w, err, n)
	})
	operators("DELETE /api/notes/{id}", func(w http.ResponseWriter, r *http.Request) {
		s.reply(w, s.cards.Delete(r.PathValue("id")), nil)
	})
	operators("PUT /api/notes/{id}/done", func(w http.ResponseWriter, r *http.Request) {
		n, err := s.cards.MarkDone(r.PathValue("id"))
		s.reply(w, err, n)
	})
	operators("DELETE /api/notes/{id}/done", func(w http.ResponseWriter, r *http.Request) {
		n, err := s.cards.Reopen(r.PathValue("id"))
		s.reply(w, err, n)
	})
	operators("POST /api/notes/send", s.handleSendNotes)
	operators("POST /api/notes/start", s.handleStartNotes)
}

// projectName is the registered name of a Project; a card's Project must be
// one, so that a new session for the card has its checkouts.
func (s *Server) projectName(name string) (string, error) {
	if name == "" {
		return "", fmt.Errorf("%w: it has no Project", notes.ErrInvalid)
	}
	d, err := s.projects.Get(name)
	return d.Name, err
}

// handleSendNotes types notes into an agent session as one prompt and submits
// it. A session with no agent (a shell) would run them as commands, so it gets
// none.
func (s *Server) handleSendNotes(w http.ResponseWriter, r *http.Request) {
	var req sendNotesRequest
	if !decode(w, r, &req) {
		return
	}
	sent, err := s.cards.Send(req.Notes, func(list []notes.Note) (notes.Sent, error) {
		info, err := s.session(req.Session)
		if err != nil {
			return notes.Sent{}, err
		}
		if info.Agent == "" {
			return notes.Sent{}, fmt.Errorf("%w: session %s runs no agent", session.ErrNoPrompt, info.ID)
		}
		if _, err := s.backend.Prompt(info.ID, session.Prompt{Text: notes.Prompt(list...), Submit: true}); err != nil {
			return notes.Sent{}, err
		}
		return sentTo(info), nil
	})
	s.reply(w, err, sent)
}

// handleStartNotes starts a new agent session with notes as its first prompt.
func (s *Server) handleStartNotes(w http.ResponseWriter, r *http.Request) {
	var req startNotesRequest
	if !decode(w, r, &req) {
		return
	}
	var started session.Info
	sent, err := s.cards.Send(req.Notes, func(list []notes.Note) (notes.Sent, error) {
		req.Prompt = notes.Prompt(list...)
		info, err := s.backend.Create(req.Spec)
		if err != nil {
			return notes.Sent{}, err
		}
		started = info
		return sentTo(info), nil
	})
	s.reply(w, err, startNotesReply{Notes: sent, Session: started})
}

func sentTo(info session.Info) notes.Sent {
	return notes.Sent{Session: info.ID, Title: titleOf(info), At: time.Now()}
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

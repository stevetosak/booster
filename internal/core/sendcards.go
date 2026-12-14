package core

import (
	"fmt"
	"log"
	"net/http"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// Cards go to an agent session as one prompt, which the core frames, and are
// closed as sent only when it arrived.
type (
	// sendCardsRequest names the cards in the order that the agent gets them.
	sendCardsRequest struct {
		Cards   []string `json:"cards"`
		Session string   `json:"session"`
	}
	startCardsRequest struct {
		Cards []string `json:"cards"`
		session.Spec
	}
	// startCardsReply is the cards and the session they started.
	startCardsReply struct {
		Cards   []cardwork.Card `json:"cards"`
		Session session.Info    `json:"session"`
	}
)

// handleSendCards types cards into an agent session as one prompt and submits
// it. A session with no agent (a shell) would run them as commands, so it gets
// none.
func (s *Server) handleSendCards(w http.ResponseWriter, r *http.Request) {
	var req sendCardsRequest
	if !decode(w, r, &req) {
		return
	}
	sent, err := s.cards.Send(req.Cards, func(list []cards.Card) (cards.Session, error) {
		info, err := s.session(req.Session)
		if err != nil {
			return cards.Session{}, err
		}
		if info.Agent == "" {
			return cards.Session{}, fmt.Errorf("%w: session %s runs no agent", session.ErrNoPrompt, info.ID)
		}
		if _, err := s.backend.Prompt(info.ID, session.Prompt{Text: cards.Prompt(list...), Submit: true}); err != nil {
			return cards.Session{}, err
		}
		return s.named(info), nil
	})
	s.reply(w, err, sent)
}

// handleStartCards starts a new agent session with cards as its first prompt.
func (s *Server) handleStartCards(w http.ResponseWriter, r *http.Request) {
	var req startCardsRequest
	if !decode(w, r, &req) {
		return
	}
	var started session.Info
	sent, err := s.cards.Send(req.Cards, func(list []cards.Card) (cards.Session, error) {
		req.Prompt = cards.Prompt(list...)
		info, err := s.backend.Create(req.Spec)
		if err != nil {
			return cards.Session{}, err
		}
		started = info
		return s.named(info), nil
	})
	s.reply(w, err, startCardsReply{Cards: sent, Session: started})
}

func (s *Server) session(id string) (session.Info, error) {
	for _, info := range s.backend.List() {
		if info.ID == id {
			return info, nil
		}
	}
	return session.Info{}, fmt.Errorf("%w: %s", session.ErrNoSession, id)
}

// named is a session as a card keeps it, which may end before the card goes. Its
// title can have words of the Project that it works in.
func (s *Server) named(info session.Info) cards.Session {
	out := cards.Session{ID: info.ID, Title: info.Label()}
	overview, err := s.projects.Overview()
	if err != nil {
		log.Printf("cards: the Project of session %s: %v", info.ID, err)
		return out
	}
	if i, _ := project.Locate(info.Dir, overview.Projects); i >= 0 {
		out.Project = overview.Projects[i].Name
	}
	return out
}

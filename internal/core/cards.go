package core

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/session"
)

// errOperator means that a program on the Unix socket asked for something that
// is the Operator's to do.
var errOperator = errors.New("only the Operator does this, in booster's window")

// The cards API. A card is the Operator's private text: none of it goes to the
// log, and no answer is to be stored, since WebKit has a cache on the disk.
//
// The window has the core's token and speaks for the Operator; a program on the
// Unix socket, such as booster card, is an agent's. An agent reads, shapes and
// links cards, and says that one waits. What says yes to work, makes cards one,
// ends a card or writes the Operator's words is refused on the socket, so that
// no agent gets to it past the command.
//
// Each answer has the card with its work (package cardwork), which no call sets.
type (
	addCardRequest struct {
		Project string `json:"project"`
		Title   string `json:"title"`
		Text    string `json:"text"`
		Context string `json:"context"` // what the window shows
		// Of is the Project that it shows; "" for none, or for several.
		Of string `json:"of"`
	}
	// topicRequest is a topic's name and what it is about; on a change, one that
	// is left out stays as it is. A new one is for the card Card, or for any.
	topicRequest struct {
		Name  *string `json:"name"`
		About *string `json:"about"`
		Card  string  `json:"card"`
	}
	// splitRequest has the Operator's yes to what goes to their other machines by it
	// (see cards.Share).
	splitRequest struct {
		Share string `json:"share"`
	}
	// mergeRequest names the cards that become one, the first with the place and
	// the topic that it gets.
	mergeRequest struct {
		Cards []string `json:"cards"`
		Plan  bool     `json:"plan"`  // its work is one Plan
		Share string   `json:"share"` // as in splitRequest
	}
	// waitRequest names the card that another one waits for; "" for none.
	waitRequest struct {
		For    string `json:"for"`
		Reason string `json:"reason"`
	}
	topicReadyRequest struct {
		Before string `json:"before"` // the card of Ready that it goes in front of; "" for the foot
		Share  string `json:"share"`  // as in splitRequest
	}
	sendBackRequest struct {
		Words string `json:"words"`
		// Size is of the terminal of a main session that starts to get the words.
		Size session.Size `json:"size"`
	}
)

// shareReply refuses a change of cards that would bring text to the Operator's
// other machines: the window shows it and asks, and makes the call again with the
// yes in it.
type shareReply struct {
	Error string      `json:"error"`
	Share cards.Share `json:"share"`
}

func (s *Server) cardRoutes(mux *http.ServeMux) {
	route := func(pattern string, h http.HandlerFunc) { mux.HandleFunc(pattern, private(h)) }
	operators := func(pattern string, h http.HandlerFunc) { route(pattern, s.operatorOnly(h)) }

	route("GET /api/cards", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.cards.List()
		s.reply(w, err, list)
	})
	route("GET /api/cards/archive", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, s.cards.Archive()) })
	route("GET /api/cards/{id}", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.cards.Get(r.PathValue("id"))
		s.reply(w, err, c)
	})
	route("POST /api/cards/{id}/shape", func(w http.ResponseWriter, r *http.Request) {
		changeCard(s, w, r, s.cards.Shape)
	})
	route("POST /api/cards/{id}/links", s.handleLinkCard)
	route("POST /api/cards/{id}/wait", func(w http.ResponseWriter, r *http.Request) {
		changeCard(s, w, r, func(id string, req waitRequest) (cardwork.Card, error) {
			if req.For == "" {
				return s.cards.Unwait(id)
			}
			return s.cards.Wait(id, req.For, req.Reason)
		})
	})

	operators("POST /api/cards", s.handleAddCard)
	// Sort them now; the feed tells how it goes.
	operators("POST /api/cards/sort", func(w http.ResponseWriter, r *http.Request) {
		s.reply(w, s.sorter.Now(), nil)
	})
	operators("POST /api/cards/merge", func(w http.ResponseWriter, r *http.Request) {
		var req mergeRequest
		if !decode(w, r, &req) {
			return
		}
		c, err := s.cards.Merge(req.Cards, req.Plan, req.Share)
		s.reply(w, err, c)
	})
	operators("POST /api/cards/{id}/split", func(w http.ResponseWriter, r *http.Request) {
		var req splitRequest
		if r.ContentLength != 0 && !decode(w, r, &req) {
			return
		}
		list, err := s.cards.Split(r.PathValue("id"), req.Share)
		s.reply(w, err, list)
	})
	operators("POST /api/cards/{id}/give", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.cards.GiveAgain(r.PathValue("id"))
		s.reply(w, err, c)
	})
	operators("POST /api/cards/send", s.handleSendCards)
	operators("POST /api/cards/start", s.handleStartCards)
	operators("PUT /api/cards/{id}", s.handleEditCard)
	operators("DELETE /api/cards/{id}", func(w http.ResponseWriter, r *http.Request) {
		s.reply(w, s.cards.Delete(r.PathValue("id")), nil)
	})
	operators("POST /api/cards/{id}/place", func(w http.ResponseWriter, r *http.Request) {
		changeCard(s, w, r, s.cards.Place)
	})
	operators("POST /api/cards/{id}/close", func(w http.ResponseWriter, r *http.Request) {
		changeCard(s, w, r, s.cards.Close)
	})
	operators("POST /api/cards/{id}/sendback", s.handleSendBack)
	operators("POST /api/cards/{id}/back", func(w http.ResponseWriter, r *http.Request) {
		changeCard(s, w, r, s.cards.PutBack)
	})
	operators("DELETE /api/cards/{id}/mark", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.cards.RefuseMark(r.PathValue("id"))
		s.reply(w, err, c)
	})

	route("GET /api/topics", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, s.cards.Topics()) })
	route("POST /api/topics", func(w http.ResponseWriter, r *http.Request) {
		var req topicRequest
		if !decode(w, r, &req) {
			return
		}
		t, err := s.cards.AddTopic(askedBy(r), req.Card, orEmpty(req.Name), orEmpty(req.About))
		s.reply(w, err, t)
	})
	route("PUT /api/topics/{id}", func(w http.ResponseWriter, r *http.Request) {
		var req topicRequest
		if !decode(w, r, &req) {
			return
		}
		t, err := s.cards.EditTopic(askedBy(r), r.PathValue("id"), req.Name, req.About)
		s.reply(w, err, t)
	})
	operators("POST /api/topics/{id}/ready", func(w http.ResponseWriter, r *http.Request) {
		var req topicReadyRequest
		if !decode(w, r, &req) {
			return
		}
		c, err := s.cards.TopicToReady(r.PathValue("id"), req.Before, req.Share)
		s.reply(w, err, c)
	})
	// The Operator lets the words of a topic go to their other machines, as they read
	// them in the window.
	operators("POST /api/topics/{id}/go", func(w http.ResponseWriter, r *http.Request) {
		var req topicRequest
		if !decode(w, r, &req) {
			return
		}
		t, err := s.cards.LetTopicGo(r.PathValue("id"), orEmpty(req.Name), orEmpty(req.About))
		s.reply(w, err, t)
	})
	operators("DELETE /api/topics/{id}", func(w http.ResponseWriter, r *http.Request) {
		s.reply(w, s.cards.DeleteTopic(r.PathValue("id")), nil)
	})
}

// changeCard reads a request of the type In and answers the card as change
// leaves it.
func changeCard[In any](s *Server, w http.ResponseWriter, r *http.Request, change func(id string, in In) (cardwork.Card, error)) {
	var in In
	if !decode(w, r, &in) {
		return
	}
	c, err := change(r.PathValue("id"), in)
	s.reply(w, err, c)
}

func (s *Server) handleAddCard(w http.ResponseWriter, r *http.Request) {
	var req addCardRequest
	if !decode(w, r, &req) {
		return
	}
	name, err := s.projectName(req.Project)
	var c cards.Card
	if err == nil {
		c, err = s.cards.Add(cards.Draft{Project: name, Title: req.Title, Text: req.Text, Context: req.Context, Of: req.Of})
	}
	s.reply(w, err, c)
}

func (s *Server) handleEditCard(w http.ResponseWriter, r *http.Request) {
	changeCard(s, w, r, func(id string, e cards.Edit) (cardwork.Card, error) {
		if e.Project != nil {
			name, err := s.projectName(*e.Project)
			if err != nil {
				return cardwork.Card{}, err
			}
			e.Project = &name
		}
		return s.cards.Edit(id, e)
	})
}

func (s *Server) handleLinkCard(w http.ResponseWriter, r *http.Request) {
	changeCard(s, w, r, func(id string, l cards.Links) (cardwork.Card, error) {
		if l.Task != nil && l.Task.Project != "" {
			name, err := s.projectName(l.Task.Project)
			if err != nil {
				return cardwork.Card{}, err
			}
			l.Task.Project = name
		}
		return s.cards.Link(id, l)
	})
}

// handleSendBack gives a session the Operator's answer to a result, as its next
// turn.
func (s *Server) handleSendBack(w http.ResponseWriter, r *http.Request) {
	changeCard(s, w, r, func(id string, req sendBackRequest) (cardwork.Card, error) {
		return s.cards.SendBack(id, req.Words, func(c cardwork.Card, prompt string) (cards.Session, error) {
			info, err := s.workerOf(r.Context(), c, req.Size)
			if err != nil {
				return cards.Session{}, err
			}
			_, err = s.backend.Prompt(info.ID, session.Prompt{Text: prompt, Submit: true, WhenIdle: true, KeepOpen: true})
			return s.named(info), err
		})
	})
}

// workerOf is the session that goes on with the work of a card: the one of its
// Task, else the one that started the Task, else the main session of the Agent
// that owns the Task's Project, which starts when none lives.
func (s *Server) workerOf(ctx context.Context, c cardwork.Card, size session.Size) (session.Info, error) {
	for _, id := range []string{c.Work.Session, c.Work.Starter} {
		if info, err := s.session(id); err == nil && info.Status != nil { // a shell would run the words
			return info, nil
		}
	}
	agent, err := s.overview.Owner(ctx, c.Task.Project)
	if err != nil {
		return session.Info{}, fmt.Errorf("no session can take the words: %w", err)
	}
	return s.keeper.Open(ctx, agent, size)
}

// private keeps an answer out of the page's cache, which is on the disk.
func private(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next(w, r)
	}
}

// askedBy says who makes a request: the window has the core's token, and what
// comes over the Unix socket is an agent's.
func askedBy(r *http.Request) cards.By {
	if r.Context().Value(unixKey{}) != nil {
		return cards.Agent
	}
	return cards.Operator
}

func (s *Server) operatorOnly(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if askedBy(r) != cards.Operator {
			s.reply(w, errOperator, nil)
			return
		}
		next(w, r)
	}
}

// projectName is the registered name of a Project; a card's Project must be
// one, so that a new session for the card has its checkouts.
func (s *Server) projectName(name string) (string, error) {
	if name == "" {
		return "", fmt.Errorf("%w: it has no Project", cards.ErrInvalid)
	}
	d, err := s.projects.Get(name)
	return d.Name, err
}

func orEmpty(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

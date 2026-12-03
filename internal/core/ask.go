package core

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/ask"
)

// Ask about code. The page asks with a POST and watches the checkout's thread
// over a WebSocket: the whole thread first and at each change, and the text
// that an answer grows by as it comes.
type askRequest struct {
	// Quote starts a new thread; without one the question follows up.
	Quote    *ask.Quote `json:"quote"`
	Question string     `json:"question"`
}

// statusLagged closes an Ask WebSocket whose page did not keep up; it sees
// the whole thread when it connects again.
const statusLagged websocket.StatusCode = 4002

func (s *Server) askRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/projects/{name}/ask", func(w http.ResponseWriter, r *http.Request) {
		var req askRequest
		if !decode(w, r, &req) {
			return
		}
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		s.replyAsk(w, s.asker.Ask(r.PathValue("name"), string(c), req.Quote, req.Question))
	})
	mux.HandleFunc("POST /api/projects/{name}/ask/stop", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		s.asker.Stop(string(c))
		s.reply(w, nil, nil)
	})
	mux.HandleFunc("GET /api/projects/{name}/ask", s.handleAsk)
}

func (s *Server) replyAsk(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ask.ErrInvalid):
		http.Error(w, err.Error(), http.StatusBadRequest)
	case errors.Is(err, ask.ErrBusy):
		http.Error(w, err.Error(), http.StatusConflict)
	case errors.Is(err, ask.ErrClosed):
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
	default:
		s.reply(w, err, nil)
	}
}

func (s *Server) handleAsk(w http.ResponseWriter, r *http.Request) {
	c, err := s.checkout(r)
	if err != nil {
		s.replyFiles(w, err, nil)
		return
	}
	// The guard checked the Origin over TCP; the Unix socket has none.
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	events, stop := s.asker.Watch(string(c))
	defer stop()
	ctx := conn.CloseRead(r.Context())
	for {
		select {
		case <-ctx.Done():
			return
		case <-s.stopping:
			conn.Close(websocket.StatusGoingAway, "the core stops")
			return
		case ev, ok := <-events:
			if !ok {
				conn.Close(statusLagged, "the page lagged behind")
				return
			}
			b, _ := json.Marshal(ev)
			if conn.Write(ctx, websocket.MessageText, b) != nil {
				return
			}
		}
	}
}

package core

import (
	"net/http"

	"github.com/stevetosak/booster/internal/setup"
)

type (
	firstSetup struct {
		Opens bool `json:"opens"`
	}
	skipRequest struct {
		Step    setup.StepID `json:"step"`
		Skipped bool         `json:"skipped"`
	}
	endSetupRequest struct {
		How setup.Ending `json:"how"`
	}
)

func (s *Server) setupRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/setup", func(w http.ResponseWriter, r *http.Request) {
		state, err := s.setup.Read(r.Context(), r.URL.Query().Has("renew"))
		s.reply(w, err, state)
	})
	mux.HandleFunc("GET /api/setup/first", func(w http.ResponseWriter, r *http.Request) {
		opens, err := s.setup.OpensItself()
		s.reply(w, err, firstSetup{Opens: opens})
	})
	mux.HandleFunc("POST /api/setup/skip", s.operatorOnly(func(w http.ResponseWriter, r *http.Request) {
		var req skipRequest
		if decode(w, r, &req) {
			s.reply(w, s.setup.Skip(req.Step, req.Skipped), nil)
		}
	}))
	mux.HandleFunc("POST /api/setup/end", s.operatorOnly(func(w http.ResponseWriter, r *http.Request) {
		var req endSetupRequest
		if decode(w, r, &req) {
			s.reply(w, s.setup.End(req.How), nil)
		}
	}))
}

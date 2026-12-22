package core

import (
	"context"
	"fmt"
	"net/http"
	"slices"

	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/setup"
)

// RestartPlan is what a restart of all agents' sessions finds: the harnesses
// that are installed now, for the kinds that have a session, and what holds each
// session.
type RestartPlan struct {
	Harnesses []setup.Tool          `json:"harnesses"`
	Sessions  []session.RestartStep `json:"sessions"`
}

type restartRequest struct {
	Now bool `json:"now"`
}

func (s *Server) restartRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/restart", func(w http.ResponseWriter, r *http.Request) {
		s.reply(w, nil, s.restartPlan(r.Context(), r.URL.Query().Has("renew")))
	})
	mux.HandleFunc("POST /api/restart", func(w http.ResponseWriter, r *http.Request) {
		var req restartRequest
		if !decode(w, r, &req) {
			return
		}
		plan := s.restartPlan(r.Context(), true)
		if err := plan.fault(); err != nil {
			s.reply(w, err, nil)
			return
		}
		s.backend.RestartAgents(req.Now)
		s.reply(w, nil, plan)
	})
	mux.HandleFunc("DELETE /api/restart", func(w http.ResponseWriter, r *http.Request) {
		s.backend.KeepAgents()
		s.reply(w, nil, nil)
	})
}

func (s *Server) restartPlan(ctx context.Context, renew bool) RestartPlan {
	plan := RestartPlan{Harnesses: []setup.Tool{}, Sessions: s.backend.RestartSteps()}
	if s.harnesses == nil || len(plan.Sessions) == 0 {
		return plan
	}
	for _, tool := range s.harnesses(ctx, renew) {
		if slices.ContainsFunc(plan.Sessions, func(step session.RestartStep) bool { return string(step.Kind) == tool.ID }) {
			plan.Harnesses = append(plan.Harnesses, tool)
		}
	}
	return plan
}

func (p RestartPlan) fault() error {
	for _, tool := range p.Harnesses {
		switch {
		case tool.Found:
		case tool.Fault != "":
			return fmt.Errorf("no session was restarted: %s", tool.Fault)
		default:
			return fmt.Errorf("no session was restarted: %s is not found on the PATH", tool.ID)
		}
	}
	return nil
}

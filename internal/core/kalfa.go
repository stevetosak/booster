package core

import (
	"net/http"

	"github.com/stevetosak/booster/internal/kalfasetup"
	"github.com/stevetosak/booster/internal/newagent"
)

// The API that sets kalfa up. kalfa refuses these changes to an agent's shell,
// and booster is no way around that: each route that writes is refused on the Unix
// socket, where the agents are. A plan only runs kalfa with --dry-run.
type (
	makeAgentRequest struct {
		Name string `json:"name"`
	}
	switchRequest struct {
		On bool `json:"on"`
	}
	installRequest struct {
		Shown []kalfasetup.Shown `json:"shown"`
	}
)

func (s *Server) kalfaRoutes(mux *http.ServeMux) {
	operators := func(pattern string, h http.HandlerFunc) { mux.HandleFunc(pattern, s.operatorOnly(h)) }

	mux.HandleFunc("GET /api/kalfa", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, s.kalfa.State(r.Context(), r.URL.Query().Has("renew")))
	})
	mux.HandleFunc("GET /api/projects/{name}/agent", func(w http.ResponseWriter, r *http.Request) {
		plan, err := s.kalfa.PlanAgent(r.Context(), r.PathValue("name"), r.URL.Query().Get("name"))
		s.reply(w, err, plan)
	})
	operators("POST /api/projects/{name}/agent", func(w http.ResponseWriter, r *http.Request) {
		var req makeAgentRequest
		if decode(w, r, &req) {
			change, err := s.kalfa.MakeAgent(r.Context(), r.PathValue("name"), req.Name)
			s.reply(w, err, change)
		}
	})
	mux.HandleFunc("GET /api/folders/agent", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		plan, err := s.newAgent.Plan(r.Context(), newagent.Wish{Dir: q.Get("dir"), From: q.Get("from"), Name: q.Get("name"), GitHub: newagent.Switch(q.Get("github")), Repository: q.Get("repository")})
		s.reply(w, err, plan)
	})
	mux.HandleFunc("GET /api/github/repositories", s.operatorOnly(func(w http.ResponseWriter, r *http.Request) {
		mine, err := s.newAgent.Repositories(r.Context())
		s.reply(w, err, mine)
	}))
	mux.HandleFunc("GET /api/agents/making", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, s.newAgent.Running())
	})
	operators("DELETE /api/agents/making", func(w http.ResponseWriter, r *http.Request) {
		s.reply(w, s.newAgent.Stop(), nil)
	})
	operators("POST /api/agents", func(w http.ResponseWriter, r *http.Request) {
		var req newagent.Wish
		if decode(w, r, &req) {
			out, err := s.newAgent.Make(r.Context(), req)
			s.projectsChanged()
			s.reply(w, err, out)
		}
	})
	mux.HandleFunc("GET /api/agents/{name}/removal", func(w http.ResponseWriter, r *http.Request) {
		plan, err := s.kalfa.PlanRemoval(r.Context(), r.PathValue("name"))
		s.reply(w, err, plan)
	})
	operators("DELETE /api/agents/{name}", func(w http.ResponseWriter, r *http.Request) {
		change, err := s.kalfa.RemoveAgent(r.Context(), r.PathValue("name"))
		s.reply(w, err, change)
	})
	mux.HandleFunc("GET /api/kalfa/modules/{name}/switch", func(w http.ResponseWriter, r *http.Request) {
		plan, err := s.kalfa.PlanSwitch(r.Context(), r.PathValue("name"), r.URL.Query().Get("on") == "1")
		s.reply(w, err, plan)
	})
	operators("POST /api/kalfa/modules/{name}/switch", func(w http.ResponseWriter, r *http.Request) {
		var req switchRequest
		if decode(w, r, &req) {
			change, err := s.kalfa.Switch(r.Context(), r.PathValue("name"), req.On)
			s.reply(w, err, change)
		}
	})
	operators("POST /api/kalfa/update", func(w http.ResponseWriter, r *http.Request) {
		state, err := s.kalfa.Update(r.Context())
		s.reply(w, err, state)
	})
	operators("POST /api/kalfa/install", func(w http.ResponseWriter, r *http.Request) {
		var req installRequest
		if decode(w, r, &req) {
			state, err := s.kalfa.Install(r.Context(), req.Shown)
			s.reply(w, err, state)
		}
	})
}

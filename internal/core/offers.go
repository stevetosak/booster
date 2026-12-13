package core

import (
	"net/http"

	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/project"
)

// The offers API: the repositories of kalfa's Agents that are no Project here.
// The feed has them, with how a clone goes. A clone writes to the disk and gets
// what an address names, and a new Project lets sessions start in it, so each
// change is the Operator's: the Unix socket, where the agents are, is refused.
// The repository stands in the body or the query, since its key has slashes.
type (
	stopOfferRequest struct {
		Key string `json:"key"`
	}
	awayRequest struct {
		Key  string `json:"key"`
		Away bool   `json:"away"` // false takes the offer back
	}
)

func (s *Server) offerRoutes(mux *http.ServeMux) {
	operators := func(pattern string, h http.HandlerFunc) { mux.HandleFunc(pattern, s.operatorOnly(h)) }

	// What a yes would do, before the Operator says it.
	mux.HandleFunc("GET /api/offers/plan", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		plan, err := s.offers.Plan(q.Get("key"), q.Get("dir"), project.Reach(q.Get("reach")))
		s.reply(w, err, plan)
	})
	// The answer is the new Project, or only that the clone runs.
	operators("POST /api/offers/take", func(w http.ResponseWriter, r *http.Request) {
		var req offers.Taking
		if !decode(w, r, &req) {
			return
		}
		p, err := s.offers.Take(req)
		if p == nil {
			s.reply(w, err, nil)
			return
		}
		s.reply(w, err, p)
	})
	operators("POST /api/offers/stop", func(w http.ResponseWriter, r *http.Request) {
		var req stopOfferRequest
		if decode(w, r, &req) {
			s.reply(w, s.offers.Stop(req.Key), nil)
		}
	})
	operators("POST /api/offers/away", func(w http.ResponseWriter, r *http.Request) {
		var req awayRequest
		if decode(w, r, &req) {
			s.reply(w, s.offers.PutAway(req.Key, req.Away), nil)
		}
	})
}

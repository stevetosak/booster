package core

import "net/http"

// resultRequest is what kalfa says of work that ended (see package results).
// The text is of a Task, so none of it goes to the log.
type resultRequest struct {
	Agent   string `json:"agent"`
	Session string `json:"session,omitempty"` // the one that started the work; "" for none
	Text    string `json:"text"`
}

func (s *Server) resultRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/results", func(w http.ResponseWriter, r *http.Request) {
		var req resultRequest
		if !decode(w, r, &req) {
			return
		}
		s.overview.ChangedBy(req.Agent)
		s.reply(w, s.results.Add(req.Agent, req.Session, req.Text), nil)
	})
}

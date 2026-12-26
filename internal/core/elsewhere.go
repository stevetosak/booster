package core

import "net/http"

// continueRequest names a work of another machine, by its project's key.
type continueRequest struct {
	Project string `json:"project"`
	Task    string `json:"task"`
}

// The work of the other machines. The events have the same view at each change;
// `refresh=1` has it read again, and does not wait for that.
func (s *Server) elsewhereRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/elsewhere", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("refresh") == "1" {
			s.elsewhere.Look()
		}
		writeJSON(w, s.elsewhere.View())
	})
	// The click is the Operator's yes to what the window shows, so no agent makes it.
	// It can take two minutes: the answer only says that it began.
	mux.HandleFunc("POST /api/elsewhere/continue", s.operatorOnly(func(w http.ResponseWriter, r *http.Request) {
		var req continueRequest
		if decode(w, r, &req) {
			s.reply(w, s.elsewhere.Continue(req.Project, req.Task), nil)
		}
	}))
}

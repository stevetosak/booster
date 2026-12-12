package core

import "net/http"

// The Board API. `refresh=1` reads every Project again, whatever the age of
// what the core has.
func (s *Server) boardRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/board", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.board.View(r.Context(), r.URL.Query().Get("refresh") == "1")
		s.reply(w, err, v)
	})
	// The Agents tree, from the same reads of kalfa as the Board.
	mux.HandleFunc("GET /api/agents", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.board.Tree(r.Context(), r.URL.Query().Get("refresh") == "1")
		s.reply(w, err, v)
	})
}

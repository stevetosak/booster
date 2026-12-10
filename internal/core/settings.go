package core

import (
	"encoding/json"
	"net/http"

	"github.com/stevetosak/booster/internal/settings"
)

// The settings API. A window changes one key at a time, and gets the whole
// settings and the file's fault on its events.
func (s *Server) settingRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/settings", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, s.settings.State()) })
	mux.HandleFunc("GET /api/settings/schema", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/schema+json")
		_, _ = w.Write(settings.Schema())
	})
	mux.HandleFunc("PUT /api/settings/{key}", func(w http.ResponseWriter, r *http.Request) {
		var v json.RawMessage
		if decode(w, r, &v) {
			s.reply(w, s.settings.Set(r.PathValue("key"), v), nil)
		}
	})
	mux.HandleFunc("DELETE /api/settings/{key}", func(w http.ResponseWriter, r *http.Request) {
		s.reply(w, s.settings.Remove(r.PathValue("key")), nil)
	})
}

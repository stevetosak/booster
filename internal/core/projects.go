package core

import "net/http"

// The Project API. A folder in a request is an absolute path: the core's
// working folder is not the client's.
type (
	addProjectRequest struct {
		Dir  string `json:"dir"`
		Name string `json:"name,omitempty"` // empty: the main checkout's folder name
	}
	importRequest struct {
		Dir string `json:"dir"`
	}
	moveProjectRequest struct {
		To int `json:"to"` // the new place in the list, counted from 0
	}
)

func (s *Server) projectRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/projects", func(w http.ResponseWriter, r *http.Request) {
		o, err := s.projects.Overview()
		s.reply(w, err, o)
	})
	mux.HandleFunc("POST /api/projects", func(w http.ResponseWriter, r *http.Request) {
		var req addProjectRequest
		if decode(w, r, &req) {
			p, err := s.projects.Add(req.Dir, req.Name)
			s.feed.Refresh()
			s.reply(w, err, p)
		}
	})
	mux.HandleFunc("GET /api/projects/{name}", func(w http.ResponseWriter, r *http.Request) {
		d, err := s.projects.Get(r.PathValue("name"))
		s.reply(w, err, d)
	})
	mux.HandleFunc("DELETE /api/projects/{name}", func(w http.ResponseWriter, r *http.Request) {
		err := s.projects.Remove(r.PathValue("name"))
		s.feed.Refresh()
		s.reply(w, err, nil)
	})
	mux.HandleFunc("POST /api/projects/{name}/move", func(w http.ResponseWriter, r *http.Request) {
		var req moveProjectRequest
		if decode(w, r, &req) {
			err := s.projects.Move(r.PathValue("name"), req.To)
			s.feed.Refresh()
			s.reply(w, err, nil)
		}
	})
	mux.HandleFunc("POST /api/projects/import", func(w http.ResponseWriter, r *http.Request) {
		var req importRequest
		if decode(w, r, &req) {
			rep, err := s.projects.Import(req.Dir)
			s.feed.Refresh()
			s.reply(w, err, rep)
		}
	})
}

package core

import (
	"net/http"
	"os"

	"github.com/stevetosak/booster/internal/project"
)

// The Project API. A folder in a request is an absolute path: the core's
// working folder is not the client's.
type (
	addProjectRequest struct {
		Dir  string `json:"dir"`
		Name string `json:"name,omitempty"` // empty: the main checkout's folder name
		// In no repository, the core makes the folder if it is not there
		// and a repository in it first.
		Init bool `json:"init,omitempty"`
	}
	importRequest struct {
		Dir    string   `json:"dir"`    // empty: where the Projects of this machine lie
		Picked []string `json:"picked"` // null: each repository of the folder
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
			add := s.projects.Add
			if req.Init {
				add = s.projects.Create
			}
			p, err := add(req.Dir, req.Name)
			s.projectsChanged()
			s.reply(w, err, p)
		}
	})
	// What adding a folder as a Project would do, before the Operator says so.
	mux.HandleFunc("GET /api/folders/project", func(w http.ResponseWriter, r *http.Request) {
		plan, err := s.projects.PlanAdd(r.URL.Query().Get("dir"))
		s.reply(w, err, plan)
	})
	mux.HandleFunc("GET /api/folders/repositories", func(w http.ResponseWriter, r *http.Request) {
		plan, err := s.projects.PlanImport(r.URL.Query().Get("dir"))
		s.reply(w, err, plan)
	})
	mux.HandleFunc("GET /api/projects/{name}", func(w http.ResponseWriter, r *http.Request) {
		d, err := s.projects.Get(r.PathValue("name"))
		s.reply(w, err, d)
	})
	mux.HandleFunc("DELETE /api/projects/{name}", func(w http.ResponseWriter, r *http.Request) {
		err := s.projects.Remove(r.PathValue("name"))
		s.projectsChanged()
		s.reply(w, err, nil)
	})
	mux.HandleFunc("POST /api/projects/{name}/move", func(w http.ResponseWriter, r *http.Request) {
		var req moveProjectRequest
		if decode(w, r, &req) {
			err := s.projects.Move(r.PathValue("name"), req.To)
			s.projectsChanged()
			s.reply(w, err, nil)
		}
	})
	mux.HandleFunc("POST /api/projects/import", func(w http.ResponseWriter, r *http.Request) {
		var req importRequest
		if decode(w, r, &req) {
			rep, err := s.importProjects(req)
			s.projectsChanged()
			s.reply(w, err, rep)
		}
	})
}

func (s *Server) importProjects(req importRequest) (project.ImportReport, error) {
	if req.Dir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return project.ImportReport{}, err
		}
		if req.Dir, err = s.projects.Home(home); err != nil {
			return project.ImportReport{}, err
		}
	}
	if req.Picked != nil {
		return s.projects.ImportPicked(req.Dir, req.Picked)
	}
	return s.projects.Import(req.Dir)
}

// projectsChanged has the windows get the list of the Projects, and the cards find
// their places by it.
func (s *Server) projectsChanged() {
	s.feed.Refresh()
	s.cards.Look()
}

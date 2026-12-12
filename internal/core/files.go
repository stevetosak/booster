package core

import (
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"path/filepath"

	"github.com/stevetosak/booster/internal/changes"
	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/project"
)

// The files API of the code room. A request names the Project and one of its
// checkouts by its absolute folder (?dir=), as the feed gives it, and a path
// inside it (?path=, slash-separated, "" for the top folder).
type saveRequest struct {
	Text string `json:"text"`
	Base string `json:"base"` // the version the editor started from
}

var errNoCheckout = errors.New("no such checkout")

func (s *Server) fileRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/projects/{name}/files", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		entries, err := s.files.List(c, r.URL.Query().Get("path"))
		s.replyFiles(w, err, entries)
	})
	mux.HandleFunc("GET /api/projects/{name}/file", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		f, err := s.files.Read(c, r.URL.Query().Get("path"))
		s.replyFiles(w, err, f)
	})
	mux.HandleFunc("PUT /api/projects/{name}/file", func(w http.ResponseWriter, r *http.Request) {
		var req saveRequest
		if !decode(w, r, &req) {
			return
		}
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		f, err := s.files.Save(c, r.URL.Query().Get("path"), req.Text, req.Base)
		if err == nil {
			s.changes.Refresh(string(c))
		}
		s.replyFiles(w, err, f)
	})
}

// checkout is the request's checkout, when it is one of the Project's.
func (s *Server) checkout(r *http.Request) (files.Checkout, error) {
	return s.checkoutOf(r.PathValue("name"), r.URL.Query().Get("dir"))
}

// checkoutOf is a Project's checkout by its absolute folder.
func (s *Server) checkoutOf(project, dir string) (files.Checkout, error) {
	if !filepath.IsAbs(dir) {
		return "", fmt.Errorf("%w: the folder %q is not absolute", errNoCheckout, dir)
	}
	p, err := s.projects.Get(project)
	if err != nil {
		return "", err
	}
	return checkoutIn(p, dir)
}

// checkoutIn is a checkout of p by its folder.
func checkoutIn(p project.Detail, dir string) (files.Checkout, error) {
	for _, wt := range p.Worktrees {
		if wt.Dir == filepath.Clean(dir) && !wt.Bare && !wt.Prunable {
			return files.Checkout(wt.Dir), nil
		}
	}
	return "", fmt.Errorf("%w: %s in %s", errNoCheckout, dir, p.Name)
}

func (s *Server) replyFiles(w http.ResponseWriter, err error, v any) {
	switch {
	case errors.Is(err, errNoCheckout), errors.Is(err, project.ErrNotFound), errors.Is(err, fs.ErrNotExist):
		http.Error(w, err.Error(), http.StatusNotFound)
	case errors.Is(err, files.ErrInvalid), errors.Is(err, changes.ErrInvalid):
		http.Error(w, err.Error(), http.StatusBadRequest)
	case errors.Is(err, files.ErrChanged):
		http.Error(w, err.Error(), http.StatusConflict)
	default:
		s.reply(w, err, v)
	}
}

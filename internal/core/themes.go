package core

import (
	"errors"
	"fmt"
	"net/http"
	"regexp"

	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/theme"
)

// The themes API, and the files of the Settings place: the settings file
// and the Operator's theme files, which its editor opens. A window gets the
// themes, each with every colour resolved, on its events.
type makeThemeRequest struct {
	From string `json:"from"`
	Name string `json:"name"`
}

// configFile is a file that the Settings place may open: the settings file,
// or a theme file of the Operator's.
var configFile = regexp.MustCompile(`^(settings\.json|themes/[A-Za-z0-9][A-Za-z0-9._ -]*\.json)$`)

var errNotConfig = errors.New("not a file of the Settings place")

func (s *Server) themeRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/themes", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, s.themes.State()) })
	mux.HandleFunc("GET /api/themes/schema", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/schema+json")
		_, _ = w.Write(theme.Schema())
	})
	mux.HandleFunc("POST /api/themes", func(w http.ResponseWriter, r *http.Request) {
		var req makeThemeRequest
		if !decode(w, r, &req) {
			return
		}
		id, err := s.themes.Make(req.From, req.Name)
		s.replyConfig(w, err, map[string]string{"id": id, "path": "themes/" + id + ".json"})
	})
	mux.HandleFunc("GET /api/config/file", func(w http.ResponseWriter, r *http.Request) {
		path, err := s.configPath(r)
		if err != nil {
			s.replyConfig(w, err, nil)
			return
		}
		f, err := s.files.Read(files.Checkout(s.configDir), path)
		s.replyConfig(w, err, f)
	})
	mux.HandleFunc("PUT /api/config/file", func(w http.ResponseWriter, r *http.Request) {
		var req saveRequest
		if !decode(w, r, &req) {
			return
		}
		path, err := s.configPath(r)
		if err != nil {
			s.replyConfig(w, err, nil)
			return
		}
		// The stores' watches take the change as a hand edit.
		f, err := s.files.Save(files.Checkout(s.configDir), path, req.Text, req.Base)
		s.replyConfig(w, err, f)
	})
}

// configPath is the request's ?path= when it names a file of the Settings place.
func (s *Server) configPath(r *http.Request) (string, error) {
	path := r.URL.Query().Get("path")
	if s.configDir == "" || !configFile.MatchString(path) {
		return "", fmt.Errorf("%w: %q", errNotConfig, path)
	}
	return path, nil
}

func (s *Server) replyConfig(w http.ResponseWriter, err error, v any) {
	switch {
	case errors.Is(err, errNotConfig), errors.Is(err, theme.ErrInvalid):
		http.Error(w, err.Error(), http.StatusBadRequest)
	case errors.Is(err, theme.ErrUnknown):
		http.Error(w, err.Error(), http.StatusNotFound)
	default:
		s.replyFiles(w, err, v)
	}
}

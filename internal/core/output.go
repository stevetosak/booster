package core

import (
	"fmt"
	"net/http"
	"slices"

	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/transcript"
)

// Search Everywhere's Output: what the agents' sessions said and were told,
// from their own transcripts. A request names sessions of the core, live ones
// for a search and also past ones for one transcript, never a path, and neither its query nor a word of a transcript goes to the log. The
// answers are not to be stored: a transcript can hold private text, and WebKit
// has a cache on the disk.

// maxOutputHits is the most turns that a search of the transcripts gives.
const maxOutputHits = 200

// conversation is a session's transcript, read once.
type conversation struct {
	Turns []transcript.Turn `json:"turns"`
}

func (s *Server) outputRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/output", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		q := r.URL.Query()
		sources, err := s.transcriptsOf(q["session"])
		if err != nil {
			s.reply(w, err, nil)
			return
		}
		found, err := s.transcripts.Search(r.Context(), sources, q.Get("text"), maxOutputHits)
		s.reply(w, err, found)
	})
	mux.HandleFunc("GET /api/sessions/{id}/transcript", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		kind, agent, err := s.agentOf(r.PathValue("id"))
		if err != nil {
			s.reply(w, err, nil)
			return
		}
		turns, err := s.transcripts.Read(r.Context(), kind, agent)
		s.reply(w, err, conversation{turns})
	})
}

// agentOf is the kind of a session, live or past, and its agent's own id.
func (s *Server) agentOf(id string) (session.Kind, string, error) {
	live, err := s.transcriptsOf([]string{id})
	if err == nil {
		return live[0].Kind, live[0].Agent, nil
	}
	if one, ok := s.past.Find(id); ok {
		return one.Kind, one.Agent, nil
	}
	return "", "", err
}

// transcriptsOf names the transcripts of live sessions; one that the core does
// not know is refused.
func (s *Server) transcriptsOf(ids []string) ([]transcript.Source, error) {
	live := s.backend.List()
	out := make([]transcript.Source, 0, len(ids))
	for _, id := range ids {
		i := slices.IndexFunc(live, func(info session.Info) bool { return info.ID == id })
		if i < 0 {
			return nil, fmt.Errorf("%w: %q", session.ErrNoSession, id)
		}
		out = append(out, transcript.Source{Session: id, Kind: live[i].Kind, Agent: live[i].Agent})
	}
	return out, nil
}

package ptyhost

import (
	"fmt"
	"log"
	"slices"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/session"
)

// stateVersion is the version of the session list this booster reads and
// writes.
const stateVersion = 1

// stateFile is the session list the host keeps for the next core.
type stateFile struct {
	Version  int      `json:"version"`
	Sessions []record `json:"sessions"`
}

// record is what the host keeps of a session to start it again after a
// core restart.
type record struct {
	ID      string       `json:"id"`
	Kind    session.Kind `json:"kind"`
	Dir     string       `json:"dir"`
	Agent   string       `json:"agent,omitempty"`
	Name    string       `json:"name,omitempty"`
	Size    session.Size `json:"size"`
	Started time.Time    `json:"started"`
	// The kalfa Agent and role, so a restored session keeps them.
	KalfaAgent string `json:"kalfaAgent,omitempty"`
	KalfaRole  string `json:"kalfaRole,omitempty"`
	StartedBy  string `json:"startedBy,omitempty"`
}

func recordOf(i session.Info) record {
	return record{ID: i.ID, Kind: i.Kind, Dir: i.Dir, Agent: i.Agent, Name: i.Name, Size: i.Size, Started: i.Started, KalfaAgent: i.KalfaAgent, KalfaRole: i.KalfaRole, StartedBy: i.StartedBy}
}

func (r record) info() session.Info {
	return session.Info{ID: r.ID, Kind: r.Kind, Dir: r.Dir, Agent: r.Agent, Name: r.Name, Size: r.Size, Started: r.Started, KalfaAgent: r.KalfaAgent, KalfaRole: r.KalfaRole, StartedBy: r.StartedBy}
}

// save writes the live sessions to the state file. While the host shuts down
// the file keeps the list as it was, for the next core.
func (h *Host) save() {
	if h.opts.StateFile == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.stopping {
		return
	}
	list := make([]record, 0, len(h.sessions))
	for _, s := range h.sessions {
		list = append(list, recordOf(s.snapshotInfo()))
	}
	slices.SortFunc(list, func(a, b record) int { return a.Started.Compare(b.Started) })
	if err := jsonfile.Write(h.opts.StateFile, stateFile{Version: stateVersion, Sessions: list}); err != nil {
		log.Printf("save the session list: %v", err)
	}
}

// load reads the session list the last core left.
func (h *Host) load() ([]record, error) {
	if h.opts.StateFile == "" {
		return nil, nil
	}
	var f stateFile
	if ok, err := jsonfile.Read(h.opts.StateFile, &f); err != nil || !ok {
		return nil, err
	}
	if f.Version != stateVersion {
		return nil, fmt.Errorf("%s: version %d, this booster reads version %d", h.opts.StateFile, f.Version, stateVersion)
	}
	return f.Sessions, nil
}

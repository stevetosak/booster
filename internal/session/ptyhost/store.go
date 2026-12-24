package ptyhost

import (
	"fmt"
	"log"
	"maps"
	"slices"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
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
	// Limits are the account's, since the resumed agents know them only after
	// their next answer.
	Limits *agentwork.Limits `json:"limits,omitempty"`
}

// record is what the host keeps of a session to start it again after a
// core restart.
type record struct {
	ID    string       `json:"id"`
	Kind  session.Kind `json:"kind"`
	Dir   string       `json:"dir"`
	Agent string       `json:"agent,omitempty"`
	Name  string       `json:"name,omitempty"`
	// WorkName and Brief are the last ones, so a restart changes neither.
	WorkName string         `json:"workName,omitempty"`
	Brief    *session.Brief `json:"brief,omitempty"`
	Size     session.Size   `json:"size"`
	Started  time.Time      `json:"started"`
	// The kalfa Agent and role, so a restored session keeps them.
	KalfaAgent string `json:"kalfaAgent,omitempty"`
	KalfaRole  string `json:"kalfaRole,omitempty"`
	StartedBy  string `json:"startedBy,omitempty"`
	// Work is the agent's, of the conversation that the next core resumes.
	Work *agentwork.Saved `json:"work,omitempty"`
	// Prompts wait for the agent's next turn; the resumed agent gets them.
	Prompts []savedPrompt `json:"prompts,omitempty"`
	// Question is what the agent's last text asks, which stays open.
	Question agentstate.Question `json:"question,omitzero"`
}

type savedPrompt struct {
	Text   string `json:"text"`
	Submit bool   `json:"submit"`
	Key    string `json:"key,omitempty"`
}

func recordOf(i session.Info) record {
	return record{ID: i.ID, Kind: i.Kind, Dir: i.Dir, Agent: i.Agent, Name: i.Name, WorkName: i.WorkName, Brief: i.Brief, Size: i.Size, Started: i.Started, KalfaAgent: i.KalfaAgent, KalfaRole: i.KalfaRole, StartedBy: i.StartedBy}
}

func (r record) info() session.Info {
	return session.Info{ID: r.ID, Kind: r.Kind, Dir: r.Dir, Agent: r.Agent, Name: r.Name, WorkName: r.WorkName, Brief: r.Brief, Size: r.Size, Started: r.Started, KalfaAgent: r.KalfaAgent, KalfaRole: r.KalfaRole, StartedBy: r.StartedBy}
}

// save writes the live sessions and the due main ones to the state file. While
// the host shuts down the file keeps the list as it was, for the next core.
func (h *Host) save() {
	if h.opts.StateFile == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.stopping {
		return
	}
	list := slices.AppendSeq(make([]record, 0, len(h.sessions)+len(h.due)), maps.Values(h.due))
	for _, s := range h.sessions {
		list = append(list, s.record())
	}
	slices.SortFunc(list, func(a, b record) int { return a.Started.Compare(b.Started) })
	if err := jsonfile.Write(h.opts.StateFile, stateFile{Version: stateVersion, Sessions: list, Limits: h.limits.At(time.Now())}); err != nil {
		log.Printf("save the session list: %v", err)
	}
}

// load reads what the last core left; nothing when there is no file.
func (h *Host) load() (f stateFile, err error) {
	if h.opts.StateFile == "" {
		return f, nil
	}
	if ok, err := jsonfile.Read(h.opts.StateFile, &f); err != nil || !ok {
		return stateFile{}, err
	}
	if f.Version != stateVersion {
		return stateFile{}, fmt.Errorf("%s: version %d, this booster reads version %d", h.opts.StateFile, f.Version, stateVersion)
	}
	return f, nil
}

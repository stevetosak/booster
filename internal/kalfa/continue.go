package kalfa

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// Continue here (kalfa's ADR 0004): the open Tasks whose session or code is on another
// machine of the Operator's, and the one command that goes on with such a Task on this one.

// Elsewhere is the work that the other machines have, as this machine's own files say it:
// it is as new as the last sync.
type Elsewhere struct {
	// Syncs says whether this machine syncs at all; if not, the rest is empty.
	Syncs    bool
	Machine  string // what the others call this one
	Works    []WorkElsewhere
	Problems []string // what kalfa could not read
}

// WorkElsewhere is one such Task.
type WorkElsewhere struct {
	ID      string `json:"id"`
	Project string `json:"project"` // the key of its repository
	Agent   string `json:"agent,omitempty"`
	Role    string `json:"role"` // of the session that goes on with it
	Goal    string `json:"goal"`
	Branch  string `json:"branch,omitempty"`
	Next    string `json:"next,omitempty"`
	// Folder is the main checkout here; none where booster has none.
	Folder string `json:"folder,omitempty"`
	// PartOf is the orchestrator's Task that has it as a part.
	PartOf string        `json:"partOf,omitempty"`
	From   MachineOfWork `json:"from"`
	// Code is nil for a Task with no branch.
	Code *CodeElsewhere `json:"code,omitempty"`
	// Session is the one here that had the Task before and goes on with it; nil where a new
	// one starts.
	Session *SessionBefore `json:"session,omitempty"`
	// Refused is why a click would be refused now, as far as kalfa knows without the remote.
	Refused *Refusal `json:"refused,omitempty"`
}

// MachineOfWork is the machine that has the work.
type MachineOfWork struct {
	Machine string `json:"machine"`
	// Synced is when its last sync came to its end, and Said when it last said how it
	// stands; nil where that is not known.
	Synced *time.Time `json:"synced,omitempty"`
	Said   *time.Time `json:"said,omitempty"`
	// InWork says whether a session was in work on it then; nil where that is not known.
	InWork *bool `json:"inWork,omitempty"`
}

// The states of the code on the other machine.
const (
	CodeComes   = "comes"
	CodeNone    = "none"    // nothing unfinished is known there
	CodeHeld    = "held"    // it did not go out; see Why
	CodeUnknown = "unknown" // it cannot be read here; see Why
)

// CodeElsewhere is what a click brings of the code, and what stays there.
type CodeElsewhere struct {
	State   string `json:"state"`
	Commits int    `json:"commits"`         // that origin does not have
	Edits   bool   `json:"edits"`           // whether changed files come
	Files   *int   `json:"files,omitempty"` // how many; nil from an older kalfa there
	// Untracked are the files that git does not track, and LeftOut those whose content
	// kalfa left out: they stay there.
	Untracked int    `json:"untracked"`
	LeftOut   int    `json:"leftOut"`
	Why       string `json:"why,omitempty"`
}

// SessionBefore is the session here that had the work before it went on elsewhere.
type SessionBefore struct {
	HostSession
	State string `json:"state,omitempty"` // idle, working or asking
}

// RefusedOther is the reason of a refusal that is none of kalfa's own. booster shows each
// one by its message, so it needs no list of them.
const RefusedOther = "other"

// Continued is what a click did.
type Continued struct {
	From string `json:"from,omitempty"` // the machine it was on; none with WasHere
	How  string `json:"how"`
	// Session is the one that has the Task now.
	Session HostSession `json:"session"`
	// Code is what came; nil when none did.
	Code *struct {
		Commits   int    `json:"commits"`
		Edits     bool   `json:"edits"`
		Files     *int   `json:"files,omitempty"`
		Untracked int    `json:"untracked"`
		LeftOut   int    `json:"leftOut"`
		Kept      string `json:"kept,omitempty"` // the ref with what the checkout here had before
	} `json:"code,omitempty"`
	Notes []string `json:"notes"` // for the Operator, a line each
}

// How a Task goes on here.
const (
	HowStarted = "started" // in a new session
	HowWentOn  = "went-on" // in the open one that had it before
	HowHere    = "here"    // it did already, so nothing was done
)

// continueTimeout is how long a click may take. It takes some seconds; kalfa waits for
// another run and for two remotes before it gives up.
const continueTimeout = 2 * time.Minute

// Elsewhere lists the work of the other machines. It asks no remote.
func (c *Client) Elsewhere(ctx context.Context) (Elsewhere, error) {
	stdout, err := c.runFor(ctx, defaultTimeout, outside, nil, "agents", "continue", "--json")
	switch {
	case isOff(err, "agents"), isOff(err, "sync"):
		return Elsewhere{}, nil
	case err != nil:
		return Elsewhere{}, orOld(err)
	}
	var doc struct {
		Syncs    bool            `json:"syncs"`
		Machine  string          `json:"machine"`
		Tasks    []WorkElsewhere `json:"tasks"`
		Problems []string        `json:"problems"`
	}
	if err := read(stdout, &doc, "agents continue"); err != nil || !doc.Syncs {
		return Elsewhere{}, err
	}
	return Elsewhere{Syncs: true, Machine: doc.Machine, Works: doc.Tasks, Problems: doc.Problems}, nil
}

// ContinueHere goes on here with the open Task id of the project with a key. A *Refusal
// says why not; nothing is half done then, and the same call goes on.
func (c *Client) ContinueHere(ctx context.Context, project, id string) (Continued, error) {
	stdout, err := c.runFor(ctx, continueTimeout, outside, nil, "agents", "continue", id, "--project", project, "--json")
	var ended *exitError
	if errors.As(err, &ended) && ended.code == 1 {
		var doc struct {
			Refused *Refusal `json:"refused"`
		}
		if read(ended.stdout, &doc, ended.what) == nil && doc.Refused != nil {
			return Continued{}, doc.Refused
		}
	}
	if err != nil {
		return Continued{}, orOld(err)
	}
	var out Continued
	if err := read(stdout, &out, "agents continue"); err != nil {
		return Continued{}, err
	}
	if out.How == "" || out.Session.ID == "" {
		return Continued{}, fmt.Errorf("kalfa agents continue did not say which session goes on with Task %s", id)
	}
	return out, nil
}

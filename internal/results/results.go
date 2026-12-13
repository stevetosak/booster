// Package results keeps the results that wait. The result of a kalfa Agent's
// work that ended (a worker's or an orchestrator's Task, a request) is a prompt
// of its own, which kalfa types through the host's queue (kalfa's ADR 0005).
// Only one that no session took, since none lived or the prompt was refused,
// waits: kalfa keeps it and gives it with the Operator's next prompt. booster
// keeps one line of it, to tell the Operator that it waits.
//
// A result is for the session that started the work. When that one does not
// live it is for the Agent's main session, the live one or the next one that
// starts. Who that is, is worked out from the live sessions each time, as
// kalfa does it, so a session that ends in the meantime loses none.
package results

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"os"
	"slices"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/oneline"
	"github.com/stevetosak/booster/internal/session"
)

// ErrInvalid means a result with no text, or with no Agent's name.
var ErrInvalid = errors.New("invalid result")

const (
	// keep is how long a result waits; kalfa forgets its own after as long.
	keep = 30 * 24 * time.Hour
	// maxText is how many characters a result's line may have.
	maxText = 300
)

// Result is one that waits, as kalfa left it.
type Result struct {
	ID    string `json:"id"`
	Agent string `json:"agent"`
	// Session is the one that started the work; none when that was outside
	// booster.
	Session string    `json:"session,omitempty"`
	Text    string    `json:"text"` // one line
	At      time.Time `json:"at"`
	// SeenIn is the session in which the Operator saw that it waits. When it
	// waits for another one since, they did not see that yet.
	SeenIn string `json:"seenIn,omitempty"`
}

// Waiting is a result with the one that it waits for now.
type Waiting struct {
	ID    string `json:"id"`
	Agent string `json:"agent"`
	// Session is the live session whose next prompt brings it; none while it
	// waits for a main session to start.
	Session string `json:"session,omitempty"`
	// Main says that it waits for the Agent's main session.
	Main bool   `json:"main"`
	Text string `json:"text"`
	// Seen says that the Operator opened that session since it waits.
	Seen bool `json:"seen"`
}

// For finds the live session that gets a result of an Agent's work, as kalfa
// does: the one that started the work, else the first main session of the
// Agent; "" while none lives. main says that the Agent's main session gets it,
// also one that is yet to start. No agent listens in a shell.
func For(agent, starter string, live []session.Info) (id string, main bool) {
	isMain := func(s session.Info) bool { return s.KalfaAgent == agent && s.KalfaRole == kalfa.RoleMain }
	if i := slices.IndexFunc(live, isMain); i >= 0 {
		id = live[i].ID
	}
	if starter != "" && starter != id && slices.ContainsFunc(live, func(s session.Info) bool { return s.ID == starter && s.Kind != session.KindShell }) {
		return starter, false
	}
	return id, true
}

// waiting is r with the one that gets it.
func (r Result) waiting(live []session.Info) Waiting {
	w := Waiting{ID: r.ID, Agent: r.Agent, Text: r.Text}
	w.Session, w.Main = For(r.Agent, r.Session, live)
	w.Seen = w.Session != "" && w.Session == r.SeenIn
	return w
}

type file struct {
	Results []Result `json:"results"`
}

// Store holds the results that wait and writes each change to its file at
// once, so that the next core has them.
type Store struct {
	path     string
	onChange func()
	now      func() time.Time

	mu      sync.Mutex
	results []Result // the oldest first
}

// Open reads the results at path; there is no file before the first one. A
// file that cannot be read is kept beside it and the list starts empty, so
// that the core still starts. onChange runs after each change; it must not
// block.
func Open(path string, onChange func()) (*Store, error) {
	if onChange == nil {
		onChange = func() {}
	}
	s := &Store{path: path, onChange: onChange, now: time.Now}
	var f file
	if _, err := jsonfile.Read(path, &f); err != nil {
		aside := fmt.Sprintf("%s.bad-%d", path, time.Now().Unix())
		if rerr := os.Rename(path, aside); rerr != nil {
			return nil, errors.Join(err, rerr)
		}
		log.Printf("results: %v; the file is kept as %s and the list starts empty", err, aside)
	}
	s.results = f.Results
	return s, nil
}

// Add keeps a new result for the session, or with none for the Agent's main
// session. A session that does not live is no fault.
func (s *Store) Add(agent, session, text string) error {
	if agent == "" {
		return fmt.Errorf("%w: it names no Agent", ErrInvalid)
	}
	if err := kalfa.CheckAgent(agent, ""); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalid, err)
	}
	r := Result{ID: newID(), Agent: agent, Session: session, Text: oneline.Of(text, maxText), At: s.now()}
	if r.Text == "" {
		return fmt.Errorf("%w: it has no text", ErrInvalid)
	}
	return s.change(func(all []Result) []Result { return append(all, r) })
}

// Waiting gives the results that wait, the oldest first, each with the one of
// the live sessions that it waits for.
func (s *Store) Waiting(live []session.Info) []Waiting {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Waiting, 0, len(s.results))
	for _, r := range s.kept(s.results) {
		out = append(out, r.waiting(live))
	}
	return out
}

// Saw marks the results that wait for the session id as seen: the Operator opened
// it.
func (s *Store) Saw(id string, live []session.Info) error {
	return s.change(func(all []Result) []Result {
		for i := range all {
			if all[i].waiting(live).Session == id {
				all[i].SeenIn = id
			}
		}
		return all
	})
}

// Given takes away the results that wait for the session id: its agent got a
// prompt, and kalfa gives them with it.
func (s *Store) Given(id string, live []session.Info) error {
	return s.change(func(all []Result) []Result {
		return slices.DeleteFunc(all, func(r Result) bool { return r.waiting(live).Session == id })
	})
}

// change applies edit to a copy of the results, writes the outcome and only
// then keeps it, so that the list and the file agree. Nothing is written when
// nothing changed.
func (s *Store) change(edit func([]Result) []Result) error {
	s.mu.Lock()
	next := s.kept(edit(slices.Clone(s.results)))
	same := slices.Equal(next, s.results)
	var err error
	if !same {
		if err = jsonfile.Write(s.path, file{Results: next}); err == nil {
			s.results = next
		}
	}
	s.mu.Unlock()
	if err == nil && !same {
		s.onChange()
	}
	return err
}

func (s *Store) kept(all []Result) []Result {
	since := s.now().Add(-keep)
	out := make([]Result, 0, len(all))
	for _, r := range all {
		if r.At.After(since) {
			out = append(out, r)
		}
	}
	return out
}

func newID() string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

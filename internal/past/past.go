// Package past keeps every session that ended, for good, so that the Operator
// can see what it did: the session host forgets a session at its end, and the
// activity log (package activity) keeps one for some days only. What a row
// cannot find later it says itself: the agent's own id of the conversation,
// which names its transcript, and the Project, the branch and the kalfa Task
// that the session worked on, since its worktree goes after the merge.
//
// The file has one line of JSON per session and is only ever appended to, so a
// year of sessions costs no more at each end than a day of them, and a build
// that does not know a field loses none. Of two lines with one id the later one
// counts. The core keeps the file per instance; an older booster does not look
// at it.
package past

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

// Session is a session that ended.
type Session struct {
	ID   string       `json:"id"`
	Kind session.Kind `json:"kind"`
	Dir  string       `json:"dir"`
	// Agent is the agent's own id of its last conversation; none for a shell,
	// and for a session from before booster kept it whose transcript is not
	// certain.
	Agent      string    `json:"agent,omitempty"`
	Name       string    `json:"name,omitempty"`     // what the Operator named it
	Title      string    `json:"title,omitempty"`    // what its program called itself last
	WorkName   string    `json:"workName,omitempty"` // the last name of its work
	KalfaAgent string    `json:"kalfaAgent,omitempty"`
	KalfaRole  string    `json:"kalfaRole,omitempty"`
	StartedBy  string    `json:"startedBy,omitempty"`
	Started    time.Time `json:"started"`
	Ended      time.Time `json:"ended"`
	// Brief is the last that was said of what it was about.
	Brief *session.Brief `json:"brief,omitempty"`
	Place
	// Verdict is how the close of its Task answered the finish line, and Result
	// its proof, or why not, on one line. Both are empty until that is known: for
	// a session that its own close ended at once, for another one once kalfa told
	// it (Settle).
	Verdict kalfa.Verdict `json:"verdict,omitempty"`
	Result  string        `json:"result,omitempty"`
}

// Place is where a session worked at its end; each part is empty where that was
// not known.
type Place struct {
	Project string `json:"project,omitempty"` // by its name in booster
	Branch  string `json:"branch,omitempty"`
	Task    string `json:"task,omitempty"` // the id of its kalfa Task
}

func (p Place) Or(known Place) Place {
	if p.Project == "" || p.Project == known.Project {
		p.Project, p.Branch = known.Project, cmp.Or(p.Branch, known.Branch)
	}
	p.Task = cmp.Or(p.Task, known.Task)
	return p
}

// Of is a session that ended at that time.
func Of(s session.Info, ended time.Time) Session {
	out := Session{
		ID: s.ID, Kind: s.Kind, Dir: s.Dir, Agent: s.Agent, Name: s.Name, Title: s.Title, WorkName: s.WorkName,
		KalfaAgent: s.KalfaAgent, KalfaRole: s.KalfaRole, StartedBy: s.StartedBy, Started: s.Started, Ended: ended, Brief: s.Brief,
	}
	if s.Finished != nil {
		out.Task, out.Verdict, out.Result = s.Finished.Task, kalfa.Holds, s.Finished.Text
	}
	return out
}

// Info is the session as it was while it lived, without what its agent did.
func (s Session) Info() session.Info {
	return session.Info{ID: s.ID, Kind: s.Kind, Dir: s.Dir, Agent: s.Agent, Name: s.Name, Title: s.Title, WorkName: s.WorkName, KalfaAgent: s.KalfaAgent, KalfaRole: s.KalfaRole, StartedBy: s.StartedBy, Started: s.Started}
}

// Store holds the sessions that ended and appends each to its file. A nil Store
// is empty and keeps nothing.
type Store struct {
	path string

	mu       sync.Mutex
	sessions []Session // the first ended first
}

// Open reads the file at path; there is none before the first session ended. A
// line that cannot be read is left out and stays in the file: these rows are for
// the Operator to look at, so a fault in them must not keep the core from
// starting.
func Open(path string) *Store {
	s := &Store{path: path}
	b, err := os.ReadFile(path)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			log.Printf("past: %v", err)
		}
		return s
	}
	faults := 0
	for line := range bytes.Lines(b) {
		var one Session
		if line = bytes.TrimSpace(line); len(line) == 0 {
			continue
		}
		if json.Unmarshal(line, &one) != nil || one.ID == "" {
			faults++ // its text is the Operator's, so it does not go to the log
			continue
		}
		s.put(one)
	}
	if faults > 0 {
		log.Printf("past: %d line(s) of %s cannot be read and are left out", faults, path)
	}
	return s
}

// put takes a session in its place; the lock is held, or no one else has the
// Store yet. A session comes back with its id, so it can end more than once, and
// its last end counts.
func (s *Store) put(one Session) {
	if slices.ContainsFunc(s.sessions, func(had Session) bool { return had.ID == one.ID && had.Ended.After(one.Ended) }) {
		return
	}
	s.sessions = slices.DeleteFunc(s.sessions, func(had Session) bool { return had.ID == one.ID })
	at, _ := slices.BinarySearchFunc(s.sessions, one, func(x, y Session) int {
		if c := x.Ended.Compare(y.Ended); c != 0 {
			return c
		}
		return -1 // after those that ended at the same moment
	})
	s.sessions = slices.Insert(s.sessions, at, one)
}

// Add keeps a session that ended. One that cannot be written stays in memory.
func (s *Store) Add(one Session) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.keep(one)
}

// keep puts a session in its place and writes it; the lock is held.
func (s *Store) keep(one Session) {
	s.put(one)
	if err := s.append(one); err != nil {
		log.Printf("past: %v", err)
	}
}

// change changes what is kept of a session that ended before.
func (s *Store) change(id string, to func(*Session)) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if i := s.index(id); i >= 0 {
		one := s.sessions[i]
		to(&one)
		s.keep(one)
	}
}

func (s *Store) index(id string) int {
	return slices.IndexFunc(s.sessions, func(one Session) bool { return one.ID == id })
}

// Placed keeps where a session worked. The Task that its own close named stays.
func (s *Store) Placed(id string, at Place) {
	s.change(id, func(one *Session) {
		at.Task = cmp.Or(one.Task, at.Task)
		one.Place = at
	})
}

// SetBrief keeps what a session that ended before was about.
func (s *Store) SetBrief(id string, b *session.Brief) {
	s.change(id, func(one *Session) { one.Brief = b })
}

// Settle keeps what came of the work of a session that ended before.
func (s *Store) Settle(id string, verdict kalfa.Verdict, result string) {
	s.change(id, func(one *Session) { one.Verdict, one.Result = verdict, result })
}

// TakeOver keeps the sessions of the activity log that the Store does not have:
// all of them at the first start of a booster with a Store, and at a later one
// those that ended while an older booster ran. conversation gives the agent's
// own id for a row, which the log does not have, or "" where it is not certain;
// one that fits several sessions is certain for none. It returns how many
// sessions were new and for how many of them the conversation is known.
func (s *Store) TakeOver(rows []activity.Session, conversation func(Session) string) (added, known int) {
	if s == nil {
		return 0, 0
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	claims := map[string]int{}
	ended := map[string]time.Time{}
	for _, had := range s.sessions {
		claims[had.Agent]++
		ended[had.ID] = had.Ended
	}
	var fresh []Session
	for _, r := range rows {
		if at, ok := ended[r.ID]; ok && !at.Before(r.Ended) {
			continue
		}
		one := Of(r.Info(), r.Ended)
		one.Agent = conversation(one)
		claims[one.Agent]++
		fresh = append(fresh, one)
	}
	if len(fresh) == 0 {
		return 0, 0
	}
	for i := range fresh {
		if claims[fresh[i].Agent] > 1 {
			fresh[i].Agent = ""
		}
		if fresh[i].Agent != "" {
			known++
		}
		s.put(fresh[i])
	}
	if err := s.append(fresh...); err != nil {
		log.Printf("past: %v", err) // the next start takes them over again
	}
	return len(fresh), known
}

// append writes the sessions at the end of the file, as one write that is on the
// disk when it returns. After a write that a crash cut, the next one begins on a
// line of its own. The lock is held.
func (s *Store) append(all ...Session) error {
	if s.path == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o700); err != nil {
		return err
	}
	f, err := os.OpenFile(s.path, os.O_CREATE|os.O_RDWR|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	var lines bytes.Buffer
	if st, err := f.Stat(); err == nil && st.Size() > 0 {
		var last [1]byte
		if _, err := f.ReadAt(last[:], st.Size()-1); err != nil {
			return fmt.Errorf("%s: %w", s.path, err)
		}
		if last[0] != '\n' {
			lines.WriteByte('\n')
		}
	}
	out := json.NewEncoder(&lines) // it ends each value with a line break
	for _, one := range all {
		if err := out.Encode(one); err != nil {
			return err
		}
	}
	if _, err := f.Write(lines.Bytes()); err != nil {
		return err
	}
	return f.Sync()
}

// All are the sessions that ended, the first ended first.
func (s *Store) All() []Session {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.sessions)
}

// Find gives the session with that id.
func (s *Store) Find(id string) (Session, bool) {
	if s == nil {
		return Session{}, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if i := s.index(id); i >= 0 {
		return s.sessions[i], true
	}
	return Session{}, false
}

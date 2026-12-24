// Package activity keeps the part of the Activity feed that nothing else
// keeps: the sessions that ended, since the session host forgets them, and the
// moves of kalfa's request threads, since kalfa lists only the last one of
// each. Of the sessions that ended it also knows which ones finished their work
// and still have a row in the Agents tree (finished.go). The core keeps the log
// per instance in a file, so it outlives a restart of the core.
package activity

import (
	"errors"
	"fmt"
	"log"
	"os"
	"slices"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

// Kept is how long the log, and so the feed, goes back.
const Kept = 14 * 24 * time.Hour

// The most of each kind that the log keeps.
const (
	maxSessions = 200
	maxMoves    = 500
)

// Session is a session that ended.
type Session struct {
	ID         string       `json:"id"`
	Kind       session.Kind `json:"kind"`
	Dir        string       `json:"dir"`
	Name       string       `json:"name,omitempty"`     // what the Operator named it
	Title      string       `json:"title,omitempty"`    // what its program called itself last
	WorkName   string       `json:"workName,omitempty"` // the last name of its work
	KalfaAgent string       `json:"kalfaAgent,omitempty"`
	KalfaRole  string       `json:"kalfaRole,omitempty"`
	StartedBy  string       `json:"startedBy,omitempty"`
	Started    time.Time    `json:"started"`
	Ended      time.Time    `json:"ended"`
	// Finished is the work it did to its end, while its row stays in the
	// Agents tree, and Brief what the row says of it on hover.
	Finished *session.Finish `json:"finished,omitempty"`
	Brief    *session.Brief  `json:"brief,omitempty"`
}

// Info is the session as it was while it lived, without what its agent did.
func (s Session) Info() session.Info {
	return session.Info{ID: s.ID, Kind: s.Kind, Dir: s.Dir, Name: s.Name, Title: s.Title, WorkName: s.WorkName, Brief: s.Brief, KalfaAgent: s.KalfaAgent, KalfaRole: s.KalfaRole, StartedBy: s.StartedBy, Started: s.Started, Finished: s.Finished}
}

// Move is one move of a request thread.
type Move struct {
	Thread string    `json:"thread"`
	Verb   string    `json:"verb"` // as kalfa.Request's Last
	By     string    `json:"by"`
	At     time.Time `json:"at"`
}

type kept struct {
	Sessions []Session `json:"sessions"` // the last ended last
	Moves    []Move    `json:"moves"`    // the last one last
}

// Log keeps both in a file and writes it whole at each change. The zero Log
// has no file.
type Log struct {
	Now func() time.Time // the clock; time.Now when nil
	// OnChange, when set, runs after the rows of the finished sessions changed.
	// It must not block.
	OnChange func()

	mu   sync.Mutex
	path string
	kept kept
}

// Open reads the log at path; with no file it starts empty. A file that cannot
// be read is kept beside it, and the log starts empty.
func Open(path string) (*Log, error) {
	l := &Log{path: path}
	if _, err := jsonfile.Read(path, &l.kept); err != nil {
		aside := fmt.Sprintf("%s.bad-%d", path, time.Now().Unix())
		if rerr := os.Rename(path, aside); rerr != nil {
			return nil, errors.Join(err, rerr)
		}
		log.Printf("activity: %v; the file is kept as %s and the log starts empty", err, aside)
		l.kept = kept{}
	}
	return l, nil
}

// Ended keeps a session whose program ended, and returns it as it is kept. One
// that finished its work has a row from now on.
func (l *Log) Ended(s session.Info) Session {
	if endsRows(s) {
		l.takeAway(func(of Session) bool { return of.StartedBy == s.ID })
	}
	l.mu.Lock()
	at := l.time()
	if s.Stopped != nil {
		at = s.Stopped.At
	}
	one := Session{
		ID: s.ID, Kind: s.Kind, Dir: s.Dir, Name: s.Name, Title: s.Title, WorkName: s.WorkName, KalfaAgent: s.KalfaAgent, KalfaRole: s.KalfaRole, StartedBy: s.StartedBy, Started: s.Started, Ended: at, Finished: s.Finished, Brief: s.Brief,
	}
	l.kept.Sessions = append(l.kept.Sessions, one)
	l.save()
	l.mu.Unlock()
	if s.Finished != nil {
		l.changed()
	}
	return one
}

// SetBrief gives a session that ended what it was about: its last words became
// known after its end.
func (l *Log) SetBrief(id string, b *session.Brief) {
	l.mu.Lock()
	i := slices.IndexFunc(l.kept.Sessions, func(s Session) bool { return s.ID == id })
	if i >= 0 {
		l.kept.Sessions[i].Brief = b
		l.save()
	}
	l.mu.Unlock()
	if i >= 0 {
		l.changed()
	}
}

func (l *Log) changed() {
	if l.OnChange != nil {
		l.OnChange()
	}
}

// Saw keeps the moves that the threads, as kalfa lists them, show and that the
// log does not have: the request itself and the last one. A move that comes and
// goes between two reads of kalfa is missed.
func (l *Log) Saw(threads []kalfa.Request) {
	l.mu.Lock()
	defer l.mu.Unlock()
	changed := false
	for _, t := range threads {
		for _, m := range []Move{{Thread: t.ID, Verb: "request", By: t.From.Agent, At: t.Created}, {Thread: t.ID, Verb: t.Last.Verb, By: t.Last.By, At: t.Last.At}} {
			same := func(k Move) bool { return k.Thread == m.Thread && k.Verb == m.Verb && k.At.Equal(m.At) }
			// The request is the last move of a thread that is open, and kalfa
			// may write the two times a moment apart.
			if m.At.IsZero() || l.time().Sub(m.At) > Kept || slices.ContainsFunc(l.kept.Moves, same) ||
				m.Verb == "request" && slices.ContainsFunc(l.kept.Moves, func(k Move) bool { return k.Thread == m.Thread && k.Verb == "request" }) {
				continue
			}
			l.kept.Moves = append(l.kept.Moves, m)
			changed = true
		}
	}
	if changed {
		slices.SortStableFunc(l.kept.Moves, func(x, y Move) int { return x.At.Compare(y.At) })
		l.save()
	}
}

// Sessions are the sessions that ended, the last one last.
func (l *Log) Sessions() []Session {
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Clone(l.kept.Sessions)
}

// Moves are the threads' moves, the last one last.
func (l *Log) Moves() []Move {
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Clone(l.kept.Moves)
}

func (l *Log) time() time.Time {
	if l.Now != nil {
		return l.Now()
	}
	return time.Now()
}

// save drops what is too old or too much and writes the file. The lock is
// held. A log that cannot be written goes on in memory.
func (l *Log) save() {
	since := l.time().Add(-Kept)
	l.kept.Sessions = last(l.kept.Sessions, maxSessions, func(s Session) bool { return s.Ended.Before(since) })
	l.kept.Moves = last(l.kept.Moves, maxMoves, func(m Move) bool { return m.At.Before(since) })
	if l.path == "" {
		return
	}
	if err := jsonfile.Write(l.path, l.kept); err != nil {
		log.Printf("activity: %v", err)
	}
}

// last is the last max entries of list that are not old.
func last[T any](list []T, max int, old func(T) bool) []T {
	list = slices.DeleteFunc(list, old)
	return list[len(list)-min(len(list), max):]
}

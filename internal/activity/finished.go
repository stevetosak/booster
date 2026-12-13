package activity

import (
	"slices"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/results"
	"github.com/stevetosak/booster/internal/session"
)

// A session whose work is done keeps its row in the Agents tree after it ended,
// so that the Operator learns that it finished. The row goes when they look at
// the session that got the result, when they take it away, or after keepRow.
//
// The result of some sessions goes to one that the Operator does not talk to: a
// request session, which answers its thread, or an orchestrator. The Operator
// may never open it, so such a row goes at the latest with that session: its
// own work is over then, and it has a row of its own or the thread an end.

const (
	// keepRow is how long a row stays that nobody looked at: a week away from
	// the desk, and not longer, since the tree is long enough.
	keepRow = 7 * 24 * time.Hour
	// ownMove is how long after the end a look does not count. A window that
	// showed the session goes on to another one by itself when it ends, often
	// to the one that got the result.
	ownMove = time.Second
)

// Row is a session that finished its work (Info.Finished), while its row stays.
type Row struct {
	session.Info
	Ended time.Time
	// For is the live session that got the result, or that gets it now that
	// the one that did has ended; "" while the Agent has no main session.
	For string
}

// Finished are the rows that stay, the first ended first. live are the sessions
// that live now.
func (l *Log) Finished(live []session.Info) []Row {
	l.mu.Lock()
	defer l.mu.Unlock()
	var out []Row
	for _, s := range l.kept.Sessions {
		if s.Finished != nil && l.time().Sub(s.Ended) < keepRow {
			out = append(out, Row{Info: s.Info(), Ended: s.Ended, For: s.resultFor(live)})
		}
	}
	return out
}

// resultFor is the live session that has the result of s.
func (s Session) resultFor(live []session.Info) string {
	id, _ := results.For(s.KalfaAgent, s.StartedBy, live)
	return id
}

// Looked takes away the rows of which the Operator saw the result: they began to
// look at the session id, which got it. While prompts wait in that session the
// result may be one of them, so the look says nothing yet.
func (l *Log) Looked(id string, live []session.Info) {
	i := slices.IndexFunc(live, func(s session.Info) bool { return s.ID == id })
	if i < 0 || live[i].Waiting != nil {
		return
	}
	l.takeAway(func(s Session) bool { return l.time().Sub(s.Ended) >= ownMove && s.resultFor(live) == id })
}

// TakeAway takes away the row of the session id, if it has one.
func (l *Log) TakeAway(id string) {
	l.takeAway(func(s Session) bool { return s.ID == id })
}

// takeAway takes away the rows of the sessions that match.
func (l *Log) takeAway(match func(Session) bool) {
	l.mu.Lock()
	changed := false
	for i, s := range l.kept.Sessions {
		if s.Finished != nil && match(s) {
			l.kept.Sessions[i].Finished, changed = nil, true
		}
	}
	if changed {
		l.save()
	}
	l.mu.Unlock()
	if changed {
		l.changed()
	}
}

// endsRows says that the rows of the sessions that s started go with it: the
// Operator does not talk to s.
func endsRows(s session.Info) bool {
	return s.KalfaRole != "" && s.KalfaRole != kalfa.RoleMain
}

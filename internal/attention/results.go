package attention

import (
	"fmt"
	"slices"

	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/results"
)

// toldResults is what the watcher knows of the results that wait. Their
// notices are apart from those of the sessions' states: one for each session
// that results wait for, and one for each Agent whose main session gets them,
// also while none lives. Such a notice stays until the Operator looks at that
// session, or its next prompt brings the results.
type toldResults struct {
	waiting  []results.Waiting // of the last view, as sessions
	sessions []feed.Session
	// told has the results that each notice tells of, also one that is not due
	// yet.
	told map[Subject][]string
	// seen has, by result, the session in which the Operator saw it, since the
	// next view may have been made before that.
	seen map[string]string
}

func newToldResults() toldResults {
	return toldResults{told: map[Subject][]string{}, seen: map[string]string{}}
}

// tellResults holds a notice for the results that the Operator has not seen, and
// drops those of the others. The lock is held.
func (w *Watcher) tellResults() {
	told := w.results.told
	unseen := w.unseenResults()
	for about := range told {
		if len(unseen[about]) == 0 {
			delete(told, about)
			w.drop(about)
		}
	}
	for about, waiting := range unseen {
		ids := make([]string, 0, len(waiting))
		for _, r := range waiting {
			ids = append(ids, r.ID)
		}
		isNew := slices.ContainsFunc(ids, func(id string) bool { return !slices.Contains(told[about], id) })
		told[about] = ids
		if isNew {
			w.hold(resultsNotice(about, waiting, w.results.sessions))
		}
	}
}

// unseenResults sorts the results that the Operator has not seen by what their
// notice is about, and says of which sessions they see theirs now. The lock is
// held.
func (w *Watcher) unseenResults() map[Subject][]results.Waiting {
	before, seen, sees := w.results.seen, map[string]string{}, map[string]bool{}
	unseen := map[Subject][]results.Waiting{}
	for _, r := range w.results.waiting {
		switch {
		case r.Seen:
		case r.Session != "" && (before[r.ID] == r.Session || w.focused(r.Session)):
			seen[r.ID] = r.Session
			if before[r.ID] != r.Session {
				sees[r.Session] = true
			}
		default:
			unseen[subjectOf(r)] = append(unseen[subjectOf(r)], r)
		}
	}
	w.results.seen = seen
	for session := range sees {
		w.saw(session)
	}
	return unseen
}

// subjectOf names the Agent alone when its main session gets the result, so
// that the notice stays the same when that one starts.
func subjectOf(r results.Waiting) Subject {
	if r.Main {
		return Subject{Agent: r.Agent}
	}
	return Subject{Session: r.Session, Agent: r.Agent}
}

func resultsNotice(about Subject, waiting []results.Waiting, sessions []feed.Session) Notice {
	n := Notice{About: about, Title: about.Agent + " · main session"}
	if i := slices.IndexFunc(sessions, func(s feed.Session) bool { return s.ID == about.Session }); i >= 0 {
		n.Title = titleOf(sessions[i])
	}
	last := waiting[len(waiting)-1].Text
	if len(waiting) == 1 {
		n.Body = "A result waits: " + last
	} else {
		n.Body = fmt.Sprintf("%d results wait, the last: %s", len(waiting), last)
	}
	return n
}

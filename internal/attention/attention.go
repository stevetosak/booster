// Package attention decides what the Operator is told: that an agent waits
// for them, or that its turn ended, unless they look at that session.
package attention

import (
	"cmp"
	"context"
	"fmt"
	"path/filepath"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/session"
)

// Notice is one thing to tell. A session has at most one, so a new one takes
// the place of the last. A notice of no session ("") opens nothing and stays
// beside the others.
type Notice struct {
	Session string
	Title   string
	Body    string
	Urgent  bool // the agent waits for the Operator
}

// Notifier shows the notices. Its methods must not block.
type Notifier interface {
	Show(Notice)
	Withdraw(session string)
}

// Settle is how long a state must hold before it is told. Claude Code's title
// says that it stopped up to 0.1 s before its hook says that it asks
// something, and a state that passes at once is no news.
const Settle = time.Second

// Watcher follows the feed and the windows' focus.
type Watcher struct {
	notifier Notifier
	now      func() time.Time

	mu      sync.Mutex
	states  map[string]agentstate.State
	pending map[string]pending
	shown   map[string]bool
	focus   map[any]string // per window, the session the Operator looks at
}

type pending struct {
	notice Notice
	due    time.Time
}

func New(n Notifier) *Watcher { return newWatcher(n, time.Now) }

func newWatcher(n Notifier, now func() time.Time) *Watcher {
	return &Watcher{
		notifier: n, now: now,
		states: map[string]agentstate.State{}, pending: map[string]pending{}, shown: map[string]bool{}, focus: map[any]string{},
	}
}

// Run follows views until ctx ends.
func (w *Watcher) Run(ctx context.Context, views <-chan feed.View) {
	var timer <-chan time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case v := <-views:
			w.update(v)
		case <-timer:
		}
		timer = nil
		if wait, ok := w.tell(); ok {
			timer = time.After(wait)
		}
	}
}

// Focus says that the Operator looks at a session in a window, or at none
// (""). What was told of that session is withdrawn.
func (w *Watcher) Focus(window any, session string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if session == "" {
		delete(w.focus, window)
		return
	}
	w.focus[window] = session
	w.drop(session)
}

// update takes a new view.
func (w *Watcher) update(v feed.View) {
	w.mu.Lock()
	defer w.mu.Unlock()
	live := map[string]bool{}
	for _, s := range v.Sessions {
		if s.Status == nil {
			continue
		}
		live[s.ID] = true
		before, state := w.states[s.ID], s.Status.State
		if before == state {
			continue
		}
		w.states[s.ID] = state
		w.drop(s.ID)
		if state == agentstate.Waiting || before == agentstate.Working && state == agentstate.Idle {
			w.pending[s.ID] = pending{notice: noticeOf(s), due: w.now().Add(Settle)}
		}
	}
	for id := range w.states {
		if !live[id] {
			delete(w.states, id)
			w.drop(id)
		}
	}
}

// drop forgets what is to be told of a session and withdraws what was. The
// lock is held.
func (w *Watcher) drop(id string) {
	delete(w.pending, id)
	if w.shown[id] {
		delete(w.shown, id)
		w.notifier.Withdraw(id)
	}
}

// tell shows the notices that are due, and says how long until the next one.
func (w *Watcher) tell() (wait time.Duration, ok bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	now := w.now()
	for id, p := range w.pending {
		if left := p.due.Sub(now); left > 0 {
			if !ok || left < wait {
				wait, ok = left, true
			}
			continue
		}
		delete(w.pending, id)
		if !w.focused(id) {
			w.shown[id] = true
			w.notifier.Show(p.notice)
		}
	}
	return wait, ok
}

func (w *Watcher) focused(id string) bool {
	for _, session := range w.focus {
		if session == id {
			return true
		}
	}
	return false
}

func noticeOf(s feed.Session) Notice {
	n := Notice{Session: s.ID, Title: cmp.Or(s.Project, filepath.Base(s.Dir)), Urgent: s.Status.State == agentstate.Waiting}
	if label := cmp.Or(s.Name, s.Title); label != "" {
		n.Title += " · " + label
	}
	n.Body = agentName(s.Kind)
	switch {
	case !n.Urgent:
		n.Body += " ended its turn"
		if s.Status.Background > 0 {
			n.Body += fmt.Sprintf(", %d in the background", s.Status.Background)
		}
	case s.Status.Detail != "":
		n.Body += " waits: " + s.Status.Detail
	default:
		n.Body += " waits"
	}
	return n
}

// NotDelivered tells of the prompts that waited in a session whose program
// ended, since no one else knows of them. It is of no session, as that one is
// gone, and what is told of a session goes with it.
func NotDelivered(s session.Info) Notice {
	what := "a prompt was not delivered"
	if n := s.Waiting.Count; n > 1 {
		what = fmt.Sprintf("%d prompts were not delivered, the first", n)
	}
	return Notice{
		Title:  cmp.Or(s.Name, s.Title, filepath.Base(s.Dir)),
		Body:   fmt.Sprintf("%s ended; %s: %s", agentName(s.Kind), what, s.Waiting.First),
		Urgent: true,
	}
}

func agentName(k session.Kind) string {
	if k == session.KindClaude {
		return "Claude Code"
	}
	return string(k)
}

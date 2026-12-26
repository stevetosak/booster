// Package attention decides what the Operator is told: that an agent waits
// for them, that its turn ended, or that a result waits (package results),
// unless they look at that session, and what blocks the memory sync, unless a
// window shows it.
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

// Subject is what a notice is about, and what a click on it opens.
type Subject struct {
	Session string
	// Agent is set when the notice is about the results of that kalfa Agent
	// which wait for the session, or with no Session for its main session.
	Agent string
	// Sync is set when the notice is about what blocks the memory sync.
	Sync bool
}

// Notice is one thing to tell. A subject has at most one, so a new one takes
// the place of the last. A notice about nothing (the zero Subject) opens
// nothing and stays beside the others.
type Notice struct {
	About  Subject
	Title  string
	Body   string
	Urgent bool // the agent waits for the Operator
}

// Notifier shows the notices. Its methods must not block.
type Notifier interface {
	Show(Notice)
	Withdraw(Subject)
}

// Settle is how long a state must hold, or a result wait, before it is told.
// Claude Code's title says that it stopped up to 0.1 s before its hook says
// that it asks something, and what passes at once is no news: when the Operator
// closes a session, its results go to the main one, which the window then shows.
const Settle = time.Second

// Watcher follows the feed and the windows' focus.
type Watcher struct {
	notifier Notifier
	saw      func(session string)
	now      func() time.Time

	mu      sync.Mutex
	agents  map[string]agent
	pending map[Subject]pending
	shown   map[Subject]bool
	asks    map[string]bool // the sessions whose notice, to tell or told, is the question of the agent's last text
	focus   map[any]string  // per window, the session the Operator looks at
	results toldResults
}

type pending struct {
	notice Notice
	due    time.Time
}

// agent is what the Operator is told of by its changes.
type agent struct {
	state    agentstate.State // what its program does
	question string           // what its last text asks
}

// New makes a watcher. saw runs when the Operator looks at a session for which
// results wait that they did not see there yet; it must not call the Watcher.
func New(n Notifier, saw func(session string)) *Watcher { return newWatcher(n, saw, time.Now) }

func newWatcher(n Notifier, saw func(string), now func() time.Time) *Watcher {
	return &Watcher{
		notifier: n, saw: saw, now: now,
		agents: map[string]agent{}, pending: map[Subject]pending{}, shown: map[Subject]bool{}, asks: map[string]bool{}, focus: map[any]string{},
		results: newToldResults(),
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
	w.drop(Subject{Session: session})
	w.tellResults()
}

// update takes a new view.
func (w *Watcher) update(v feed.View) {
	w.mu.Lock()
	defer w.mu.Unlock()
	live := map[string]bool{}
	for _, s := range v.Sessions {
		if s.Status != nil {
			live[s.ID] = true
			w.follow(s)
		}
	}
	for id := range w.agents {
		if !live[id] {
			w.drop(Subject{Session: id})
			delete(w.agents, id)
		}
	}
	w.results.waiting, w.results.sessions = v.Results, v.Sessions
	w.tellResults()
}

// follow takes the state of an agent: the Operator is told when it begins to
// ask, its program or its text, and when its turn ends. A question of its text
// stays told while it stands, whatever the agent does meanwhile, and once: when
// the Operator saw it, only its mark in the window is left. The lock is held.
func (w *Watcher) follow(s feed.Session) {
	about := Subject{Session: s.ID}
	before, known := w.agents[s.ID]
	now := agent{state: s.Status.State, question: s.Shown.Question}
	if !known {
		// From before a restart of the core: it has its mark, and an update must
		// not sound once for each session that asks.
		before.question = now.question
	}
	if now == before {
		return
	}
	w.agents[s.ID] = now
	permission := now.state == agentstate.Waiting && before.state != agentstate.Waiting
	question := now.state != agentstate.Waiting && now.question != "" && now.question != before.question
	if w.asks[s.ID] && now.question == before.question && !permission {
		return
	}
	w.drop(about)
	if permission || question || before.state == agentstate.Working && now.state == agentstate.Idle {
		w.hold(noticeOf(s, permission || question))
	}
	if question {
		w.asks[s.ID] = true
	}
}

// hold keeps a notice until it is due. The lock is held.
func (w *Watcher) hold(n Notice) {
	w.pending[n.About] = pending{notice: n, due: w.now().Add(Settle)}
}

// drop forgets what is to be told of a subject and withdraws what was. The
// lock is held.
func (w *Watcher) drop(about Subject) {
	delete(w.pending, about)
	if about.Agent == "" {
		delete(w.asks, about.Session)
	}
	if w.shown[about] {
		delete(w.shown, about)
		w.notifier.Withdraw(about)
	}
}

// tell shows the notices that are due, and says how long until the next one.
func (w *Watcher) tell() (wait time.Duration, ok bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	now := w.now()
	for about, p := range w.pending {
		if left := p.due.Sub(now); left > 0 {
			if !ok || left < wait {
				wait, ok = left, true
			}
			continue
		}
		if w.focused(about.Session) {
			w.drop(about)
			continue
		}
		delete(w.pending, about)
		w.shown[about] = true
		w.notifier.Show(p.notice)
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

// titleOf says which session a notice is about.
func titleOf(s feed.Session) string {
	title := cmp.Or(s.Project, filepath.Base(s.Dir))
	if label := s.Called(); label != "" {
		title += " · " + label
	}
	return title
}

// noticeOf says that the agent asks something, or that its turn ended.
func noticeOf(s feed.Session, asks bool) Notice {
	n := Notice{About: Subject{Session: s.ID}, Title: titleOf(s), Urgent: asks}
	n.Body = agentName(s.Kind)
	switch {
	case !asks:
		n.Body += " ended its turn"
		if s.Shown.Background > 0 {
			n.Body += fmt.Sprintf(", %d in the background", s.Shown.Background)
		}
	case s.Status.State != agentstate.Waiting:
		n.Body += " asks: " + s.Shown.Question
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
		Title:  cmp.Or(s.Called(), filepath.Base(s.Dir)),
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

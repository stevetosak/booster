// Package feed tells what is open now: the Projects, the sessions, each
// session with the Project it is in, the finished ones that still have a row in
// the Agents tree, the results that wait for a session, the cards of the Board,
// and the repositories of kalfa's Agents that are no Project here. The core
// pushes it to the windows and watches it for what the Operator should be told.
//
// A session's state comes from the session host at once. The Projects come
// from git, which takes some 5 ms each, so the feed reads them side by side
// with the pushes and only when something asks for it.
package feed

import (
	"context"
	"reflect"
	"slices"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/results"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/sorter"
)

// View is what is open at one moment. Its subscribers share it and must not
// change it.
type View struct {
	Projects []project.Detail `json:"projects"` // in the registry's order
	Sessions []Session        `json:"sessions"` // the first started first
	Finished []Finished       `json:"finished"` // the first ended first
	Cards    []cardwork.Card  `json:"cards"`    // of the Board, in its order, with their work
	Topics   []cards.Topic    `json:"topics"`   // the first made first
	// CardProblems are what the Operator should know of where the cards lie.
	CardProblems []string          `json:"cardProblems"`
	Sort         sorter.State      `json:"sort"`    // of Inbox
	Results      []results.Waiting `json:"results"` // the oldest first
	// Offers are the repositories of kalfa's Agents that no Project has.
	Offers []offers.Offer `json:"offers"`
	// Limits are the account's usage limits; none until an agent reported
	// them.
	Limits *agentwork.Limits `json:"limits,omitempty"`
	// Notices says what keeps the desktop notifications from the Operator; nil
	// for nothing.
	Notices *NoticeFault `json:"notices,omitempty"`
	// Error says why the Projects cannot be read; the list is then the last
	// one that could.
	Error string `json:"error,omitempty"`
}

// NoticeFault is why the Operator gets no desktop notifications.
type NoticeFault struct {
	Why string `json:"why"`
	// Settings is the address of the system's settings that change it.
	Settings string `json:"settings"`
}

// Session is a live session and the worktree it is in.
type Session struct {
	session.Info
	Project  string `json:"project,omitempty"`  // none for a folder in no Project
	Worktree string `json:"worktree,omitempty"` // its checkout
	Branch   string `json:"branch,omitempty"`
}

// Finished is a session that ended since its work was done, while its row stays
// in the Agents tree (see package activity).
type Finished struct {
	Session
	Ended time.Time `json:"ended"`
	// For is the live session that got its result; none while the Agent has no
	// main session.
	For string `json:"for,omitempty"`
}

// Sources is what the feed is made from.
type Sources struct {
	Sessions func() []session.Info
	// Finished gives the finished sessions, for the ones that live; none
	// without it.
	Finished func([]session.Info) []activity.Row
	Projects func() (project.Overview, error)
	// Cards gives the cards, with the work that the sessions do; none without it.
	Cards  func([]session.Info, []project.Detail) []cardwork.Card
	Topics func() []cards.Topic // none without it
	// CardProblems gives what is wrong with the cards' files; none without it.
	CardProblems func() []string
	Sort         func() sorter.State // none without it
	// Results gives the results that wait, for the sessions that live; none
	// without it.
	Results func([]session.Info) []results.Waiting
	// Offers gives the repositories that no Project has; none without it.
	Offers  func([]project.Detail) []offers.Offer
	Limits  func() *agentwork.Limits // none without it
	Notices func() *NoticeFault      // none without it
}

const (
	// settle gathers changes that come together into one view.
	settle = 50 * time.Millisecond
	// startTick is how often the feed looks at sessions while one starts: an
	// agent that reports nothing changes its state by the time alone.
	startTick = time.Second
	// firstWait is how long the first view waits for the first read of the
	// Projects. Before it ends, every session would be in no Project, and a
	// window would take the Projects for gone; a git that hangs must not keep
	// the sessions from the window.
	firstWait = 3 * time.Second
)

// Feed makes the views. Run must run for it to make any.
type Feed struct {
	src       Sources
	sessions  chan struct{} // the sessions may have changed
	projects  chan struct{} // the Projects should be read again
	firstWait time.Duration

	mu   sync.Mutex
	last *View
	subs map[chan View]struct{}
}

func New(src Sources) *Feed {
	return &Feed{src: src, sessions: make(chan struct{}, 1), projects: make(chan struct{}, 1), firstWait: firstWait, subs: map[chan View]struct{}{}}
}

// Changed says that the sessions, live or finished, the results, the cards, their
// sort or the offers may have changed, or what keeps the notifications away. It
// does not block.
func (f *Feed) Changed() { poke(f.sessions) }

// Refresh asks for the Projects to be read again. It does not block.
func (f *Feed) Refresh() { poke(f.projects) }

func poke(c chan struct{}) {
	select {
	case c <- struct{}{}:
	default: // one is waiting already
	}
}

// Subscribe gives the last view and then each new one; a subscriber that
// falls behind gets only the newest. stop ends it.
func (f *Feed) Subscribe() (views <-chan View, stop func()) {
	c := make(chan View, 1)
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.last != nil {
		c <- *f.last
	}
	f.subs[c] = struct{}{}
	return c, func() {
		f.mu.Lock()
		defer f.mu.Unlock()
		delete(f.subs, c)
	}
}

// Run makes views until ctx ends.
func (f *Feed) Run(ctx context.Context) {
	type reading struct {
		overview project.Overview
		err      error
	}
	var (
		read     = make(chan reading, 1)
		running  bool // a read of the Projects runs
		again    bool // another one was asked for meanwhile
		projects = []project.Detail{}
		fault    string
		known    []string // the sessions at the last look
		// The first view waits for the first read, or until this fires.
		first = time.After(f.firstWait)
	)
	start := func() {
		if running {
			again = true
			return
		}
		running = true
		go func() {
			o, err := f.src.Projects()
			read <- reading{o, err}
		}()
	}
	start()
	for {
		sessions := f.src.Sessions()
		// A new session may be in a worktree the last read did not have.
		if ids := idsOf(sessions); !slices.Equal(ids, known) {
			known = ids
			start()
		}
		if first == nil {
			f.publish(View{Projects: projects, Sessions: place(sessions, projects), Finished: f.finished(sessions, projects), Cards: f.cards(sessions, projects), Topics: listOf(f.src.Topics), CardProblems: listOf(f.src.CardProblems), Sort: f.sort(), Results: f.results(sessions), Offers: f.offers(projects), Limits: f.limits(), Notices: f.notices(), Error: fault})
		}

		var tick <-chan time.Time
		if slices.ContainsFunc(sessions, starting) {
			tick = time.After(startTick)
		}
		select {
		case <-ctx.Done():
			return
		case <-f.sessions:
			select {
			case <-ctx.Done():
				return
			case <-time.After(settle):
			}
		case <-tick:
		case <-first:
			first = nil
		case <-f.projects:
			start()
		case r := <-read:
			running, first = false, nil
			if r.err != nil {
				fault = r.err.Error()
			} else {
				projects, fault = append([]project.Detail{}, r.overview.Projects...), "" // in JSON a list is never null
			}
			if again {
				again = false
				start()
			}
		}
	}
}

// listOf reads a source that may be absent; in JSON a list is never null.
func listOf[T any](source func() []T) []T {
	if source == nil {
		return []T{}
	}
	return append([]T{}, source()...)
}

func (f *Feed) sort() sorter.State {
	if f.src.Sort == nil {
		return sorter.State{}
	}
	return f.src.Sort()
}

func (f *Feed) finished(sessions []session.Info, projects []project.Detail) []Finished {
	out := []Finished{} // in JSON a list is never null
	if f.src.Finished == nil {
		return out
	}
	for _, r := range f.src.Finished(sessions) {
		out = append(out, Finished{Session: placeOne(r.Info, projects), Ended: r.Ended, For: r.For})
	}
	return out
}

func (f *Feed) cards(sessions []session.Info, projects []project.Detail) []cardwork.Card {
	if f.src.Cards == nil {
		return []cardwork.Card{}
	}
	return append([]cardwork.Card{}, f.src.Cards(sessions, projects)...) // in JSON a list is never null
}

func (f *Feed) results(sessions []session.Info) []results.Waiting {
	if f.src.Results == nil {
		return []results.Waiting{}
	}
	return append([]results.Waiting{}, f.src.Results(sessions)...) // in JSON a list is never null
}

func (f *Feed) offers(projects []project.Detail) []offers.Offer {
	if f.src.Offers == nil {
		return []offers.Offer{}
	}
	return append([]offers.Offer{}, f.src.Offers(projects)...) // in JSON a list is never null
}

func (f *Feed) limits() *agentwork.Limits {
	if f.src.Limits == nil {
		return nil
	}
	return f.src.Limits()
}

func (f *Feed) notices() *NoticeFault {
	if f.src.Notices == nil {
		return nil
	}
	return f.src.Notices()
}

// publish hands v to the subscribers when it differs from the last view.
func (f *Feed) publish(v View) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.last != nil && reflect.DeepEqual(*f.last, v) {
		return
	}
	f.last = &v
	for c := range f.subs {
		select { // only the newest view counts
		case <-c:
		default:
		}
		c <- v
	}
}

func place(sessions []session.Info, projects []project.Detail) []Session {
	out := make([]Session, 0, len(sessions))
	for _, info := range sessions {
		out = append(out, placeOne(info, projects))
	}
	return out
}

func placeOne(info session.Info, projects []project.Detail) Session {
	s := Session{Info: info}
	if i, j := project.Locate(info.Dir, projects); i >= 0 {
		w := projects[i].Worktrees[j]
		s.Project, s.Worktree, s.Branch = projects[i].Name, w.Dir, w.Branch
	}
	return s
}

func idsOf(sessions []session.Info) []string {
	ids := make([]string, 0, len(sessions))
	for _, s := range sessions {
		ids = append(ids, s.ID)
	}
	return ids
}

func starting(s session.Info) bool {
	return s.Status != nil && s.Status.State == agentstate.Starting
}

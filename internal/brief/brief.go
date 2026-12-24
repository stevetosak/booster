// Package brief says in two sentences what the work of an agent's session is for
// and where it stands (session.Info.Brief), for whoever rests on its row. The
// goal of a kalfa Task is a page of rules, and many sessions have no Task, so a
// short run of a small model (package headless) writes them: from what kalfa
// says of the work, and from the end of the agent's conversation.
//
// A run starts when a turn ends, when the agent asks the Operator in the middle
// of one, and once in the first turn, which can be the whole work. Else the words
// get old in a long turn, and a look at them (Briefer.Look) brings new ones.
//
// What a run reads is the Operator's private text, and what it writes comes from
// that, so neither goes to the log, to an error or to a run's arguments.
package brief

import (
	"context"
	"log"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/headless"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/transcript"
)

const (
	// lookAgain is how old the words on an agent that works may get before a look
	// at them brings new ones.
	lookAgain = 2 * time.Minute
	// first is how long after its first prompt a session gets its first words: by
	// then kalfa has its Task and the agent has read what its work is.
	first = time.Minute
	// timeout ends a run that hangs; one takes some 4 s.
	timeout = 45 * time.Second
)

// Options are what a Briefer works with.
type Options struct {
	Sessions func() []session.Info
	// Work gives what kalfa says of a session's work.
	Work func(session.Info) Work
	// Said gives the end of a session's conversation.
	Said func(context.Context, session.Info) (transcript.End, error)
	// Set gives a session its brief, also one that ended a moment ago; nil takes
	// it away.
	Set func(id string, b *session.Brief)
	// On says whether the Operator wants briefs; nil for yes.
	On func() bool
	// Limits are the account's usage limits; nil, or a nil one, for none known.
	Limits func() *agentwork.Limits
	// Program is Claude Code's program; "" for claude on the core's PATH.
	Program string
	// Env is the runs' environment, the login shell's; headless.Env says what is
	// removed from it.
	Env []string
	// Dir is an empty folder of the core's, where the runs stand.
	Dir string
	// Timeout ends a run that hangs, and First is the time from a session's first
	// prompt to its first words; 0 for the defaults.
	Timeout, First time.Duration
	Now            func() time.Time // the clock; time.Now when nil
}

// Briefer writes the briefs while Run runs, with one run of the model at a time.
type Briefer struct {
	opts Options
	wake chan struct{}

	mu   sync.Mutex
	line []session.Info // those that wait for a run, as they were then; the next one first
	runs string         // the session whose run goes on; "" for none
	// began is when the last run of a session began, also of one that failed.
	began map[string]time.Time
	// last is the text with which an agent ended its last turn: the transcript can
	// be a moment behind.
	last map[string]string
	// all says that each session with no brief is to get one.
	all bool
}

// New returns a Briefer.
func New(opts Options) *Briefer {
	if opts.On == nil {
		opts.On = func() bool { return true }
	}
	if opts.Limits == nil {
		opts.Limits = func() *agentwork.Limits { return nil }
	}
	if opts.Program == "" {
		opts.Program = headless.Program
	}
	if opts.Timeout == 0 {
		opts.Timeout = timeout
	}
	if opts.First == 0 {
		opts.First = first
	}
	if opts.Now == nil {
		opts.Now = time.Now
	}
	opts.Env = headless.Env(opts.Env)
	return &Briefer{opts: opts, wake: make(chan struct{}, 1), began: map[string]time.Time{}, last: map[string]string{}, all: true}
}

// Changed says that the settings may have changed. It does not block.
func (b *Briefer) Changed() {
	b.mu.Lock()
	b.all = true
	b.mu.Unlock()
	b.woken()
}

func (b *Briefer) woken() {
	select {
	case b.wake <- struct{}{}:
	default: // one is waiting already
	}
}

// Heard takes what the agent of a session reported.
func (b *Briefer) Heard(id string, r agentstate.Report) {
	switch r.Event {
	case agentstate.Started: // another conversation, as after /clear
		b.mu.Lock()
		delete(b.last, id)
		b.mu.Unlock()
	case agentstate.Prompted:
		if s, ok := b.live(id); ok && s.Brief == nil {
			time.AfterFunc(b.opts.First, func() { b.first(id) })
		}
	case agentstate.Finished, agentstate.Asked:
		s, ok := b.live(id)
		if !ok {
			return
		}
		b.mu.Lock()
		if r.Event == agentstate.Finished {
			b.last[id] = r.Text
		}
		b.put(s, false)
		b.mu.Unlock()
		b.woken()
	}
}

// first gives a session its first words, unless a run began for it already.
func (b *Briefer) first(id string) {
	s, ok := b.live(id)
	if !ok || s.Brief != nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.began[id].IsZero() {
		b.put(s, false)
		b.woken()
	}
}

// Look says that the Operator rests on a session's row, and tells whether new
// words come. They do when those that stand there are old, before the words of
// the sessions that nobody looks at.
func (b *Briefer) Look(id string) (come bool) {
	s, ok := b.live(id)
	if !ok || s.Status == nil || !b.mayRun() {
		return false
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	waits := slices.ContainsFunc(b.line, func(w session.Info) bool { return w.ID == id })
	if !waits && !b.isOld(s) {
		return b.runs == id
	}
	b.put(s, true)
	b.woken()
	return true
}

func (b *Briefer) mayRun() bool { return b.opts.On() && !b.opts.Limits().NearlyUsed() }

// isOld says that the agent went on since the last run; the lock is held.
func (b *Briefer) isOld(s session.Info) bool {
	last := b.began[s.ID]
	if s.Brief != nil && s.Brief.At.After(last) {
		last = s.Brief.At // of the core before this one
	}
	if last.IsZero() || s.Status.Since.After(last) {
		return true
	}
	return (s.Brief == nil || s.Status.State == agentstate.Working) && b.opts.Now().Sub(last) >= lookAgain
}

// put gives a session a place in the line, in the place of the one it has; the
// lock is held.
func (b *Briefer) put(s session.Info, first bool) {
	i := slices.IndexFunc(b.line, func(w session.Info) bool { return w.ID == s.ID })
	switch {
	case first && i >= 0:
		b.line = slices.Insert(slices.Delete(b.line, i, i+1), 0, s)
	case first:
		b.line = slices.Insert(b.line, 0, s)
	case i >= 0:
		b.line[i] = s
	default:
		b.line = append(b.line, s)
	}
}

// live is a session that lives and runs an agent.
func (b *Briefer) live(id string) (session.Info, bool) {
	all := b.opts.Sessions()
	i := slices.IndexFunc(all, func(s session.Info) bool { return s.ID == id && s.Kind != session.KindShell })
	if i < 0 {
		return session.Info{}, false
	}
	return all[i], true
}

// Run writes the briefs as the reports and the looks come, until ctx ends.
func (b *Briefer) Run(ctx context.Context) {
	for ctx.Err() == nil {
		if s, ok := b.next(); ok {
			b.write(ctx, s)
			continue
		}
		select {
		case <-ctx.Done():
		case <-b.wake:
		}
	}
}

// next is the session for which a run starts now; ok is false for none. While no
// run may start those in the line wait.
func (b *Briefer) next() (s session.Info, ok bool) {
	sessions, on, mayRun := b.opts.Sessions(), b.opts.On(), b.mayRun()
	b.mu.Lock()
	defer b.mu.Unlock()
	b.runs = ""
	if !on {
		b.line, b.all = nil, true // those with none get one once it is on again
		b.takeAway(sessions)
		return s, false
	}
	b.forget(sessions)
	if b.all {
		b.all = false
		for _, s := range sessions {
			if s.Kind != session.KindShell && s.Brief == nil && b.began[s.ID].IsZero() {
				b.put(s, false)
			}
		}
	}
	if !mayRun || len(b.line) == 0 {
		return s, false
	}
	s, b.line = b.line[0], b.line[1:]
	if i := slices.IndexFunc(sessions, func(l session.Info) bool { return l.ID == s.ID }); i >= 0 {
		s = sessions[i] // it went on while it waited
	}
	b.began[s.ID], b.runs = b.opts.Now(), s.ID
	return s, true
}

// takeAway takes the briefs away: with none to come they would stay as they are
// for good.
func (b *Briefer) takeAway(sessions []session.Info) {
	for _, s := range sessions {
		if s.Brief != nil {
			b.opts.Set(s.ID, nil)
		}
		delete(b.began, s.ID)
	}
}

// forget drops what is kept of sessions that ended, but for those in the line.
func (b *Briefer) forget(sessions []session.Info) {
	stays := map[string]bool{}
	for _, s := range slices.Concat(sessions, b.line) {
		stays[s.ID] = true
	}
	for id := range b.began {
		if !stays[id] {
			delete(b.began, id)
		}
	}
	for id := range b.last {
		if !stays[id] {
			delete(b.last, id)
		}
	}
}

// write runs the model for a session and gives it the answer. After a run that
// fails the session keeps what it has: its next turn, or a look, brings the next
// run.
func (b *Briefer) write(ctx context.Context, s session.Info) {
	began := b.opts.Now()
	q, ok := b.questionOf(ctx, s)
	if !ok {
		return // nothing was said in it yet
	}
	started := time.Now()
	a, why := b.ask(ctx, q)
	if ctx.Err() != nil {
		return // the core stops
	}
	var says sentences
	if why == "" {
		if says, ok = sentencesIn(a.Text); !ok {
			why = "its answer has not the two sentences"
		}
	}
	if why != "" {
		log.Printf("briefs: session %s keeps what it has: %s", s.ID, why)
		return
	}
	if says.Task == "" || strings.EqualFold(says.Task, q.Present) {
		says.Task = q.Present
	}
	if b.opts.On() {
		b.opts.Set(s.ID, &session.Brief{Task: says.Task, Status: says.Status, At: began})
	}
	log.Printf("briefs: session %s has new ones (%.1f s, %d tokens in, %d out)", s.ID, time.Since(started).Seconds(), a.Usage.In, a.Usage.Out)
}

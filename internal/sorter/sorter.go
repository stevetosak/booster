// Package sorter sorts the Inbox of the Board some minutes after the
// Operator's last note, so that it does not pile up: an agent, a headless and
// read-only run of Claude Code, puts the new cards in topics, says what each is
// about, and marks what is there twice or built already for the Operator to
// confirm. It starts no work.
//
// The run cannot write. It gets the cards on its standard input and answers
// with JSON, which is checked here and applied by package cards under the rules
// that hold for every agent. The cards are the Operator's private text, so
// nothing of them, and nothing that the run says, goes to the log, to an error
// or to the run's arguments.
package sorter

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/headless"
	"github.com/stevetosak/booster/internal/project"
)

const (
	// After is how long after the last new note a sort starts.
	After = 5 * time.Minute
	// timeout ends a run that hangs; one over twenty notes took a minute and a
	// half at most.
	timeout = 10 * time.Minute
	// A sort that failed is tried again after firstPause, twice as long after
	// each more, up to longestPause. A new note brings it forward.
	firstPause   = time.Hour
	longestPause = 24 * time.Hour
	// look is the longest wait between two looks at the clock: a timer stands
	// still while the laptop sleeps.
	look = time.Minute
)

var (
	// ErrRunning means that a sort runs now.
	ErrRunning = errors.New("a sort runs already")
	// ErrNothing means that no card is new.
	ErrNothing = errors.New("nothing is new since the last sort")
)

// State is what the Board says of the sort.
type State struct {
	// Last is when the last sort read the cards: what was written since is new.
	Last *time.Time `json:"last,omitempty"`
	// Next is when the next one starts by itself; none when nothing is new or
	// the Operator switched it off.
	Next    *time.Time `json:"next,omitempty"`
	Running bool       `json:"running"`
	// Failed is the last sort, when it failed.
	Failed *Failure `json:"failed,omitempty"`
}

// Failure is a sort whose run, or one of its two, changed nothing.
type Failure struct {
	At  time.Time `json:"at"`
	Why string    `json:"why"` // a few words for the Operator
}

// Options are what a Sorter works with.
type Options struct {
	Cards    *cards.Store
	Projects func() (project.Overview, error)
	// After is how long after the last new note a sort starts by itself; 0 for
	// never.
	After time.Duration
	// On says whether the Operator wants it by itself; nil for yes.
	On func() bool
	// Choice gives the model and the effort of a run that starts now; nil, or
	// an empty field, for Default.
	Choice func() headless.Choice
	// Program is Claude Code's program; "" for claude on the core's PATH.
	Program string
	// Env is the runs' environment, the login shell's; headless.Env says what
	// is removed from it.
	Env []string
	// Dir is an empty folder of the core's, where the runs stand.
	Dir string
	// Timeout ends a run that hangs; 0 for ten minutes.
	Timeout time.Duration
	// OnChange runs after each change of the State; it must not block.
	OnChange func()
}

// Default is the model and the effort of a run. Over the same twenty notes
// Sonnet found the groups and the marks that Opus found, for less than half of
// the plan.
var Default = headless.Choice{Model: "sonnet", Effort: "medium"}

// Sorter sorts, one run at a time, while Run runs.
type Sorter struct {
	opts Options
	now  func() time.Time
	wake chan struct{}

	mu      sync.Mutex
	asked   bool // the Operator does not want to wait
	running bool
	failed  *Failure
	fails   int       // in a row
	read    time.Time // when the sort that failed read the cards
}

// New returns a Sorter.
func New(opts Options) *Sorter {
	if opts.Program == "" {
		opts.Program = headless.Program
	}
	if opts.Timeout == 0 {
		opts.Timeout = timeout
	}
	if opts.OnChange == nil {
		opts.OnChange = func() {}
	}
	opts.Env = headless.Env(opts.Env)
	return &Sorter{opts: opts, now: time.Now, wake: make(chan struct{}, 1)}
}

// Changed says that the cards or the settings may have changed. It does not
// block.
func (s *Sorter) Changed() {
	select {
	case s.wake <- struct{}{}:
	default: // one is waiting already
	}
}

// State gives where the sort stands.
func (s *Sorter) State() State {
	sorted := s.opts.Cards.News().Sorted
	s.mu.Lock()
	defer s.mu.Unlock()
	st := State{Running: s.running, Failed: s.failed}
	if !sorted.IsZero() {
		st.Last = &sorted
	}
	if due := s.due(); !s.running && !due.IsZero() {
		st.Next = &due
	}
	return st
}

// Now sorts without the wait, also when the Operator switched it off by itself, and
// also the new cards of their other machines.
func (s *Sorter) Now() error {
	count := s.opts.Cards.News().All
	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case s.running || s.asked:
		return ErrRunning
	case count == 0:
		return ErrNothing
	}
	s.asked = true
	s.Changed()
	return nil
}

// due is when the next sort starts by itself, the zero time for none: for the new
// cards of this machine, since each one sorts its own. Called with s.mu held.
func (s *Sorter) due() time.Time {
	if s.opts.After <= 0 || s.opts.On != nil && !s.opts.On() {
		return time.Time{}
	}
	news := s.opts.Cards.News()
	switch {
	case news.Own == 0:
		return time.Time{}
	case s.failed != nil && !news.Newest.After(s.read):
		return s.failed.At.Add(pause(s.fails))
	}
	// Round takes the monotonic clock off, which stands still while the laptop
	// sleeps.
	return news.Newest.Round(0).Add(s.opts.After)
}

// pause is how long after so many failures in a row a sort is tried again.
func pause(fails int) time.Duration {
	p := firstPause
	for ; fails > 1 && p < longestPause; fails-- {
		p *= 2
	}
	return min(p, longestPause)
}

// Run sorts when it is time, until ctx ends. It returns once the run that it
// started has ended too.
func (s *Sorter) Run(ctx context.Context) {
	for ctx.Err() == nil {
		wait, begin, byHand := s.begin()
		if begin {
			s.opts.OnChange()
			s.end(ctx, s.sort(ctx, byHand))
			s.opts.OnChange()
			continue
		}
		select {
		case <-ctx.Done():
		case <-s.wake:
			s.opts.OnChange()
		case <-time.After(wait):
		}
	}
}

// begin says whether a sort starts now, and whether the Operator asked for it, else
// how long to wait for the next look.
func (s *Sorter) begin() (wait time.Duration, begin, byHand bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	due := s.due()
	wait = look
	if !due.IsZero() {
		wait = min(due.Sub(s.now().Round(0)), look)
	}
	if !s.asked && (due.IsZero() || wait > 0) {
		return wait, false, false
	}
	byHand = s.asked
	s.asked, s.running = false, true
	return 0, true, byHand
}

// outcome is how a sort went: why is "" when every answer was applied.
type outcome struct {
	read time.Time
	why  string
}

func (s *Sorter) end(ctx context.Context, o outcome) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.running = false
	switch {
	case ctx.Err() != nil: // the core stops; the next one sorts
	case o.why == "":
		s.failed, s.fails = nil, 0
	default:
		s.failed, s.read = &Failure{At: s.now().Round(0), Why: o.why}, o.read
		s.fails++
	}
}

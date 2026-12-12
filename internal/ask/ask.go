// Package ask answers the Operator's questions about the code of a checkout.
// A question runs Claude Code headless (claude -p) in the checkout, read-only:
// it reads files and runs read-only commands such as git log, and changes
// nothing. A checkout has one thread. A question about a quote starts a new
// one and ends the run of the old one; a follow-up goes on in the same run,
// which waits for one for a while after each answer, or resumes the
// conversation in a new run once that one ended.
package ask

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/shellenv"
)

// Quote is the code a thread is about.
type Quote struct {
	// Path is the file's path in the checkout, slash-separated.
	Path string `json:"path"`
	// From and To are the first and last line, from 1.
	From     int    `json:"from"`
	To       int    `json:"to"`
	Text     string `json:"text"`
	Language string `json:"language"`
}

// Tool is a tool use of a turn, as the Operator reads it.
type Tool struct {
	Name   string `json:"name"`
	Detail string `json:"detail"`
}

// State is where a turn stands.
type State string

const (
	Asking  State = "asking"
	Done    State = "done"
	Stopped State = "stopped"
	Failed  State = "failed"
)

// Turn is a question and its answer.
type Turn struct {
	Question string `json:"question"`
	// Answer is the answer's markdown, so far while the turn is asking.
	Answer string `json:"answer"`
	Tools  []Tool `json:"tools"`
	State  State  `json:"state"`
	// Error says why a turn failed.
	Error string `json:"error,omitempty"`
	// Seconds is how long the turn took, once it ended.
	Seconds int `json:"seconds"`

	started time.Time
}

// Thread is a checkout's conversation.
type Thread struct {
	// ID tells a new thread from the one it replaced.
	ID      string `json:"id"`
	Project string `json:"project"`
	Dir     string `json:"dir"`
	// Quote is nil for a thread that began with a question alone.
	Quote *Quote `json:"quote"`
	Turns []Turn `json:"turns"`
	// Running is whether a run waits for a follow-up; when none does, a
	// follow-up resumes the conversation in a new one.
	Running bool `json:"running"`
}

// Event is a change of a checkout's thread: the whole thread, or text that a
// turn's answer grows by.
type Event struct {
	Type string `json:"type"` // "thread" or "text"
	// Thread is the whole thread; absent when the checkout has none.
	Thread *Thread `json:"thread,omitempty"`
	// Turn is the index of the turn whose answer grows by Text.
	Turn int    `json:"turn"`
	Text string `json:"text,omitempty"`
}

var (
	// ErrBusy means the thread's last question is still being answered.
	ErrBusy = errors.New("the last question is still being answered")
	// ErrInvalid means the question or its quote cannot be asked.
	ErrInvalid = errors.New("invalid question")
	// ErrClosed means Ask has stopped.
	ErrClosed = errors.New("Ask has stopped")
)

// The longest question and quote, in bytes: a prompt, not a file to read.
const (
	maxQuestion = 16 << 10
	maxQuote    = 128 << 10
)

// idle is how long a run waits for a follow-up after its last answer.
const idle = 10 * time.Minute

// watchBuffer is how many events a watcher may lag behind; one that lags more
// is let go, and sees the whole thread when it watches again.
const watchBuffer = 1024

// Options configure an Asker.
type Options struct {
	// Program is Claude Code's program; "" for claude on the core's PATH.
	Program string
	// Env is the runs' environment, the login shell's; the variables of the
	// terminal or agent session the core runs in are removed from it.
	Env []string
	// Idle is how long a run waits for a follow-up; 0 for ten minutes.
	Idle time.Duration
	// Choice gives the model and the effort of a run that starts now; nil,
	// or an empty field, for Opus at medium effort.
	Choice func() Choice
}

// Choice is the model and the effort of a run, as Claude Code's --model and
// --effort name them.
type Choice struct {
	Model  string
	Effort string
}

// choice is the Choice of a run that starts now, with the defaults filled in.
func (o Options) choice() Choice {
	var c Choice
	if o.Choice != nil {
		c = o.Choice()
	}
	if c.Model == "" {
		c.Model = "opus"
	}
	if c.Effort == "" {
		c.Effort = "medium"
	}
	return c
}

// Asker holds the threads of the checkouts, by their folder.
type Asker struct {
	program string
	env     []string
	idle    time.Duration
	opts    Options

	mu       sync.Mutex
	threads  map[string]*thread
	watchers map[string]map[*watcher]struct{}
	closed   bool
	runs     sync.WaitGroup
}

type thread struct {
	Thread
	run *run // nil when no run waits
	// session is Claude Code's session of the conversation, once a run
	// began it.
	session string
}

type watcher struct{ events chan Event }

// New returns an Asker.
func New(opts Options) *Asker {
	if opts.Program == "" {
		opts.Program = "claude"
	}
	if opts.Idle == 0 {
		opts.Idle = idle
	}
	return &Asker{
		program: opts.Program, env: shellenv.WithoutIdentity(opts.Env), idle: opts.Idle, opts: opts,
		threads: map[string]*thread{}, watchers: map[string]map[*watcher]struct{}{},
	}
}

// Ask asks a question in the checkout dir of project. A question with a quote,
// or the first one, starts a new thread; any other is a follow-up. A run that
// fails to start fails the turn: the thread says why.
func (a *Asker) Ask(project, dir string, quote *Quote, question string) error {
	question = strings.TrimSpace(question)
	switch {
	case question == "":
		return fmt.Errorf("%w: the question is empty", ErrInvalid)
	case len(question) > maxQuestion:
		return fmt.Errorf("%w: the question is longer than %d KiB", ErrInvalid, maxQuestion>>10)
	case quote != nil && strings.TrimSpace(quote.Text) == "":
		return fmt.Errorf("%w: the quote is empty", ErrInvalid)
	case quote != nil && len(quote.Text) > maxQuote:
		return fmt.Errorf("%w: the quote is longer than %d KiB; select less", ErrInvalid, maxQuote>>10)
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.closed {
		return ErrClosed
	}
	th := a.threads[dir]
	if th != nil && quote == nil && th.asking() {
		return ErrBusy
	}
	if th == nil || quote != nil {
		if th != nil && th.run != nil {
			th.run.end()
		}
		th = &thread{Thread: Thread{ID: newID(), Project: project, Dir: dir, Quote: quote}}
		a.threads[dir] = th
	}
	th.Turns = append(th.Turns, Turn{Question: question, Tools: []Tool{}, State: Asking, started: time.Now()})
	// A run that is ending (it waited too long) goes its way; a new run
	// resumes the conversation.
	if r := th.run; r != nil && !r.ending.Load() {
		r.idle.Stop()
		a.send(th)
		go r.ask(question)
		return nil
	}
	text := question
	if th.session == "" { // the conversation has not begun: the quote goes with the question
		text = prompt(th.Quote, question)
	}
	if err := a.start(th, text); err != nil {
		a.finish(th, Failed, err.Error())
	}
	return nil
}

// Stop stops the answer to the last question of the checkout dir. The turn
// keeps what it has so far.
func (a *Asker) Stop(dir string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if th := a.threads[dir]; th != nil && th.asking() && th.run != nil {
		th.run.interrupt()
	}
}

// Watch returns the events of the checkout dir's thread, the whole thread
// first, and the function that ends the watch. The channel closes when the
// watcher lags too far behind or Ask stops.
func (a *Asker) Watch(dir string) (<-chan Event, func()) {
	w := &watcher{events: make(chan Event, watchBuffer)}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.closed {
		close(w.events)
		return w.events, func() {}
	}
	ev := Event{Type: "thread"}
	if th := a.threads[dir]; th != nil {
		ev.Thread = th.clone()
	}
	w.events <- ev
	if a.watchers[dir] == nil {
		a.watchers[dir] = map[*watcher]struct{}{}
	}
	a.watchers[dir][w] = struct{}{}
	return w.events, func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		if _, ok := a.watchers[dir][w]; ok {
			delete(a.watchers[dir], w)
			close(w.events)
		}
	}
}

// Close ends every run and every watch, and asks nothing more.
func (a *Asker) Close() {
	a.mu.Lock()
	a.closed = true
	for _, th := range a.threads {
		if th.run != nil {
			th.run.end()
		}
	}
	for dir, ws := range a.watchers {
		for w := range ws {
			close(w.events)
		}
		delete(a.watchers, dir)
	}
	a.mu.Unlock()
	a.runs.Wait()
}

// asking is whether the last turn waits for its answer.
func (th *thread) asking() bool {
	return len(th.Turns) > 0 && th.Turns[len(th.Turns)-1].State == Asking
}

// last is the last turn.
func (th *thread) last() *Turn {
	return &th.Turns[len(th.Turns)-1]
}

// finish ends the last turn, when it still asks. Called with a.mu held.
func (a *Asker) finish(th *thread, state State, why string) {
	if !th.asking() {
		return
	}
	t := th.last()
	t.State, t.Error = state, why
	t.Seconds = int(time.Since(t.started).Round(time.Second) / time.Second)
	a.send(th)
}

// send gives the whole thread to its watchers. Called with a.mu held.
func (a *Asker) send(th *thread) {
	a.broadcast(th.Dir, Event{Type: "thread", Thread: th.clone()})
}

// broadcast gives ev to the watchers of dir; one whose buffer is full is let
// go. Called with a.mu held.
func (a *Asker) broadcast(dir string, ev Event) {
	for w := range a.watchers[dir] {
		select {
		case w.events <- ev:
		default:
			delete(a.watchers[dir], w)
			close(w.events)
		}
	}
}

// current is whether r is the run of the thread that is the checkout's now.
// Called with a.mu held.
func (a *Asker) current(th *thread, r *run) bool {
	return a.threads[th.Dir] == th && th.run == r
}

func (th *thread) clone() *Thread {
	c := th.Thread
	if th.Quote != nil {
		q := *th.Quote
		c.Quote = &q
	}
	c.Turns = slices.Clone(th.Turns)
	for i := range c.Turns {
		c.Turns[i].Tools = slices.Clone(c.Turns[i].Tools)
	}
	return &c
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

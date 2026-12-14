// Package naming gives each agent's session the name of the work that it does
// now (session.Info.WorkName). Claude Code makes its own title once, from the
// first prompt, so a session that lives for days keeps the subject of its first
// hour.
//
// The name comes from what kalfa says of the work, where it says something: a
// card, a Task or a request thread. A main session, and one of the Operator's
// with no Task, is named by what the Operator asked it last: a short run of a
// small model (package headless) gets their last prompts and says whether the
// name still fits. A prompt that a program typed starts no run. The name that the
// Operator gave a session stands before both, and while it stands no run starts.
//
// The prompts are the Operator's private text and the names are made from them,
// so neither goes to the log, to an error or to a run's arguments.
package naming

import (
	"context"
	"log"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/headless"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

const (
	// minWords is how many words a prompt has that can say what the work is; one
	// with fewer ("yes", "continue") starts no run and is not kept.
	minWords = 4
	// maxPrompts is how many of the last prompts a run gets.
	maxPrompts = 3
	// maxPrompt is how many characters of a prompt are kept, and maxAnswer how
	// many of the end of the agent's last text, where its question stands.
	maxPrompt = 400
	maxAnswer = 600
	// maxGiven is how many characters of a card's title, or of what a thread
	// asks, name a session; the thread's is a whole sentence.
	maxGiven = 60
	// nearlyUsed is the percentage of one of the account's limits from which on
	// no run starts: what is left is the Operator's.
	nearlyUsed = 95
	// timeout ends a run that hangs; one takes some 3 s.
	timeout = 45 * time.Second
)

// Options are what a Namer works with.
type Options struct {
	Sessions func() []session.Info
	// WorkNames gives the names that come from kalfa (cardwork.Deck.WorkNames).
	WorkNames func([]session.Info, []project.Detail) map[string]string
	// Set gives a session another name of its work, "" to take it away.
	Set func(id, name string)
	// On says whether sessions are named by the Operator's prompts; nil for yes.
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
	// Timeout ends a run that hangs; 0 for the default.
	Timeout time.Duration
}

// Namer names the sessions while Run runs, with one run of the model at a time.
type Namer struct {
	opts Options
	wake chan struct{}

	mu      sync.Mutex
	talks   map[string]*talk // by the session's id
	running bool
}

// talk is what the Operator and an agent said last in one conversation.
type talk struct {
	prompts []string // the Operator's own, the newest last
	answer  string   // the end of the agent's last text
	fresh   bool     // no run has seen the newest prompt
}

// New returns a Namer.
func New(opts Options) *Namer {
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
	opts.Env = headless.Env(opts.Env)
	return &Namer{opts: opts, wake: make(chan struct{}, 1), talks: map[string]*talk{}}
}

// Changed says that the settings or what kalfa says may have changed; not each
// such change makes another view. It does not block.
func (n *Namer) Changed() {
	select {
	case n.wake <- struct{}{}:
	default: // one is waiting already
	}
}

// Heard takes what the agent of a session reported; own says that a prompt which
// the Operator typed began its turn. It does not block.
func (n *Namer) Heard(id string, r agentstate.Report, own bool) {
	n.mu.Lock()
	defer n.mu.Unlock()
	switch r.Event {
	case agentstate.Started:
		// Another conversation, as after /clear. The name stays until a prompt in
		// it says something else, since the work often goes on.
		delete(n.talks, id)
	case agentstate.Prompted:
		words := wordsOf(r.Prompt)
		if !own || len(strings.Fields(words)) < minWords {
			return
		}
		t := n.talk(id)
		t.prompts = append(t.prompts, middleCut(words, maxPrompt))
		t.prompts = t.prompts[max(0, len(t.prompts)-maxPrompts):]
		t.fresh = true
		n.Changed()
	case agentstate.Finished:
		if text := strings.Join(strings.Fields(r.Text), " "); text != "" {
			n.talk(id).answer = endOf(text, maxAnswer)
		}
	}
}

// talk is the one of a session; the lock is held.
func (n *Namer) talk(id string) *talk {
	if n.talks[id] == nil {
		n.talks[id] = &talk{}
	}
	return n.talks[id]
}

// Run names the sessions as the views and the Operator's prompts come, until ctx
// ends. It returns once a run that it started has ended too.
func (n *Namer) Run(ctx context.Context, views <-chan feed.View) {
	var runs sync.WaitGroup
	defer runs.Wait()
	var projects []project.Detail
	for {
		select {
		case <-ctx.Done():
			return
		case v := <-views:
			projects = v.Projects
		case <-n.wake:
		}
		sessions := n.opts.Sessions()
		names := n.opts.WorkNames(sessions, projects)
		n.give(sessions, names)
		if s, q, ok := n.next(sessions, names, projects); ok {
			runs.Go(func() {
				n.name(ctx, s, q)
				n.mu.Lock()
				n.running = false
				n.mu.Unlock()
				n.Changed() // another session may wait for its run
			})
		}
	}
}

// give gives the sessions the names that need no run.
func (n *Namer) give(sessions []session.Info, names map[string]string) {
	on := n.opts.On()
	for _, s := range sessions {
		name, hasWork := names[s.ID]
		switch {
		case hasWork:
			if name = firstWords(name, maxGiven); name != s.WorkName {
				n.opts.Set(s.ID, name)
			}
		case !on && byPrompts(s) && s.WorkName != "":
			n.opts.Set(s.ID, "") // it would stay as it is now for good
		}
	}
}

// next is the session for which a run starts now, with its question; ok is false
// for none. A session that waits is looked at again with the next view.
func (n *Namer) next(sessions []session.Info, names map[string]string, projects []project.Detail) (id string, q question, ok bool) {
	mayRun := n.opts.On() && !nearLimit(n.opts.Limits())
	n.mu.Lock()
	defer n.mu.Unlock()
	live := map[string]bool{}
	for _, s := range sessions {
		live[s.ID] = true
		t := n.talks[s.ID]
		if ok || n.running || !mayRun || t == nil || !t.fresh || s.Name != "" || names[s.ID] != "" || !byPrompts(s) {
			continue
		}
		t.fresh, n.running = false, true
		id, q, ok = s.ID, questionOf(s, t, projects), true
	}
	for gone := range n.talks {
		if !live[gone] {
			delete(n.talks, gone)
		}
	}
	return id, q, ok
}

// byPrompts says that a session is one that the Operator leads, so that their
// prompts say what it works on.
func byPrompts(s session.Info) bool {
	return s.Kind != session.KindShell && (s.KalfaRole == "" || s.KalfaRole == kalfa.RoleMain)
}

func nearLimit(l *agentwork.Limits) bool {
	if l == nil {
		return false
	}
	near := func(w *agentwork.Window) bool { return w != nil && w.Percent >= nearlyUsed }
	return near(l.FiveHour) || near(l.SevenDay)
}

// name runs the model for a session and gives it the name that it found. A run
// that fails changes nothing: the next prompt brings the next run.
func (n *Namer) name(ctx context.Context, id string, q question) {
	began := time.Now()
	a, why := n.ask(ctx, q)
	if ctx.Err() != nil {
		return // the core stops
	}
	name, ok := "", false
	if why == "" {
		if name, ok = nameIn(a.Text); !ok {
			why = "its answer is no name"
		}
	}
	if why != "" {
		log.Printf("names: session %s keeps its name: %s", id, why)
		return
	}
	says := "keeps its name"
	if name != "" && name != q.Present {
		says = "has another name"
		if n.opts.On() {
			n.opts.Set(id, name)
		}
	}
	log.Printf("names: session %s %s (%.1f s, %d tokens in, %d out)", id, says, time.Since(began).Seconds(), a.Usage.In, a.Usage.Out)
}

// firstWords is the beginning of a text on one line, cut between two words.
func firstWords(text string, max int) string {
	line := strings.Join(strings.Fields(text), " ")
	r := []rune(line)
	if len(r) <= max {
		return line
	}
	cut := string(r[:max]) // one character goes for the mark, or a space does
	if i := strings.LastIndexByte(cut, ' '); i > 0 {
		cut = cut[:i]
	} else {
		cut = string(r[:max-1])
	}
	return strings.TrimRight(cut, " ,;:.") + "…"
}

// repositoryOf is what stands beside the name already: the Project, else the
// folder.
func repositoryOf(s session.Info, projects []project.Detail) string {
	if i, _ := project.Locate(s.Dir, projects); i >= 0 {
		return projects[i].Name
	}
	return filepath.Base(s.Dir)
}

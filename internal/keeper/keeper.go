// Package keeper keeps a main session live for each kalfa Agent that has a
// store: the session that receives the Agent's requests (kalfa's ADR 0005).
// It starts one in the store's main checkout when the Agent has none: when
// the core starts (after the saved sessions are resumed), when a main session
// ends by itself, and every few minutes for a change of the registry. A main
// session the Operator closes stays closed until the next core start, or
// until a main session of that Agent lives again (kalfa starts one for a new
// request).
package keeper

import (
	"context"
	"log"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// Sources are what the keeper reads, and how it starts a session.
type Sources struct {
	// Agents is kalfa's Agent registry.
	Agents func(context.Context) ([]kalfa.Agent, error)
	// Projects is the Project list; a store's main checkout is the Project
	// whose main checkout has the store's kalfa project key.
	Projects func() (project.Overview, error)
	Sessions func() []session.Info
	Start    func(session.Spec) (session.Info, error)
}

// Options tune the keeper; a zero field takes its default.
type Options struct {
	// Every is how often the keeper reads the registry again: 5 minutes.
	Every time.Duration
	// Retry is the least time between two starts for one Agent, so a main
	// session that ends at once is not started again and again: 1 minute.
	// One that ended sooner waits for the next round.
	Retry time.Duration
	// Kind is the program of a main session: Claude Code.
	Kind session.Kind
}

// Keeper keeps the main sessions. Its methods may run side by side.
type Keeper struct {
	src  Sources
	opts Options
	now  func() time.Time
	wake chan struct{}

	mu      sync.Mutex
	closed  map[string]bool      // Agents whose main session the Operator closed
	started map[string]time.Time // the last start for each Agent
}

func New(src Sources, opts Options) *Keeper {
	if opts.Every <= 0 {
		opts.Every = 5 * time.Minute
	}
	if opts.Retry <= 0 {
		opts.Retry = time.Minute
	}
	if opts.Kind == "" {
		opts.Kind = session.KindClaude
	}
	return &Keeper{
		src: src, opts: opts, now: time.Now,
		wake:    make(chan struct{}, 1),
		closed:  map[string]bool{},
		started: map[string]time.Time{},
	}
}

// Run keeps the main sessions until ctx ends: at once, after a main session
// ended by itself, and every opts.Every.
func (k *Keeper) Run(ctx context.Context) {
	tick := time.NewTicker(k.opts.Every)
	defer tick.Stop()
	for {
		k.Keep(ctx)
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case <-k.wake:
		}
	}
}

// Ended takes a session whose program ended; closed says the Operator closed
// it. It must not block (see ptyhost.Options.OnEnd).
func (k *Keeper) Ended(info session.Info, closed bool) {
	if info.KalfaAgent == "" || info.KalfaRole != kalfa.RoleMain {
		return
	}
	k.mu.Lock()
	k.closed[info.KalfaAgent] = closed
	k.mu.Unlock()
	if closed {
		log.Printf("keeper: the Operator closed %s's main session %s; it stays closed until the next core start", info.KalfaAgent, info.ID)
		return
	}
	select {
	case k.wake <- struct{}{}:
	default: // a round is due already
	}
}

// Keep starts a main session for each Agent with a store that has none and
// may have one, and returns the sessions it started.
func (k *Keeper) Keep(ctx context.Context) []session.Info {
	agents, err := k.src.Agents(ctx)
	if err != nil {
		log.Printf("keeper: %v", err)
		return nil
	}
	live := map[string]bool{}
	for _, s := range k.src.Sessions() {
		if s.KalfaRole == kalfa.RoleMain {
			live[s.KalfaAgent] = true
		}
	}
	var started []session.Info
	var projects *project.Overview // read once, when a session is due
	for _, a := range agents {
		if a.Store == "" || !k.due(a.Name, live[a.Name]) {
			continue
		}
		if projects == nil {
			o, err := k.src.Projects()
			if err != nil {
				log.Printf("keeper: the Project list: %v", err)
				return started
			}
			projects = &o
		}
		dir := mainCheckout(*projects, a.Store)
		if dir == "" {
			log.Printf("keeper: no Project has the main checkout of %s's store %s", a.Name, a.Store)
			continue
		}
		info, err := k.src.Start(session.Spec{Kind: k.opts.Kind, Dir: dir, KalfaAgent: a.Name, KalfaRole: kalfa.RoleMain})
		if err != nil {
			log.Printf("keeper: %s's main session in %s: %v", a.Name, dir, err)
			continue
		}
		log.Printf("keeper: started %s's main session %s in %s", a.Name, info.ID, dir)
		started = append(started, info)
	}
	return started
}

// due reports whether the keeper starts a main session for the Agent now,
// and marks the start: not while one lives, not after the Operator closed
// it, and not within opts.Retry of the last start.
func (k *Keeper) due(agent string, live bool) bool {
	k.mu.Lock()
	defer k.mu.Unlock()
	if live {
		delete(k.closed, agent) // a main session lives again: the close is over
		return false
	}
	now := k.now()
	if k.closed[agent] || now.Sub(k.started[agent]) < k.opts.Retry {
		return false
	}
	k.started[agent] = now
	return true
}

// mainCheckout is the folder of the main checkout whose kalfa project key is
// key; "" when no Project has it.
func mainCheckout(o project.Overview, key string) string {
	for _, p := range o.Projects {
		if len(p.Worktrees) > 0 && p.Worktrees[0].Key == key {
			return p.Worktrees[0].Dir
		}
	}
	return ""
}

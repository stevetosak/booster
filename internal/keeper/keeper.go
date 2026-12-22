// Package keeper starts the main session of a kalfa Agent (kalfa's ADR 0005),
// the Operator's way in to the Agent, in the main checkout of the Agent's
// store. Open starts it when none lives and the Operator opens the Agent or says
// yes to a card of its Projects; an Agent that had neither has none. From then on
// the session is kept until the Operator closes it: one whose program ends by
// itself comes back in its conversation (see ptyhost), one that had none yet
// starts again as a new one, and the next core brings back the ones that were open.
//
// Which ones are open stands in the session host's saved list alone (see
// ptyhost.Host.DueMains); the keeper has no list of its own.
package keeper

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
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
	// Due are the main sessions that are to start again, at most one for each
	// Agent and none for an Agent whose main session lives.
	Due func() []session.Info
	// Drop gives up the due main session of an Agent.
	Drop  func(agent string)
	Start func(session.Spec) (session.Info, error)
}

// Options tune the keeper; a zero field takes its default.
type Options struct {
	// Every is how often the keeper tries the due main sessions again: 5
	// minutes.
	Every time.Duration
	// Retry is the least time between two starts for one Agent, so a main
	// session that ends at once is not started again and again: 1 minute.
	// One that ended sooner waits for the next round. An Agent that the
	// Operator opens does not wait.
	Retry time.Duration
}

// Keeper keeps the main sessions. Its methods may run side by side.
type Keeper struct {
	src  Sources
	opts Options
	now  func() time.Time
	wake chan struct{}

	// mu is held from the look for a live main session to the start of one,
	// so that an Agent opened twice at once gets one.
	mu      sync.Mutex
	started map[string]time.Time // the last start for each Agent
}

func New(src Sources, opts Options) *Keeper {
	if opts.Every <= 0 {
		opts.Every = 5 * time.Minute
	}
	if opts.Retry <= 0 {
		opts.Retry = time.Minute
	}
	return &Keeper{src: src, opts: opts, now: time.Now, wake: make(chan struct{}, 1), started: map[string]time.Time{}}
}

// Run starts the due main sessions again until ctx ends: at once, after one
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
	if closed {
		log.Printf("keeper: the Operator closed %s's main session %s; none starts until they open the Agent again", info.KalfaAgent, info.ID)
		return
	}
	log.Printf("keeper: %s's main session %s ended by itself", info.KalfaAgent, info.ID)
	select {
	case k.wake <- struct{}{}:
	default: // a round is due already
	}
}

// Open gives the main session of an Agent that the Operator opened: the one
// that lives, else a new Claude Code session with a terminal of that size. An
// error says why there is none, for the Operator to read.
func (k *Keeper) Open(ctx context.Context, agent string, size session.Size) (session.Info, error) {
	return k.OpenFor(ctx, agent, size, "the Operator opened the Agent")
}

// OpenFor is Open for another thing that the Operator did; why says which, for
// the log.
func (k *Keeper) OpenFor(ctx context.Context, agent string, size session.Size, why string) (session.Info, error) {
	return k.open(ctx, agent, session.Spec{Size: size}, why)
}

// OpenNew is Open for an Agent that the Operator just made: a session that
// starts gets the first prompt, and one that lives does not.
func (k *Keeper) OpenNew(ctx context.Context, agent string, size session.Size, prompt string) (session.Info, error) {
	return k.open(ctx, agent, session.Spec{Size: size, Prompt: prompt}, "the Operator made the Agent")
}

// Lives tells whether the Agent's main session runs.
func (k *Keeper) Lives(agent string) bool {
	_, ok := k.live(agent)
	return ok
}

func (k *Keeper) open(ctx context.Context, agent string, spec session.Spec, why string) (session.Info, error) {
	if s, ok := k.live(agent); ok {
		return s, nil
	}
	agents, err := k.src.Agents(ctx)
	if err != nil {
		return session.Info{}, fmt.Errorf("the main session of %s cannot start: %w", agent, err)
	}
	a, ok := named(agents, agent)
	if !ok {
		return session.Info{}, fmt.Errorf("kalfa's registry has no Agent %s", agent)
	}
	dir, err := k.checkout(a)
	if err != nil {
		return session.Info{}, fmt.Errorf("the main session of %s cannot start: %w", agent, err)
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	if s, ok := k.live(agent); ok { // another window opened it meanwhile
		return s, nil
	}
	spec.Kind, spec.Dir, spec.KalfaAgent = session.KindClaude, dir, agent
	info, err := k.start(spec, why)
	if err != nil {
		return session.Info{}, fmt.Errorf("the main session of %s cannot start: %w", agent, err)
	}
	return info, nil
}

// Keep starts each due main session again that may start now, and returns the
// new ones. With none due it reads nothing.
func (k *Keeper) Keep(ctx context.Context) []session.Info {
	due := k.src.Due()
	if len(due) == 0 {
		return nil
	}
	agents, err := k.src.Agents(ctx)
	if err == nil && len(agents) == 0 { // a registry file that is away for a moment reads so too
		err = errors.New("kalfa's registry has no Agents")
	}
	if err != nil {
		log.Printf("keeper: %d main session(s) do not start again yet: %v", len(due), err)
		return nil
	}
	var started []session.Info
	for _, d := range due {
		a, ok := named(agents, d.KalfaAgent)
		if !ok || a.Store == "" {
			log.Printf("keeper: %s's main session does not start again: kalfa's registry has no such Agent with a store", d.KalfaAgent)
			k.src.Drop(d.KalfaAgent)
			continue
		}
		dir, err := k.checkout(a)
		if err != nil {
			log.Printf("keeper: %s's main session does not start again: %v", a.Name, err)
			continue
		}
		if info, ok := k.again(d, dir); ok {
			started = append(started, info)
		}
	}
	return started
}

// again starts a due main session again in dir, unless it is not due any more
// or its last start was within opts.Retry.
func (k *Keeper) again(d session.Info, dir string) (session.Info, bool) {
	k.mu.Lock()
	defer k.mu.Unlock()
	still := slices.ContainsFunc(k.src.Due(), func(s session.Info) bool { return s.KalfaAgent == d.KalfaAgent })
	if !still || k.now().Sub(k.started[d.KalfaAgent]) < k.opts.Retry {
		return session.Info{}, false
	}
	info, err := k.start(session.Spec{Kind: d.Kind, Dir: dir, Size: d.Size, KalfaAgent: d.KalfaAgent}, fmt.Sprintf("the last one, %s, is down and the Operator did not close it", d.ID))
	if err != nil {
		log.Printf("keeper: %s's main session in %s: %v", d.KalfaAgent, dir, err)
		return session.Info{}, false
	}
	return info, true
}

// start starts a main session and logs why; k.mu is held.
func (k *Keeper) start(spec session.Spec, why string) (session.Info, error) {
	spec.KalfaRole = kalfa.RoleMain
	k.started[spec.KalfaAgent] = k.now()
	info, err := k.src.Start(spec)
	if err == nil {
		log.Printf("keeper: started %s's main session %s in %s: %s", spec.KalfaAgent, info.ID, spec.Dir, why)
	}
	return info, err
}

// live is the Agent's main session that runs, the first started one of more.
func (k *Keeper) live(agent string) (session.Info, bool) {
	all := k.src.Sessions()
	i := slices.IndexFunc(all, func(s session.Info) bool { return s.KalfaAgent == agent && s.KalfaRole == kalfa.RoleMain })
	if i < 0 {
		return session.Info{}, false
	}
	return all[i], true
}

// checkout is the main checkout of the Agent's store.
func (k *Keeper) checkout(a kalfa.Agent) (string, error) {
	if a.Store == "" {
		return "", errors.New("it has no store in kalfa's registry")
	}
	o, err := k.src.Projects()
	if err != nil {
		return "", fmt.Errorf("the Project list: %w", err)
	}
	store, ok := project.WithKey(a.Store, o.Projects)
	if !ok {
		return "", fmt.Errorf("booster's Project list has no checkout of its store %s", a.Store)
	}
	return store.Worktrees[0].Dir, nil
}

func named(agents []kalfa.Agent, name string) (kalfa.Agent, bool) {
	i := slices.IndexFunc(agents, func(a kalfa.Agent) bool { return a.Name == name })
	if i < 0 {
		return kalfa.Agent{}, false
	}
	return agents[i], true
}

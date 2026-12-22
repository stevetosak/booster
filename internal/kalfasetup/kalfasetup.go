// Package kalfasetup lets the Operator set kalfa up from the window: an Agent for
// a Project, kalfa's Modules, and its place in the settings of the coding agents.
//
// kalfa refuses these changes to an agent's shell, since they are the Operator's
// alone. The core lets only the window ask for them (see core.operatorOnly), and
// what comes from there is checked here before kalfa runs.
package kalfasetup

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"sync"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

type Options struct {
	Kalfa    *kalfa.Client
	Projects *project.Registry
	// Changed runs after kalfa took an Agent in, or out with gone. It must not block.
	Changed func(agent kalfa.Agent, gone bool)
}

// Setup asks kalfa and has it write. Its methods may run side by side.
type Setup struct {
	opts Options

	mu    sync.Mutex // held while kalfa is read, so that windows share one read
	last  *State
	build string // the kalfa that last is of

	writing sync.Mutex
}

func New(opts Options) *Setup { return &Setup{opts: opts} }

type Stand string

const (
	Ready   Stand = "ready"
	Old     Stand = "old" // from before the commands that booster needs here
	Missing Stand = "missing"
)

// State is how kalfa is set up on this machine.
type State struct {
	Stand Stand `json:"stand"`
	// Update is how an old kalfa becomes a new one. booster runs none of it.
	Update    *Update               `json:"update,omitempty"`
	Modules   []kalfa.Module        `json:"modules"`
	Unknown   []kalfa.UnknownModule `json:"unknown"`
	Harnesses []kalfa.Harness       `json:"harnesses"`
	// Fault says why kalfa's answer could not be read.
	Fault string `json:"fault,omitempty"`
}

type Update struct {
	Command string `json:"command,omitempty"`
	URL     string `json:"url"`
}

const page = "https://github.com/stevetosak/kalfa"

// InPlace tells whether kalfa is in the settings of a coding agent and has
// nothing to change there.
func (s State) InPlace() bool {
	return s.Stand == Ready && s.Fault == "" &&
		slices.ContainsFunc(s.Harnesses, func(h kalfa.Harness) bool { return h.Installed }) &&
		!slices.ContainsFunc(s.Harnesses, func(h kalfa.Harness) bool { return len(h.Changes) > 0 || h.Problem != "" })
}

// State gives what is known of this kalfa; renew reads it again.
func (s *Setup) State(ctx context.Context, renew bool) State {
	s.mu.Lock()
	defer s.mu.Unlock()
	build := s.opts.Kalfa.Build()
	if s.last != nil && s.build == build && !renew {
		return *s.last
	}
	state := s.read(ctx)
	s.last, s.build = &state, build
	if state.Fault != "" || state.Stand == Missing {
		s.last = nil
	}
	return state
}

func (s *Setup) read(ctx context.Context) State {
	state := State{Stand: Ready, Modules: []kalfa.Module{}, Unknown: []kalfa.UnknownModule{}, Harnesses: []kalfa.Harness{}}
	var modules []kalfa.Module
	var unknown []kalfa.UnknownModule
	var harnesses []kalfa.Harness
	var errs [2]error
	var both sync.WaitGroup
	both.Go(func() { modules, unknown, errs[0] = s.opts.Kalfa.Modules(ctx) })
	both.Go(func() { harnesses, errs[1] = s.opts.Kalfa.Harnesses(ctx) })
	both.Wait()
	err := errors.Join(errs[:]...)
	switch {
	case errors.Is(err, kalfa.ErrNotInstalled):
		state.Stand = Missing
	case errors.Is(err, kalfa.ErrOld):
		state.Stand, state.Update = Old, s.update()
	case err != nil:
		state.Fault = err.Error()
	default:
		state.Modules, state.Unknown, state.Harnesses = modules, unknown, harnesses
	}
	return state
}

func (s *Setup) forget() {
	s.mu.Lock()
	s.last = nil
	s.mu.Unlock()
}

func (s *Setup) update() *Update {
	u := &Update{URL: page}
	if dir := s.opts.Kalfa.Checkout(); dir != "" {
		u.Command = "cd " + quoted(dir) + " && git pull && npm ci && npm run build"
	}
	return u
}

func quoted(word string) string { return "'" + strings.ReplaceAll(word, "'", `'\''`) + "'" }

// PlanAgent tells what MakeAgent would do, and writes nothing.
func (s *Setup) PlanAgent(ctx context.Context, projectName, name string) (kalfa.AgentChange, error) {
	return s.addAgent(ctx, projectName, name, true)
}

// MakeAgent gives a Project's repository an Agent; with no name kalfa takes the
// repository's.
func (s *Setup) MakeAgent(ctx context.Context, projectName, name string) (kalfa.AgentChange, error) {
	s.writing.Lock()
	defer s.writing.Unlock()
	change, err := s.addAgent(context.WithoutCancel(ctx), projectName, name, false)
	if change.Written {
		log.Printf("kalfa: the Project %s has the Agent %s now", projectName, change.Agent.Name)
		s.opts.Changed(change.Agent, false)
	}
	return change, err
}

func (s *Setup) addAgent(ctx context.Context, projectName, name string, dryRun bool) (kalfa.AgentChange, error) {
	if err := kalfa.CheckAgent(name, ""); err != nil {
		return kalfa.AgentChange{}, invalid(err)
	}
	p, err := s.opts.Projects.Get(projectName)
	if err != nil {
		return kalfa.AgentChange{}, err
	}
	return s.opts.Kalfa.AddAgent(ctx, p.Dir, name, dryRun)
}

// PlanRemoval tells what RemoveAgent would do, and writes nothing.
func (s *Setup) PlanRemoval(ctx context.Context, name string) (kalfa.AgentChange, error) {
	return s.removeAgent(ctx, name, true)
}

// RemoveAgent takes an Agent out of kalfa's registry. Its records stay.
func (s *Setup) RemoveAgent(ctx context.Context, name string) (kalfa.AgentChange, error) {
	s.writing.Lock()
	defer s.writing.Unlock()
	change, err := s.removeAgent(context.WithoutCancel(ctx), name, false)
	if change.Written {
		log.Printf("kalfa: the Agent %s is out of the registry", name)
		s.opts.Changed(change.Agent, true)
	}
	return change, err
}

func (s *Setup) removeAgent(ctx context.Context, name string, dryRun bool) (kalfa.AgentChange, error) {
	if name == "" {
		return kalfa.AgentChange{}, invalid(errors.New("an Agent needs a name"))
	}
	if err := kalfa.CheckAgent(name, ""); err != nil {
		return kalfa.AgentChange{}, invalid(err)
	}
	return s.opts.Kalfa.RemoveAgent(ctx, name, dryRun)
}

// PlanSwitch tells what Switch would do, and writes nothing.
func (s *Setup) PlanSwitch(ctx context.Context, module string, on bool) (kalfa.ModuleChange, error) {
	return s.switchModule(ctx, module, on, true)
}

// Switch turns one of kalfa's Modules on or off for this machine.
func (s *Setup) Switch(ctx context.Context, module string, on bool) (kalfa.ModuleChange, error) {
	s.writing.Lock()
	defer s.writing.Unlock()
	change, err := s.switchModule(context.WithoutCancel(ctx), module, on, false)
	s.forget()
	if change.Written {
		log.Printf("kalfa: the Module %s is on: %v", change.Module, on)
	}
	return change, err
}

func (s *Setup) switchModule(ctx context.Context, module string, on, dryRun bool) (kalfa.ModuleChange, error) {
	if err := kalfa.CheckModule(module); err != nil {
		return kalfa.ModuleChange{}, invalid(err)
	}
	return s.opts.Kalfa.SwitchModule(ctx, module, on, dryRun)
}

// Shown are the changes of one coding agent as the window showed them.
type Shown struct {
	Name    string   `json:"name"`
	Changes []string `json:"changes"`
}

// Install runs kalfa setup install, when what it changes is still what the
// Operator said yes to.
func (s *Setup) Install(ctx context.Context, shown []Shown) (State, error) {
	s.writing.Lock()
	defer s.writing.Unlock()
	ctx = context.WithoutCancel(ctx)
	now := s.State(ctx, true)
	switch {
	case now.Stand == Old:
		return State{}, kalfa.ErrOld
	case now.Stand == Missing:
		return State{}, kalfa.ErrNotInstalled
	case now.Fault != "":
		return State{}, errors.New(now.Fault)
	case !slices.EqualFunc(waiting(now), shown, func(a, b Shown) bool { return a.Name == b.Name && slices.Equal(a.Changes, b.Changes) }):
		return State{}, fmt.Errorf("%w: what kalfa changes is not what the window showed any more; look at it again", project.ErrConflict)
	case len(shown) == 0:
		return now, nil
	}
	said, err := s.opts.Kalfa.Install(ctx)
	for line := range strings.Lines(said) {
		log.Printf("kalfa setup install: %s", strings.TrimSpace(line))
	}
	after := s.State(ctx, true)
	return after, err
}

func waiting(s State) []Shown {
	var out []Shown
	for _, h := range s.Harnesses {
		if len(h.Changes) > 0 {
			out = append(out, Shown{Name: h.Name, Changes: h.Changes})
		}
	}
	return out
}

func invalid(err error) error { return fmt.Errorf("%w: %w", project.ErrInvalid, err) }

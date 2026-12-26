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
	Changed  func(agent kalfa.Agent, gone bool)
	// Env is the environment of what Update runs; nil is the process's own.
	Env []string
	// Updated runs after an update of kalfa; nil for nothing.
	Updated func()
}

type Setup struct {
	opts Options

	mu    sync.Mutex
	last  *State
	build string

	writing sync.Mutex
}

func New(opts Options) *Setup { return &Setup{opts: opts} }

type Stand string

const (
	Ready   Stand = "ready"
	Old     Stand = "old"
	Missing Stand = "missing"
)

type State struct {
	Stand     Stand                 `json:"stand"`
	Update    *Update               `json:"update,omitempty"`
	Modules   []kalfa.Module        `json:"modules"`
	Unknown   []kalfa.UnknownModule `json:"unknown"`
	Harnesses []kalfa.Harness       `json:"harnesses"`
	Fault     string                `json:"fault,omitempty"`
}

type Update struct {
	Command string `json:"command,omitempty"`
	URL     string `json:"url"`
}

const page = "https://github.com/stevetosak/kalfa"

func (s State) InPlace() bool {
	return s.Stand == Ready && s.Fault == "" &&
		slices.ContainsFunc(s.Harnesses, func(h kalfa.Harness) bool { return h.Installed }) &&
		!slices.ContainsFunc(s.Harnesses, func(h kalfa.Harness) bool { return len(h.Changes) > 0 || h.Problem != "" })
}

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

func (s *Setup) PlanAgent(ctx context.Context, projectName, name string) (kalfa.AgentChange, error) {
	return s.addAgent(ctx, projectName, name, true)
}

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

func (s *Setup) PlanRemoval(ctx context.Context, name string) (kalfa.AgentChange, error) {
	return s.removeAgent(ctx, name, true)
}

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

func (s *Setup) PlanSwitch(ctx context.Context, module string, on bool) (kalfa.ModuleChange, error) {
	return s.switchModule(ctx, module, on, true)
}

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

type Shown struct {
	Name    string   `json:"name"`
	Changes []string `json:"changes"`
}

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

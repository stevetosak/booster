// Package setup tells how far a new booster is on the way to its first agent
// session. Each step's state is read from what is there now; the file keeps only
// what the Operator said: the steps they skipped, and that the setup is over.
package setup

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/kalfasetup"
	"github.com/stevetosak/booster/internal/offers"
	owner "github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/project"
)

var ErrInvalid = errors.New("invalid setup request")

type StepID string

const (
	StepTools        StepID = "tools"
	StepProjects     StepID = "projects"
	StepRepositories StepID = "repositories"
	StepAgents       StepID = "agents"
	StepModules      StepID = "modules"
	StepSession      StepID = "session"
)

type facts struct {
	tools    []Tool
	projects int
	offers   []offers.Offer
	worked   bool
	agents   []ProjectAgent
	kalfa    *kalfasetup.State // nil without kalfa
}

type step struct {
	id StepID
	// applies is nil for a step that every machine has.
	applies func(facts) bool
	done    func(facts) bool
}

// steps are in the order of the page.
var steps = []step{
	{id: StepTools, done: func(f facts) bool { return toolsSuffice(f.tools) }},
	{id: StepProjects, done: func(f facts) bool { return f.projects > 0 }},
	{id: StepRepositories, applies: hasOpenOffer, done: func(f facts) bool { return !hasOpenOffer(f) }},
	{id: StepAgents, applies: hasKalfa, done: func(f facts) bool {
		return slices.ContainsFunc(f.agents, func(p ProjectAgent) bool { return p.Agent != "" })
	}},
	{id: StepModules, applies: hasKalfa, done: func(f facts) bool { return f.kalfa.InPlace() }},
	{id: StepSession, done: func(f facts) bool { return f.worked }},
}

func hasOpenOffer(f facts) bool {
	return slices.ContainsFunc(f.offers, func(o offers.Offer) bool { return !o.Away })
}

func hasKalfa(f facts) bool { return f.kalfa != nil }

// ProjectAgent is a Project with the Agent that owns its repository; "" for none.
type ProjectAgent struct {
	Project string `json:"project"`
	Agent   string `json:"agent,omitempty"`
}

type Step struct {
	ID      StepID `json:"id"`
	Done    bool   `json:"done"`
	Skipped bool   `json:"skipped"`
}

type Ending string

const (
	Finished Ending = "finished"
	PutAway  Ending = "away"
)

type State struct {
	Steps []Step `json:"steps"`
	Tools []Tool `json:"tools"`
	// Agents has each Project; empty without kalfa, or when AgentsFault says why
	// its registry cannot be read.
	Agents      []ProjectAgent    `json:"agents"`
	AgentsFault string            `json:"agentsFault,omitempty"`
	Kalfa       *kalfasetup.State `json:"kalfa,omitempty"`
}

type Options struct {
	File     string
	Projects *project.Registry
	Offers   func([]project.Detail) []offers.Offer
	// Worked tells whether an agent session runs or ran on this machine.
	Worked func() bool
	Tools  *Tools
	// Kalfa tells how kalfa is set up here, and Agents the ones of its registry.
	Kalfa  func(ctx context.Context, renew bool) kalfasetup.State
	Agents func(ctx context.Context, renew bool) ([]kalfa.Agent, error)
}

type Setup struct {
	opts Options

	mu   sync.Mutex
	kept file
}

type file struct {
	Version int      `json:"version"`
	Skipped []StepID `json:"skipped"`
	Ended   Ending   `json:"ended,omitempty"`
}

const fileVersion = 1

func Open(opts Options) (*Setup, error) {
	kept := file{Version: fileVersion}
	if _, err := jsonfile.Read(opts.File, &kept); err != nil {
		return nil, err
	}
	if kept.Version != fileVersion {
		return nil, fmt.Errorf("%s: version %d, this booster reads version %d", opts.File, kept.Version, fileVersion)
	}
	return &Setup{opts: opts, kept: kept}, nil
}

// OpensItself tells whether the window begins with the setup.
func (s *Setup) OpensItself() (bool, error) {
	s.mu.Lock()
	ended := s.kept.Ended
	s.mu.Unlock()
	if ended != "" {
		return false, nil
	}
	projects, err := s.opts.Projects.List()
	return err == nil && len(projects) == 0, err
}

// Read gives the state of now. With renew the login shell is asked for its PATH
// again when a tool is missing.
func (s *Setup) Read(ctx context.Context, renew bool) (State, error) {
	overview, err := s.opts.Projects.Overview()
	if err != nil {
		return State{}, err
	}
	f := facts{
		tools:    s.opts.Tools.Look(ctx, renew),
		projects: len(overview.Projects),
		offers:   s.opts.Offers(overview.Projects),
		worked:   s.opts.Worked(),
	}
	f.agents = []ProjectAgent{}
	var fault string
	if slices.ContainsFunc(f.tools, func(t Tool) bool { return t.ID == toolKalfa && t.Found }) {
		f.agents, fault = s.readKalfa(ctx, renew, overview.Projects, &f)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return State{Steps: stepsOf(f, s.kept.Skipped), Tools: f.tools, Agents: f.agents, AgentsFault: fault, Kalfa: f.kalfa}, nil
}

func (s *Setup) readKalfa(ctx context.Context, renew bool, projects []project.Detail, f *facts) (owned []ProjectAgent, fault string) {
	var agents []kalfa.Agent
	var err error
	var both sync.WaitGroup
	both.Go(func() { agents, err = s.opts.Agents(ctx, renew) })
	both.Go(func() {
		state := s.opts.Kalfa(ctx, renew)
		f.kalfa = &state
	})
	both.Wait()
	if err != nil {
		return []ProjectAgent{}, err.Error()
	}
	for _, p := range projects {
		owned = append(owned, ProjectAgent{Project: p.Name, Agent: owner.Owner(p, agents)})
	}
	return append([]ProjectAgent{}, owned...), ""
}

func stepsOf(f facts, skipped []StepID) []Step {
	out := []Step{}
	for _, st := range steps {
		if st.applies == nil || st.applies(f) {
			out = append(out, Step{ID: st.id, Done: st.done(f), Skipped: slices.Contains(skipped, st.id)})
		}
	}
	return out
}

func (s *Setup) Skip(id StepID, skipped bool) error {
	if !slices.ContainsFunc(steps, func(st step) bool { return st.id == id }) {
		return fmt.Errorf("%w: no step %q", ErrInvalid, id)
	}
	return s.keep(func(f *file) {
		f.Skipped = slices.DeleteFunc(slices.Clone(f.Skipped), func(other StepID) bool { return other == id })
		if skipped {
			f.Skipped = append(f.Skipped, id)
		}
	})
}

func (s *Setup) End(how Ending) error {
	if how != Finished && how != PutAway {
		return fmt.Errorf("%w: the setup is %q or %q, not %q", ErrInvalid, Finished, PutAway, how)
	}
	return s.keep(func(f *file) { f.Ended = how })
}

func (s *Setup) keep(change func(*file)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := s.kept
	change(&next)
	if err := jsonfile.Write(s.opts.File, next); err != nil {
		return err
	}
	s.kept = next
	return nil
}

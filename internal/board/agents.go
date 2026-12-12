package board

import (
	"cmp"
	"context"
	"log"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// Agents are kalfa's Agents with their live sessions, and the live request
// threads between them (kalfa's ADR 0005).
type Agents struct {
	Agents  []Agent         `json:"agents"`  // in the registry's order
	Threads []kalfa.Request `json:"threads"` // as kalfa lists them
	Reading
}

// Agent is an Agent with its live sessions: its main session first, then its
// request sessions and its workers, then the sessions in its repositories that
// name no Agent; each in the order they started.
type Agent struct {
	kalfa.Agent
	Sessions []AgentSession `json:"sessions"`
}

// AgentSession is a live session of an Agent.
type AgentSession struct {
	ID string `json:"id"`
	// Role is kalfa.RoleMain, kalfa.RoleRequest or kalfa.RoleWorker; none for a session that
	// works in one of the Agent's repositories and names no Agent.
	Role string `json:"role,omitempty"`
}

// registry is what kalfa gives of the Agents and their threads.
type registry struct {
	agents   []kalfa.Agent
	threads  []kalfa.Request // the live ones
	finished []kalfa.Request
	Reading
}

// readAgents reads the registry and the threads; with Sources.Nudge it first
// has kalfa nudge the Agents that have not taken their requests, so that the
// threads it lists say when they were nudged.
func (b *Board) readAgents() registry {
	var r registry
	var nudgeErr error
	if b.src.Nudge {
		b.side(func() {
			var out string
			out, nudgeErr = b.src.Kalfa.Nudge(context.Background(), b.src.Home)
			for line := range strings.Lines(out) {
				log.Printf("board: kalfa request nudge: %s", strings.TrimSpace(line))
			}
		})
	}
	var threads []kalfa.Request
	var agentProblems, threadProblems []string
	var errs [2]error
	b.side(
		func() { r.agents, agentProblems, errs[0] = b.src.Kalfa.Agents(context.Background(), b.src.Home) },
		func() { threads, threadProblems, errs[1] = b.src.Kalfa.Requests(context.Background(), b.src.Home) },
	)
	for _, t := range threads {
		if t.Live() {
			r.threads = append(r.threads, t)
		} else {
			r.finished = append(r.finished, t)
		}
	}
	b.src.Past.Saw(threads)
	r.Reading = Reading{ReadAt: b.now(), Problems: slices.Concat(agentProblems, threadProblems), Errors: texts(nudgeErr, errs[0], errs[1])}
	return r
}

// agentsOf joins the Agents with the live sessions. A session belongs to the
// Agent it names, or else to the Agent that owns the repository of the
// worktree it is in; a shell belongs to none.
func agentsOf(r registry, sessions []session.Info, projects []project.Detail) Agents {
	out := Agents{Agents: make([]Agent, len(r.agents)), Threads: list(r.threads), Reading: r.Reading.lists()}
	for i, a := range r.agents {
		out.Agents[i] = Agent{Agent: a, Sessions: []AgentSession{}}
	}
	owners := ownersOf(r.agents)
	for _, s := range byStart(sessions) {
		if i, ok := owners.agentOf(s, projects); ok {
			out.Agents[i].Sessions = append(out.Agents[i].Sessions, AgentSession{ID: s.ID, Role: s.KalfaRole})
		}
	}
	for _, a := range out.Agents {
		slices.SortStableFunc(a.Sessions, func(x, y AgentSession) int { return cmp.Compare(kalfa.RoleRank(x.Role), kalfa.RoleRank(y.Role)) })
	}
	return out
}

func byStart(sessions []session.Info) []session.Info {
	return slices.SortedStableFunc(slices.Values(sessions), func(x, y session.Info) int { return x.Started.Compare(y.Started) })
}

// owners tell which Agent of the registry a session belongs to, by its place
// in the registry.
type owners struct {
	named map[string]int // by the Agent's name
	repos map[string]int // by repository key; the first Agent that lists it
}

func ownersOf(agents []kalfa.Agent) owners {
	o := owners{named: map[string]int{}, repos: map[string]int{}}
	for i, a := range agents {
		o.named[a.Name] = i
		for _, repo := range a.Repositories {
			if _, ok := o.repos[repo]; !ok {
				o.repos[repo] = i
			}
		}
	}
	return o
}

func (o owners) agentOf(s session.Info, projects []project.Detail) (int, bool) {
	if s.KalfaAgent != "" {
		i, ok := o.named[s.KalfaAgent]
		return i, ok
	}
	if s.Kind == session.KindShell {
		return 0, false
	}
	p, w := project.Locate(s.Dir, projects)
	if p < 0 || w < 0 {
		return 0, false
	}
	i, ok := o.repos[projects[p].Worktrees[w].Key]
	return i, ok
}

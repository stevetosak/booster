package overview

import (
	"cmp"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// maxEvents is how many events the activity of an Agent holds, or of a Project
// that no Agent owns.
const maxEvents = 100

// EventKind says what an Event tells.
type EventKind string

const (
	EventStart   EventKind = "start"   // a session started
	EventSection EventKind = "section" // a Section of a Task was closed
	EventTask    EventKind = "task"    // a Task was closed
	EventThread  EventKind = "thread"  // a request thread moved
)

// Event is one thing that an Agent's sessions did. What an agent asks the
// Operator is none: it is the session's state, which the feed pushes.
type Event struct {
	Kind EventKind `json:"kind"`
	// At is when it happened. kalfa may not know that of a Section or a Task:
	// Day, YYYY-MM-DD, is then the day it was, and with neither no one knows.
	At  *time.Time `json:"at,omitempty"`
	Day string     `json:"day,omitempty"`
	// Session is the one that started, that did the Task's work, or that is on
	// the thread for the Agent; none when that is not known.
	Session *Actor `json:"session,omitempty"`
	// By started Session; none when no session did.
	By *Actor `json:"by,omitempty"`
	// Place is where Session started: its Project, or its folder's name.
	Place string `json:"place,omitempty"`
	// Project is the one that Session started in, or that the Task is of.
	Project string       `json:"project,omitempty"`
	Task    string       `json:"task,omitempty"` // the Task's goal, in short
	Section string       `json:"section,omitempty"`
	Thread  *ThreadEvent `json:"thread,omitempty"`
}

// Actor is a session in an Event. The feed names one that lives; of one that
// ended, what is known is here.
type Actor struct {
	ID    string       `json:"id"`
	Kind  session.Kind `json:"kind,omitempty"`
	Agent string       `json:"agent,omitempty"`
	Role  string       `json:"role,omitempty"`
	Name  string       `json:"name,omitempty"`
}

// ThreadEvent is one move of a request thread.
type ThreadEvent struct {
	ID      string `json:"id"`
	Summary string `json:"summary"`
	From    string `json:"from"`
	To      string `json:"to"`
	Verb    string `json:"verb"`
	By      string `json:"by"` // an Agent's name, or kalfa.ByOperator
}

// historian works out what each Agent's sessions did.
type historian struct {
	*placer
	actors map[string]Actor           // the live sessions and the ended ones, shells too
	times  map[string]workTime        // the agents' sessions by id
	worked map[worktreeID][]workTime  // the same in each checkout, the first started first
	ended  []activity.Session         // those of agents
	moves  map[string][]activity.Move // of each thread, the last one last
}

// workTime is a session of an agent with its time in a checkout.
type workTime struct {
	session.Info
	ended time.Time // zero while it lives
}

func newHistorian(p *placer, all []session.Info, past *activity.Log) *historian {
	h := &historian{placer: p, actors: map[string]Actor{}, times: map[string]workTime{}, worked: map[worktreeID][]workTime{}, moves: map[string][]activity.Move{}}
	for _, s := range all {
		h.actors[s.ID] = actorOf(s)
	}
	for _, s := range slices.Backward(past.Sessions()) {
		if _, cameBack := h.actors[s.ID]; cameBack {
			continue
		}
		h.actors[s.ID] = actorOf(s.Info())
		if s.Kind != session.KindShell {
			h.ended = append(h.ended, s)
		}
	}
	slices.Reverse(h.ended)
	work := make([]workTime, 0, len(h.ended)+len(p.sessions))
	for _, s := range h.ended {
		work = append(work, workTime{s.Info(), s.Ended})
	}
	for _, s := range p.sessions {
		work = append(work, workTime{Info: s})
	}
	slices.SortStableFunc(work, func(x, y workTime) int { return x.Started.Compare(y.Started) })
	for _, w := range work {
		i, j := project.Locate(w.Dir, p.projects)
		h.worked[worktreeID{i, j}] = append(h.worked[worktreeID{i, j}], w)
		h.times[w.ID] = w
	}
	for _, m := range past.Moves() {
		h.moves[m.Thread] = append(h.moves[m.Thread], m)
	}
	return h
}

func actorOf(s session.Info) Actor {
	return Actor{ID: s.ID, Kind: s.Kind, Agent: s.KalfaAgent, Role: s.KalfaRole, Name: s.Called()}
}

func (h *historian) actor(id string) *Actor {
	if id == "" {
		return nil
	}
	if a, ok := h.actors[id]; ok {
		return &a
	}
	return &Actor{ID: id}
}

// events are what the sessions of each Agent did, by its place in the registry
// (noAgent for those that none owns), the newest first. The ones of a known
// day and no known time come after that day's others, and those of no known
// day last.
func (h *historian) events(now time.Time) map[int][]Event {
	out := map[int][]Event{}
	add := func(agent int, e Event) {
		if e.old(now) {
			return
		}
		out[agent] = append(out[agent], e)
	}
	for _, s := range h.sessions {
		add(h.agentOf(s), h.started(s))
	}
	for _, s := range h.ended {
		add(h.agentOf(s.Info()), h.started(s.Info()))
	}
	for i, w := range h.work {
		for _, t := range w.tasks {
			h.taskEvents(i, t, add)
		}
	}
	for _, r := range slices.Concat(h.agents.threads, h.agents.finished) {
		h.threadEvents(r, add)
	}
	for agent, events := range out {
		slices.SortStableFunc(events, func(x, y Event) int { return y.from().Compare(x.from()) })
		if agent == noAgent {
			out[agent] = lastOfEachProject(events)
			continue
		}
		out[agent] = events[:min(len(events), maxEvents)]
	}
	return out
}

func lastOfEachProject(events []Event) []Event {
	kept := map[string]int{}
	return slices.DeleteFunc(events, func(e Event) bool {
		kept[e.Project]++
		return kept[e.Project] > maxEvents
	})
}

func (h *historian) agentOf(s session.Info) int {
	if i, ok := h.owners.agentOf(s, h.projects); ok {
		return i
	}
	return noAgent
}

func (h *historian) started(s session.Info) Event {
	at := s.Started
	_, task := h.taskOf(s)
	e := Event{Kind: EventStart, At: &at, Session: h.actor(s.ID), By: h.actor(starterOf(s, task)), Place: filepath.Base(s.Dir)}
	if i, _ := project.Locate(s.Dir, h.projects); i >= 0 {
		e.Place, e.Project = h.projects[i].Name, h.projects[i].Name
	}
	return e
}

// taskEvents are the closed Sections of a Task and its close, the last first.
func (h *historian) taskEvents(project int, t kalfa.Task, add func(int, Event)) {
	sections, closed := momentsOf(t)
	event := func(kind EventKind, m moment, section string) {
		e := Event{Kind: kind, At: m.at, Day: m.day, Project: h.projects[project].Name, Task: clip(t.Goal), Section: section}
		if m.at != nil {
			e.Day = ""
		}
		agent, owned := noAgent, false
		if doer := h.doerOf(project, t, m); doer != nil {
			e.Session, agent = h.actor(doer.ID), h.agentOf(doer.Info)
		} else if trees := h.projects[project].Worktrees; len(trees) > 0 {
			if agent, owned = h.owners.repos[trees[0].Key]; !owned {
				agent = noAgent
			}
		}
		add(agent, e)
	}
	if t.Status == kalfa.StatusClosed {
		event(EventTask, closed, "")
	}
	for i, title := range slices.Backward(t.SectionTitles) {
		event(EventSection, sections[i], title)
	}
}

// doerOf is the session that did the work of a Task at a moment: the one that
// the Task names, else one in the checkout of the Task's branch that lived
// then, a worker for the Task of a worker. Of several it is the last that
// started, the best guess there is: kalfa names the session only for a Task with
// no branch, an orchestrator's or a worker's.
func (h *historian) doerOf(project int, t kalfa.Task, m moment) *workTime {
	if t.Session != nil {
		return h.holderOf(t, m)
	}
	if t.Branch == "" {
		return nil
	}
	for j, w := range h.projects[project].Worktrees {
		if w.Branch != t.Branch || w.Prunable {
			continue
		}
		for _, s := range slices.Backward(h.worked[worktreeID{project, j}]) {
			isWorkers := t.Thread != "" || t.Starter != nil
			if worksOnBranch(s.KalfaRole, j) && (!isWorkers || s.KalfaRole == kalfa.RoleWorker) && m.within(s.Started, s.ended) {
				return &s
			}
		}
	}
	return nil
}

// holderOf is the session that a Task names, if it had the Task at a moment.
// kalfa names only the last one that had it, so one that started later did not
// do it, and when the time is not known no one can say who did.
func (h *historian) holderOf(t kalfa.Task, m moment) *workTime {
	s, ok := h.times[t.Session.ID]
	if !ok || !is(t.Session, s.ID) || m.at == nil || !m.within(s.Started, s.ended) {
		return nil
	}
	return &s
}

// moment is when something of a Task happened, as far as kalfa knows it: at
// with its day, only a day, or neither.
type moment struct {
	at  *time.Time
	day string
}

func momentAt(at time.Time) moment { return moment{&at, dayOf(at)} }

func dayOf(at time.Time) string { return at.Local().Format(time.DateOnly) }

// within says that m may lie between two times; a zero end is no end.
func (m moment) within(start, end time.Time) bool {
	if m.at != nil {
		return !m.at.Before(start) && (end.IsZero() || !m.at.After(end))
	}
	return m.day == "" || m.day >= dayOf(start) && (end.IsZero() || m.day <= dayOf(end))
}

// momentsOf are the moments of a Task's Sections and of its close. A Section
// whose time kalfa does not know was closed between the moments around it: when
// those are of one day, that is its day.
func momentsOf(t kalfa.Task) (sections []moment, closed moment) {
	start, end := moment{day: t.Started}, moment{day: dayOf(t.Updated)}
	if t.Status == kalfa.StatusClosed {
		closed = moment{day: t.Closed}
		if t.ClosedAt != nil {
			closed = momentAt(*t.ClosedAt)
		}
		end = closed
	}
	sections = make([]moment, len(t.SectionTitles))
	for i := range sections {
		if i < len(t.SectionTimes) && t.SectionTimes[i] != nil {
			sections[i] = momentAt(*t.SectionTimes[i])
		}
	}
	// The day that each Section was closed on or before.
	latest := make([]string, len(sections))
	for i, s := range slices.Backward(sections) {
		end.day = cmp.Or(s.day, end.day)
		latest[i] = end.day
	}
	for i := range sections {
		start.day = cmp.Or(sections[i].day, start.day)
		if sections[i].day == "" && start.day == latest[i] {
			sections[i].day = start.day
		}
	}
	return sections, closed
}

// threadEvents are the moves of a thread, for the Agent that asked and for the
// one that was asked. Each opens its own session on the thread, else its main
// one.
func (h *historian) threadEvents(r kalfa.Request, add func(int, Event)) {
	asking, receiving := []*kalfa.HostSession{r.From.Session}, []*kalfa.HostSession{r.Taker}
	if r.Sessions != nil {
		asking, receiving = append(asking, r.Sessions.Asker), append(receiving, r.Sessions.Receiver)
	}
	sides := []struct {
		agent string
		refs  []*kalfa.HostSession
	}{{r.From.Agent, asking}, {r.To, receiving}}
	for _, side := range sides {
		agent, ok := h.owners.named[side.agent]
		if !ok {
			continue
		}
		on := h.main[agent]
		if i := slices.IndexFunc(side.refs, h.isLive); i >= 0 {
			on = side.refs[i].ID
		}
		for _, m := range slices.Backward(h.moves[r.ID]) {
			at := m.At
			add(agent, Event{Kind: EventThread, At: &at, Session: h.actor(on), Thread: &ThreadEvent{ID: r.ID, Summary: r.Summary, From: r.From.Agent, To: r.To, Verb: m.Verb, By: m.By}})
		}
	}
}

// from is the time that the event is sorted by: its own, else the start of its
// day, else none.
func (e Event) from() time.Time {
	if e.At != nil {
		return *e.At
	}
	day, _ := time.ParseInLocation(time.DateOnly, e.Day, time.Local)
	return day
}

func (e Event) old(now time.Time) bool {
	from := e.from()
	return !from.IsZero() && now.Sub(from) > activity.Kept
}

// maxGoal is how many characters of a Task's goal an event carries.
const maxGoal = 160

// clip is the first line of a goal, cut to maxGoal.
func clip(goal string) string {
	line, _, _ := strings.Cut(goal, "\n")
	if r := []rune(line); len(r) > maxGoal {
		return strings.TrimSpace(string(r[:maxGoal-1])) + "…"
	}
	return line
}

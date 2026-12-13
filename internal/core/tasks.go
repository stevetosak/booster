package core

import (
	"regexp"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/feed"
)

// taskCommand is a command that writes a Task Record.
var taskCommand = regexp.MustCompile(`\bkalfa (task|section)\b`)

// followTasks has the Board read the Tasks of a Project again when something
// says that they changed, so that the cards show it within seconds and nothing
// runs at rest. The signs in the feed are: an agent's session that starts, ends
// or leaves its turn, the end of one of kalfa's commands in it, and a card that
// is tied to another Task. A close that says its work is done and a result that
// comes are signs of their own calls.
func (s *Server) followTasks() {
	views, stop := s.feed.Subscribe()
	defer stop()
	var last taskSigns
	for {
		select {
		case <-s.stopping:
			return
		case v := <-views:
			next := signsOf(v)
			for project := range next.changedSince(last) {
				s.overview.Changed(project)
			}
			last = next
		}
	}
}

// taskSigns is what a view says of where the Tasks may change.
type taskSigns struct {
	agents map[string]agentSign // by the session's id
	linked map[cards.Task]bool  // the Tasks that open cards are tied to, or wait for
}

type agentSign struct {
	project string
	working bool
	command bool // it runs a command that writes a Task Record
}

func signsOf(v feed.View) taskSigns {
	out := taskSigns{agents: map[string]agentSign{}, linked: map[cards.Task]bool{}}
	for _, ses := range v.Sessions {
		if ses.Status != nil && ses.Project != "" {
			out.agents[ses.ID] = agentSign{
				project: ses.Project,
				working: ses.Status.State == agentstate.Working,
				command: ses.Tool != nil && taskCommand.MatchString(ses.Tool.Detail),
			}
		}
	}
	for _, c := range v.Cards {
		if c.Task != nil && c.Closed == nil && !c.Made {
			out.linked[*c.Task] = true
		}
		if c.Start != nil {
			if project, task, ok := cardwork.TaskOf(c.Start.For); ok {
				out.linked[cards.Task{Project: project, ID: task}] = true
			}
		}
	}
	return out
}

// changedSince gives the Projects whose Tasks may have changed since last.
func (now taskSigns) changedSince(last taskSigns) map[string]bool {
	out := map[string]bool{}
	for id, a := range now.agents {
		before, had := last.agents[id]
		if !had || before.working && !a.working || before.command && !a.command {
			out[a.project] = true
		}
	}
	for id, a := range last.agents {
		if _, lives := now.agents[id]; !lives {
			out[a.project] = true
		}
	}
	for task := range now.linked {
		if !last.linked[task] {
			out[task.Project] = true
		}
	}
	return out
}

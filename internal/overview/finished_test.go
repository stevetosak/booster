package overview

import (
	"reflect"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// finish ends the live session id: its work is done, as the Task says.
func (w *world) finish(t *testing.T, id, task string) {
	t.Helper()
	for i, s := range w.sessions {
		if s.ID == id {
			s.Finished = &session.Finish{Task: task, Text: "merged"}
			w.sessions = append(w.sessions[:i:i], w.sessions[i+1:]...)
			w.src.Activity.Ended(s)
			return
		}
	}
	t.Fatalf("no session %s", id)
}

// TestAFinishedSessionKeepsItsPlace: the tree is the same before and after its
// end, and the row goes with the log's.
func TestAFinishedSessionKeepsItsPlace(t *testing.T) {
	const worker, request, main, orchestrator = kalfa.RoleWorker, kalfa.RoleRequest, kalfa.RoleMain, kalfa.RoleOrchestrator
	for _, c := range []struct {
		name     string
		sessions []session.Info
		threads  []kalfa.Request
		ends     string
		before   map[string]string
		after    map[string]string // with the row taken away
	}{
		{
			name:     "a worker of the main session, between two others",
			sessions: []session.Info{of("m", main, ""), of("w1", worker, "m"), of("w2", worker, "m"), of("w3", worker, "m")},
			ends:     "w2",
			before:   map[string]string{"main": "m", "workers": "w1 w2 w3"},
			after:    map[string]string{"main": "m", "workers": "w1 w3"},
		},
		{
			name:     "a worker over the session that it started",
			sessions: []session.Info{of("m", main, ""), of("w", worker, "m"), of("deep", "", "w")},
			ends:     "w",
			before:   map[string]string{"main": "m", "workers": "w(deep)"},
			after:    map[string]string{"main": "m", "yours": "deep"},
		},
		{
			name:     "a worker of an orchestrator",
			sessions: []session.Info{of("m", main, ""), of("o", orchestrator, "m"), of("w", worker, "o")},
			ends:     "w",
			before:   map[string]string{"main": "m", "o": "w →"},
			after:    map[string]string{"main": "m", "o": "→"},
		},
		{
			name:     "a worker of a thread",
			sessions: []session.Info{of("m", main, ""), of("q", request, ""), of("w", worker, "q")},
			threads:  []kalfa.Request{thread("r-1", "infra", "kalfa", nil, nil, booster("q"))},
			ends:     "w",
			before:   map[string]string{"main": "m", "r-1": "q: w"},
			after:    map[string]string{"main": "m", "r-1": "q:"},
		},
		{
			name:     "an orchestrator over a worker that still runs",
			sessions: []session.Info{of("m", main, ""), of("o", orchestrator, "m"), of("w", worker, "o")},
			ends:     "o",
			before:   map[string]string{"main": "m", "o": "w →"},
			after:    map[string]string{"main": "m", "workers": "w"},
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			w := treeWorld(c.sessions...)
			w.kalfa.requests = c.threads
			look := func(when string, want map[string]string) {
				t.Helper()
				if got := outlines(w.tree(t).Agents[1]); !reflect.DeepEqual(got, want) {
					t.Errorf("%s:\n got %v\nwant %v", when, got, want)
				}
			}
			look("while it lives", c.before)
			w.finish(t, c.ends, "t")
			look("after its end", c.before)
			w.src.Activity.TakeAway(c.ends)
			look("with no row", c.after)
		})
	}
}

// TestAFinishedMainSessionIsNoHeader: an Agent has the main session that lives.
func TestAFinishedMainSessionIsNoHeader(t *testing.T) {
	w := treeWorld(of("m1", kalfa.RoleMain, ""), of("m2", kalfa.RoleMain, ""))
	w.finish(t, "m1", "t")
	if got, want := outlines(w.tree(t).Agents[1]), map[string]string{"main": "m2", "yours": "m1"}; !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

// TestAFinishedSessionNamesItsTask: by the id that its close gave, also when
// its worktree is gone, and in the feed of what happened it is there once.
func TestAFinishedSessionNamesItsTask(t *testing.T) {
	w := treeWorld(of("m", kalfa.RoleMain, ""), in(of("w", kalfa.RoleWorker, "m"), "/src/booster-feat"))
	w.kalfa.tasks = map[string][]kalfa.Task{
		"/src/infra":   {{ID: "feat", Goal: "another Agent's", Status: kalfa.StatusClosed, Closed: "2026-12-01"}},
		"/src/booster": {{ID: "next", Goal: "the next work there", Branch: "feat", Status: kalfa.StatusOpen}, {ID: "feat", Goal: "builds", Branch: "feat", Status: kalfa.StatusClosed, Closed: "2026-12-01"}},
	}
	w.finish(t, "w", "feat")
	w.projects[1].Worktrees = []project.Worktree{w.projects[1].Worktrees[0]}
	w.now = w.now.Add(time.Hour)
	g := w.tree(t).Agents[1]
	if n := g.Workers[0]; n.ID != "w" || n.Task == nil || n.Task.Goal != "builds" {
		t.Errorf("the finished worker: %+v, its Task %+v", n, n.Task)
	}
	starts := 0
	for _, e := range g.Activity {
		if e.Kind == EventStart && e.Session.ID == "w" {
			starts++
		}
	}
	if starts != 1 {
		t.Errorf("the activity has its start %d times, want 1", starts)
	}

	w = treeWorld(of("m", kalfa.RoleMain, ""), of("w", kalfa.RoleWorker, "m"))
	w.finish(t, "w", "unknown")
	if n := w.tree(t).Agents[1].Workers[0]; n.Task != nil {
		t.Errorf("a Task that kalfa does not list: %+v", n.Task)
	}
}

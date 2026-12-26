package overview

import (
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/project"
)

// TookIn says that a sync brought files of kalfa's Shared home here, by their paths; none
// where they are not known. What the cards and the Agents go by is read again at once: the
// Tasks of the Projects that a path is of, and the registry with its threads where one is
// of no Project. All else is read when it is asked for next. It does not block.
func (o *Overview) TookIn(paths []string) {
	o.mu.Lock()
	for _, r := range o.projects {
		r.rest = unlessDone(r.rest)
		if len(paths) == 0 {
			r.tasks = unlessDone(r.tasks)
		}
	}
	o.personal = unlessDone(o.personal)
	if slices.ContainsFunc(paths, func(path string) bool { return !strings.Contains("/"+path, project.MemoryPart) }) {
		o.beginAgents()
	} else if len(paths) == 0 {
		o.agents = unlessDone(o.agents)
	}
	o.mu.Unlock()
	if len(paths) > 0 {
		go o.tasksIn(paths)
	}
}

func (o *Overview) tasksIn(paths []string) {
	overview, err := o.src.Projects()
	if err != nil {
		return
	}
	for _, p := range overview.Projects {
		if slices.ContainsFunc(paths, p.HasMemory) {
			o.Changed(p.Name)
		}
	}
}

// unlessDone forgets a read that has ended, so that the next question reads anew.
func unlessDone[T dated](r *read[T]) *read[T] {
	if r == nil || !r.running() {
		return nil
	}
	return r
}

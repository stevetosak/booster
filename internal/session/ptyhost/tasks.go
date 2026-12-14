package ptyhost

import (
	"log"
	"slices"
	"sync"
	"time"

	"golang.org/x/sys/unix"

	"github.com/stevetosak/booster/internal/agentstate"
)

// An agent says which background tasks run on only when its turn ends, and it
// wakes when one of them ends by itself. One that the Operator stops in Claude
// Code's list of tasks reports nothing, so the session would show work for
// ever. Claude Code (2.1.347) runs each shell and each monitor as a child that
// leads a session of its own, so the system tells when one is gone.

// tasksPoll is how often the programs that an idle agent left running are
// looked at; one look is a system call for each of them.
const tasksPoll = 2 * time.Second

// tasks follows the programs that an agent left running at the end of its turn.
type tasks struct {
	poll time.Duration

	mu      sync.Mutex
	count   int   // how many the agent's last report named; 0 for none to follow
	leaders []int // their processes; none before the first look
	polling bool  // followTasks runs
}

// report takes what the agent says, and follows the programs it left running.
// own is that of Tracker.Report.
func (s *ptySession) report(r agentstate.Report) (own bool) {
	t := &s.tasks
	t.mu.Lock() // no look may count for the turn after it
	defer t.mu.Unlock()
	own = s.agent.Report(r)
	switch r.Event {
	case agentstate.Started, agentstate.Prompted:
		t.count, t.leaders = 0, nil
	case agentstate.Finished:
		t.count, t.leaders = r.Programs, nil
		if t.count > 0 && !t.polling {
			t.polling = true
			go s.followTasks()
		}
	}
	return own
}

// followTasks looks at the programs until none runs, the next turn begins or
// the agent's program ends.
func (s *ptySession) followTasks() {
	tick := time.NewTicker(s.tasks.poll)
	defer tick.Stop()
	for {
		select {
		case <-s.done:
			return
		case <-tick.C:
			if !s.lookAtTasks() {
				return
			}
		}
	}
}

// lookAtTasks tells the agent's tracker how many of the programs still run, and
// reports whether there are any to look at again.
func (s *ptySession) lookAtTasks() bool {
	t := &s.tasks
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.count > 0 && t.leaders == nil {
		// The first look is one poll after the report, so the agent's hooks,
		// which lead sessions too, are gone for the most part.
		if t.leaders = s.leaders(); len(t.leaders) < t.count {
			// This agent runs its tasks in another way: its report stands.
			t.count, t.leaders = 0, nil
		}
	}
	if t.count > 0 {
		t.leaders = slices.DeleteFunc(t.leaders, func(pid int) bool { return !leads(pid) })
		s.agent.ProgramsRun(len(t.leaders))
		if len(t.leaders) == 0 {
			t.count = 0
		}
	}
	t.polling = t.count > 0
	return t.polling
}

// leaders are the children of the session's program that lead a session of
// their own.
func (s *ptySession) leaders() []int {
	all, err := processes()
	if err != nil {
		log.Printf("session %s: the background tasks: %v", s.info.ID, err)
	}
	var out []int
	for _, p := range all {
		if p.parent == s.cmd.Process.Pid && p.session == p.pid && !p.ended() {
			out = append(out, p.pid)
		}
	}
	return out
}

// leads reports whether the process still runs and leads its session.
func leads(pid int) bool {
	session, err := unix.Getsid(pid)
	return err == nil && session == pid
}

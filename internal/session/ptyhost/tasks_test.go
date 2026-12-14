package ptyhost

import (
	"fmt"
	"os"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
)

// taskScript is an agent that starts background tasks as Claude Code does, each
// the leader of a session of its own, and names their processes. The loop lets
// bash see the end of each, as Claude Code does. (macOS has no setsid(1).)
const taskScript = `for i in $(seq "$TASKS"); do
  perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' sleep 300 &
  printf 'task:%s\n' "$!"
done
printf 'ready\n'
while :; do sleep 0.05; done`

func readFile(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// taskAgent starts an agent with so many background tasks, and gives their
// processes.
func taskAgent(t *testing.T, count int) (*Host, string, []int) {
	t.Helper()
	o := restoreOptions(t)
	o.tasksPoll = 50 * time.Millisecond
	agent := o.Programs[kindAgent]
	agent.Argv, agent.Env = []string{"bash", "-c", taskScript, "agent"}, []string{fmt.Sprintf("TASKS=%d", count)}
	o.Programs[kindAgent] = agent
	h := New(o)
	t.Cleanup(h.Shutdown)
	id := create(t, h, kindAgent, t.TempDir()).ID
	a := waitSnapshot(t, h, id, "ready")
	defer a.Detach()
	var pids []int
	for line := range strings.FieldsSeq(string(a.Snapshot())) {
		var pid int
		if n, _ := fmt.Sscanf(line, "task:%d", &pid); n == 1 {
			pids = append(pids, pid)
			t.Cleanup(func() { _ = syscall.Kill(pid, syscall.SIGKILL) })
			eventually(t, "the task leads its session", func() bool { return leads(pid) })
		}
	}
	if len(pids) != count {
		t.Fatalf("the agent started %v, want %d tasks", pids, count)
	}
	return h, id, pids
}

// runs waits until the Operator is shown so many background tasks.
func runs(t *testing.T, h *Host, id string, count int) {
	t.Helper()
	want := agentstate.Working
	if count == 0 {
		want = agentstate.Idle
	}
	eventually(t, fmt.Sprintf("%s with %d in the background", want, count), func() bool {
		got := shownOf(t, h, id)
		return got.State == want && got.Background == count
	})
}

// TestATaskThatReportsNoEnd: one that the Operator stops in the agent's own
// list says nothing; the system does.
func TestATaskThatReportsNoEnd(t *testing.T) {
	h, id, pids := taskAgent(t, 2)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	report(t, h, id, agentstate.Report{Event: agentstate.Finished, Background: 2, Programs: 2})
	runs(t, h, id, 2)
	time.Sleep(200 * time.Millisecond)
	runs(t, h, id, 2)
	for i, pid := range pids {
		if err := syscall.Kill(pid, syscall.SIGKILL); err != nil {
			t.Fatal(err)
		}
		runs(t, h, id, 1-i)
	}
	// The prompts and the closes keep to what the agent said.
	if got := infoOf(t, h, id).Status; got.State != agentstate.Idle || got.Background != 2 {
		t.Errorf("the agent's own state is now %+v", got)
	}
	eventually(t, "nothing is looked at any more", func() bool {
		s, _ := h.get(id)
		s.tasks.mu.Lock()
		defer s.tasks.mu.Unlock()
		return !s.tasks.polling
	})
}

// TestTheReportStandsWhereTheSystemShowsNoTask: an agent that runs its tasks in
// another way is at work until it says otherwise.
func TestTheReportStandsWhereTheSystemShowsNoTask(t *testing.T) {
	h, id, _ := taskAgent(t, 1)
	report(t, h, id, agentstate.Report{Event: agentstate.Finished, Background: 2, Programs: 2})
	time.Sleep(300 * time.Millisecond)
	runs(t, h, id, 2)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted, Woken: true})
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	runs(t, h, id, 0)
}

// TestTheNextTurnSaysWhatRuns: a task of the turn before does not count for the
// next one.
func TestTheNextTurnSaysWhatRuns(t *testing.T) {
	h, id, pids := taskAgent(t, 2)
	report(t, h, id, agentstate.Report{Event: agentstate.Finished, Background: 2, Programs: 2})
	runs(t, h, id, 2)
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	if err := syscall.Kill(pids[0], syscall.SIGKILL); err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)
	report(t, h, id, agentstate.Report{Event: agentstate.Finished, Background: 1, Programs: 1})
	time.Sleep(200 * time.Millisecond)
	runs(t, h, id, 1)
}

// TestNoTaskOutlivesTheCore: the next core resumes the agent in a new process,
// which left nothing running.
func TestNoTaskOutlivesTheCore(t *testing.T) {
	h, id, _ := taskAgent(t, 1)
	report(t, h, id, agentstate.Report{Event: agentstate.Started})
	report(t, h, id, agentstate.Report{Event: agentstate.Finished, Background: 1, Programs: 1})
	runs(t, h, id, 1)
	o := h.opts
	h.Shutdown()
	next := New(o)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	report(t, next, id, agentstate.Report{Event: agentstate.Started})
	runs(t, next, id, 0)
}

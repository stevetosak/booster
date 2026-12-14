package cli

import (
	"errors"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// TestWaitIdle: wait returns at the first idle state with no background
// task, and fails for a missing session, a program that is no agent and a
// timeout. What the Operator is shown of the agent, here a question in its last
// text, does not count.
func TestWaitIdle(t *testing.T) {
	states := []agentstate.Status{{State: agentstate.Working}, {State: agentstate.Idle, Background: 1}, {State: agentstate.Waiting}, {State: agentstate.Idle}}
	clock := time.Unix(0, 0)
	now := func() time.Time { return clock }
	sleep := func(d time.Duration) { clock = clock.Add(d) }
	asked := 0
	list := func() ([]session.Info, error) {
		st := states[min(asked, len(states)-1)]
		asked++
		return []session.Info{{ID: "other"}, {ID: "s1", Status: &st, Shown: &agentstate.Shown{State: agentstate.Waiting, Question: "Merge it?"}}}, nil
	}
	if err := waitIdle(list, "s1", time.Minute, now, sleep); err != nil || asked != 4 {
		t.Fatalf("waitIdle: %v after %d answers; want nil after 4", err, asked)
	}

	asked = 0
	if err := waitIdle(list, "s1", time.Second, now, sleep); !errors.Is(err, errTimeout) {
		t.Errorf("a turn longer than the timeout: %v; want errTimeout", err)
	}
	if err := waitIdle(list, "gone", time.Minute, now, sleep); !errors.Is(err, session.ErrNoSession) {
		t.Errorf("a missing session: %v; want ErrNoSession", err)
	}
	shell := func() ([]session.Info, error) { return []session.Info{{ID: "sh"}}, nil }
	if err := waitIdle(shell, "sh", time.Minute, now, sleep); err == nil {
		t.Error("a shell: nil; want an error")
	}
}

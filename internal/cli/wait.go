package cli

import (
	"errors"
	"flag"
	"fmt"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// waitPoll is how often wait asks the core for the session's state.
const waitPoll = 500 * time.Millisecond

// errTimeout means the agent did not become idle in time.
var errTimeout = errors.New("timed out")

func runWait(e env, args []string) error {
	flags := flag.NewFlagSet("wait", flag.ContinueOnError)
	timeout := flags.Duration("timeout", 2*time.Hour, "how long to wait")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 1 {
		return usageError("usage: booster wait [-timeout D] <id>")
	}
	return waitIdle(e.client().List, flags.Arg(0), *timeout, time.Now, time.Sleep)
}

// waitIdle returns when the agent of session id is idle with no background
// task: its turn ended and nothing wakes it by itself. Another program (kalfa's
// Reset) types into the session only then.
func waitIdle(list func() ([]session.Info, error), id string, timeout time.Duration, now func() time.Time, sleep func(time.Duration)) error {
	until := now().Add(timeout)
	for {
		sessions, err := list()
		if err != nil {
			return err
		}
		s, ok := find(sessions, id)
		if !ok {
			return fmt.Errorf("%w: %s", session.ErrNoSession, id)
		}
		if s.Status == nil {
			return fmt.Errorf("session %s is no agent", id)
		}
		if s.Status.State == agentstate.Idle && s.Status.Background == 0 {
			return nil
		}
		if !now().Before(until) {
			return fmt.Errorf("%w: session %s is %s after %s", errTimeout, id, s.Status.State, timeout)
		}
		sleep(waitPoll)
	}
}

func find(sessions []session.Info, id string) (session.Info, bool) {
	for _, s := range sessions {
		if s.ID == id {
			return s, true
		}
	}
	return session.Info{}, false
}

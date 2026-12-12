package cli

import (
	"context"
	"io"
	"os"
	"time"

	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/core"
)

const (
	// hookTimeout bounds a hook, with its start under 2 s: the agent waits
	// for it.
	hookTimeout = 1500 * time.Millisecond
	// maxHookInput bounds what a hook reads; a tool's input may be large.
	maxHookInput = 64 << 20
)

// runHook passes one event of an agent on to the core. It runs inside the
// agent, so it prints nothing, never fails and ends soon: an exit status or
// an output could stop the agent's turn or reach its context.
func runHook(_ env, args []string) error {
	time.AfterFunc(hookTimeout, func() { os.Exit(0) })
	if len(args) == 1 && args[0] == "claude" {
		forwardClaude(os.Stdin, os.Getenv(agents.EnvSocket), os.Getenv(agents.EnvSession))
	}
	return nil
}

func forwardClaude(input io.Reader, socket, id string) {
	if socket == "" || id == "" {
		return // not one of booster's sessions
	}
	h, err := agents.ReadClaudeHook(io.LimitReader(input, maxHookInput))
	if err != nil {
		return
	}
	c := core.NewClient(core.Paths{Socket: socket}) // runHook's timer bounds its calls
	if r, ok := h.State(); ok {
		_ = c.Report(context.Background(), id, r)
	}
	if r, ok := h.Work(); ok {
		_ = c.ReportWork(context.Background(), id, r)
	}
}

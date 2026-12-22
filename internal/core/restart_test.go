package core

import (
	"context"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/setup"
)

func TestRestartOverTheAPI(t *testing.T) {
	claude := setup.Tool{ID: "claude", Fault: "claude does not run: bad install"}
	p, _, _ := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) {
		c.Harnesses = func(context.Context, bool) []setup.Tool { return []setup.Tool{claude, {ID: "pi"}} }
	})
	c := NewClient(p)
	if plan, err := c.RestartAgents(false); err != nil || len(plan.Sessions) != 0 || len(plan.Harnesses) != 0 {
		t.Fatalf("with no session: %+v, %v", plan, err)
	}
	info, err := c.Create(session.Spec{Kind: session.KindClaude, Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Create(session.Spec{Kind: session.KindShell, Dir: t.TempDir()}); err != nil {
		t.Fatal(err)
	}
	if err := c.Report(context.Background(), info.ID, agentstate.Report{Event: agentstate.Prompted}); err != nil {
		t.Fatal(err)
	}
	if _, err := c.RestartAgents(true); err == nil || !strings.Contains(err.Error(), "no session was restarted: claude does not run: bad install") {
		t.Fatalf("with a harness that does not run: %v", err)
	}
	restartOf := func() session.WaitReason {
		t.Helper()
		list, err := c.List()
		if err != nil {
			t.Fatal(err)
		}
		for _, s := range list {
			if s.ID == info.ID {
				return s.Restart
			}
		}
		t.Fatal("the session is gone")
		return ""
	}
	if got := restartOf(); got != "" {
		t.Errorf("the refused restart waits: %q", got)
	}
	claude = setup.Tool{ID: "claude", Found: true, Version: "2.0"}
	plan, err := c.RestartAgents(false)
	if err != nil || len(plan.Harnesses) != 1 || plan.Harnesses[0].Version != "2.0" || len(plan.Sessions) != 1 || plan.Sessions[0] != (session.RestartStep{Session: info.ID, Kind: session.KindClaude, Holds: session.WaitTurn}) {
		t.Fatalf("plan %+v, %v", plan, err)
	}
	if got := restartOf(); got != session.WaitTurn {
		t.Errorf("the restart waits: %q", got)
	}
	if err := c.KeepAgents(); err != nil {
		t.Fatal(err)
	}
	if got := restartOf(); got != "" {
		t.Errorf("after the cancel the restart waits: %q", got)
	}
}

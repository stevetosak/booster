package cli

import (
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/setup"
)

func TestPrintRestart(t *testing.T) {
	plan := core.RestartPlan{
		Harnesses: []setup.Tool{{ID: "claude", Found: true, Version: "2.0.0"}},
		Sessions: []session.RestartStep{
			{Session: "1a2b3c4d", Kind: "claude"},
			{Session: "5e6f7a8b", Kind: "claude", Holds: session.WaitDraft},
		},
	}
	sessions := []session.Info{{ID: "1a2b3c4d", Name: "cart"}, {ID: "5e6f7a8b", Name: "pier"}}
	tests := []struct {
		name string
		plan core.RestartPlan
		now  bool
		want []string
	}{
		{"none", core.RestartPlan{}, false, []string{"no agent's session runs"}},
		{"waits", plan, false, []string{"claude 2.0.0", `1a2b3c4d  claude  "cart"  restarts now`, `5e6f7a8b  claude  "pier"  waits for the text in its input that is not sent`}},
		{"now", plan, true, []string{"claude 2.0.0", `1a2b3c4d  claude  "cart"  restarts now`, `5e6f7a8b  claude  "pier"  restarts now`}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var out strings.Builder
			printRestart(&out, tt.plan, sessions, tt.now)
			if got, want := out.String(), strings.Join(tt.want, "\n")+"\n"; got != want {
				t.Errorf("printed\n%swant\n%s", got, want)
			}
		})
	}
}

func TestEveryHoldHasItsText(t *testing.T) {
	for _, why := range []session.WaitReason{"", session.WaitQuiet, session.WaitTurn, session.WaitQuestion, session.WaitDraft, session.WaitPanel, session.WaitQueue, session.WaitBackground, session.WaitWakeup} {
		if restartHolds[why] == "" {
			t.Errorf("no text for %q", why)
		}
	}
}

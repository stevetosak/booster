package cli

import (
	"flag"
	"fmt"
	"io"
	"os"

	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/session"
)

var restartHolds = map[session.WaitReason]string{
	"":                     "restarts now",
	session.WaitQuiet:      "restarts in a moment",
	session.WaitTurn:       "waits for the end of its turn",
	session.WaitQuestion:   "waits for your answer to its question",
	session.WaitDraft:      "waits for the text in its input that is not sent",
	session.WaitPanel:      "waits for a menu or another panel in it to close",
	session.WaitQueue:      "waits for a close that comes first",
	session.WaitBackground: "waits for its background tasks",
	session.WaitWakeup:     "waits for the wakeup that it planned",
}

func runRestart(e env, args []string) error {
	flags := flag.NewFlagSet("restart", flag.ContinueOnError)
	now := flags.Bool("now", false, "do not wait: a turn is cut off, background tasks end and text that is not sent is lost")
	cancel := flags.Bool("cancel", false, "leave the sessions that still wait for their restart as they are")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 0 || *now && *cancel {
		return usageError("usage: booster restart [-now | -cancel]")
	}
	if *cancel {
		return e.client().KeepAgents()
	}
	sessions, err := e.client().List()
	if err != nil {
		return err
	}
	plan, err := e.client().RestartAgents(*now)
	if err != nil {
		return err
	}
	printRestart(os.Stdout, plan, sessions, *now)
	return nil
}

func printRestart(w io.Writer, plan core.RestartPlan, sessions []session.Info, now bool) {
	if len(plan.Sessions) == 0 {
		fmt.Fprintln(w, "no agent's session runs")
		return
	}
	for _, tool := range plan.Harnesses {
		fmt.Fprintf(w, "%s %s\n", tool.ID, tool.Version)
	}
	for _, step := range plan.Sessions {
		info, _ := find(sessions, step.Session)
		holds := restartHolds[step.Holds]
		if now {
			holds = restartHolds[""]
		}
		fmt.Fprintf(w, "%s  %-6s  %q  %s\n", step.Session, step.Kind, info.Called(), holds)
	}
}

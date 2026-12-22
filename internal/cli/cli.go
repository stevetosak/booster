// Package cli is booster's command line. One binary has every role: the
// window (the default command), the core that owns the agent sessions, and
// the tools that talk to a running core over its Unix socket.
package cli

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"strings"
	"text/tabwriter"

	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/instance"
)

// errUsage means the command line was wrong. The fault is already on stderr.
var errUsage = errors.New("usage")

// errNotReady means that booster prompt -if-ready typed nothing. The reason is
// already on stderr.
var errNotReady = errors.New("not ready")

// command is one subcommand of booster.
type command struct {
	name    string
	args    string // the arguments, for the usage text
	summary string
	run     func(env, []string) error
}

// env is what the commands get from main.
type env struct {
	page fs.FS             // the built page of the window
	inst instance.Instance // which booster this is
}

// paths are the files of this instance's core.
func (e env) paths() core.Paths { return core.PathsIn(e.inst.RuntimeDir()) }

// client reaches this instance's core over its Unix socket. A program in one
// of booster's sessions reaches the core that runs it, unless BOOSTER_INSTANCE
// names another instance.
func (e env) client() *core.Client {
	if socket := e.hostSocket(); socket != "" {
		return core.NewClient(core.Paths{Socket: socket})
	}
	return core.NewClient(e.paths())
}

// hostSocket is the socket of the core that runs this program in one of its
// sessions; "" outside booster's sessions, or when BOOSTER_INSTANCE names
// another instance. A core that was itself started with BOOSTER_INSTANCE gives
// it to its sessions, where it names their own.
func (e env) hostSocket() string {
	socket := os.Getenv(agents.EnvSocket)
	if os.Getenv(instance.EnvName) != "" && socket != e.paths().Socket {
		return ""
	}
	return socket
}

// callingSession is the id of the session this program runs in, in the core
// that client reaches; "" when that core did not start it.
func (e env) callingSession() string {
	if e.hostSocket() == "" {
		return ""
	}
	return os.Getenv(agents.EnvSession)
}

func commands() []command {
	return []command{
		{"window", "[-session ID] [-x X -y Y]", "open the window, or bring it to the front (the default); start the core if none runs", runWindow},
		{"core", "", "run the core in the foreground", runCore},
		{"list", "[-json]", "list the core's sessions", runList},
		{"new", "[-kind claude|pi|shell] [-dir D] [-agent A]", "start a session and print its id; -role main|worker with -agent; -prompt P: the agent's first", runNew},
		{"prompt", "[-submit=false] [-now | -if-ready] <id> <text | ->", "send an Action prompt to a session, as its agent's next turn unless -now; -if-ready: at once or not at all (status 3)", runPrompt},
		{"result", "-agent <name> [-session ID] <text | ->", "say that the result of an Agent's work waits for a session, else for the Agent's main session (kalfa runs it)", runResult},
		{"wait", "[-timeout D] <id>", "wait until the session's agent is idle with no background task (its turn ended)", runWait},
		{"rename", "<id> <name>", "name a session; an empty name takes the name away", runRename},
		{"close", "[-idle [-finished <task>]] <id> [<text | ->]", "end a session; with -idle once its agent's turn has ended; -finished: its work is done, so its row stays in the Agents tree with the text (kalfa runs it)", runClose},
		{"restart", "[-now | -cancel]", "start the program of every agent's session again, in its conversation, so that it runs the harness that is installed now; each once its turn has ended, unless -now; -cancel: leave those that still wait", runRestart},
		{"stop", "", "stop the core and every session", runStop},
		{"hook", "claude", "pass an agent's event on to the core (the agents run it)", runHook},
		{"statusline", "claude", "pass a status line's input on to the core, then run the Operator's own (Claude Code runs it)", runStatusLine},
		{"overview", "[-refresh] [-json]", "print the Tasks, Plans and deferred items of every Project", runOverview},
		{"board", "[-refresh] [-json]", "the same as overview, which had this name before", runOverview},
		{"card", "<command> ...", "list, read, shape and link the cards of the Operator's Board, for agents (booster card help)", runCard},
		{"project", "<command> ...", "manage the Projects (booster project help)", runProject},
	}
}

// Main runs the command that args (os.Args[1:]) name, reports its fault and
// returns the status that booster exits with.
func Main(args []string, page fs.FS) int {
	switch err := run(args, page); {
	case err == nil, errors.Is(err, flag.ErrHelp):
		return 0
	case errors.Is(err, errUsage):
		return 2
	case errors.Is(err, errNotReady):
		return 3
	default:
		log.Print(err)
		return 1
	}
}

// run runs the command that args name. With no command, or with a flag first,
// it opens the window.
func run(args []string, page fs.FS) error {
	name := "window"
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		name, args = args[0], args[1:]
	}
	inst, err := instance.Current()
	if err != nil {
		return err
	}
	return dispatch("booster", commands(), env{page: page, inst: inst}, name, args)
}

// dispatch runs the command of the table cmds that name names; prog is what
// the usage text calls the table.
func dispatch(prog string, cmds []command, e env, name string, args []string) error {
	if name == "help" {
		usage(os.Stdout, prog, cmds)
		return nil
	}
	for _, c := range cmds {
		if c.name == name {
			return c.run(e, args)
		}
	}
	fmt.Fprintf(os.Stderr, "%s: unknown command %q\n\n", prog, name)
	usage(os.Stderr, prog, cmds)
	return errUsage
}

// usageError reports a wrong command line on stderr and returns errUsage.
func usageError(format string, a ...any) error {
	fmt.Fprintf(os.Stderr, "booster: "+format+"\n", a...)
	return errUsage
}

// parse parses a command's flags. The flag package reports a wrong flag
// itself; -h and -help return flag.ErrHelp.
func parse(flags *flag.FlagSet, args []string) error {
	err := flags.Parse(args)
	if err != nil && !errors.Is(err, flag.ErrHelp) {
		return errUsage
	}
	return err
}

func usage(w io.Writer, prog string, cmds []command) {
	fmt.Fprintf(w, "Usage: %s [command] [arguments]\n\n", prog)
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	for _, c := range cmds {
		fmt.Fprintf(tw, "  %s %s\t%s\n", c.name, c.args, c.summary)
	}
	fmt.Fprintf(tw, "  help\tshow this text\n")
	_ = tw.Flush()
}

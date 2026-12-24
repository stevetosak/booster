// Package headless starts Claude Code with no screen (claude -p) for booster's
// own questions: Ask about code, the sort of Inbox and the name of a session's
// work. Such a run changes nothing, takes no settings, hooks or MCP servers of
// the Operator's, and goes on the Operator's Claude subscription, never on an
// API that is paid by use.
package headless

import (
	"cmp"
	"context"
	"os/exec"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/priority"
	"github.com/stevetosak/booster/internal/shellenv"
)

// Program is Claude Code's program, found on the core's PATH.
const Program = "claude"

// Choice is the model and the effort of a run, as Claude Code's --model and
// --effort name them.
type Choice struct {
	Model  string
	Effort string
}

// Or is the choice with each empty field filled from another one.
func (c Choice) Or(other Choice) Choice {
	return Choice{Model: cmp.Or(c.Model, other.Model), Effort: cmp.Or(c.Effort, other.Effort)}
}

// Args are the arguments of a run that may read, then its own.
func Args(c Choice, own ...string) []string { return args(c, "Read,Grep,Glob,Bash", own) }

// TextArgs are the arguments of a run that only answers: it has no tool at all.
func TextArgs(c Choice, own ...string) []string { return args(c, "", own) }

func args(c Choice, tools string, own []string) []string {
	return append([]string{
		"-p",
		// No settings files of the Operator's or the checkout's (so no
		// hooks), no MCP servers, no plugins' language servers, and the
		// file tools confined to the working folder and those of --add-dir.
		"--restricted", "--strict-mcp-config",
		"--tools", tools,
		// No allow rule: Bash runs only Claude Code's own set of read-only
		// commands (read-only git among them) and refuses every other.
		"--permission-mode", "dontAsk",
		"--model", c.Model, "--effort", c.Effort,
	}, own...)
}

// paid names the variables that take Claude Code off the Operator's
// subscription: a key, or another provider. claude -p uses a key that it finds
// without asking.
var paid = []string{
	"ANTHROPIC_API_KEY=",
	"ANTHROPIC_AUTH_TOKEN=",
	"ANTHROPIC_BASE_URL=",
	"CLAUDE_CODE_USE_",
}

// thinks names the variables that Claude Code takes before a run's own --effort:
// with a high one in the Operator's shell a run of 3 seconds takes 25.
var thinks = []string{
	"CLAUDE_CODE_EFFORT_LEVEL=",
	"MAX_THINKING_TOKENS=",
}

// Env is the environment of a run: environ without what ties it to the session
// that the core was started from, without what would make it a paid one, and
// without another effort than its own.
func Env(environ []string) []string {
	return slices.DeleteFunc(shellenv.WithoutIdentity(environ), func(kv string) bool {
		return slices.ContainsFunc(slices.Concat(paid, thinks), func(prefix string) bool { return strings.HasPrefix(kv, prefix) })
	})
}

// pipeGrace is how long the output of a run that ended is still read, when a
// command that it started holds it open.
const pipeGrace = time.Second

// Command is a run that is not started yet. It has the lower priority of an
// agent. The commands that it runs are in its process group, and end with it
// when ctx ends.
func Command(ctx context.Context, program, dir string, env, args []string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, program, args...)
	priority.Lower(cmd)
	cmd.Dir, cmd.Env = dir, shellenv.Current(env)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return Kill(cmd) }
	cmd.WaitDelay = pipeGrace
	return cmd
}

// Kill ends a run that was started, and what it started that still lives.
func Kill(cmd *exec.Cmd) error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }

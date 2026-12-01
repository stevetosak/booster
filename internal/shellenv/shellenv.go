// Package shellenv gives the core the environment of the Operator's login
// shell. A process that the desktop starts has the session's environment, not
// the one the shell's start-up files make: on the laptop its PATH finds a Node
// that is too old for kalfa and the agents' hooks.
package shellenv

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os/exec"
	"slices"
	"strings"
	"syscall"
	"time"
)

// Timeout bounds the login shell; a start-up file that waits must not hold
// the core.
const Timeout = 5 * time.Second

// resolving is set while the shell runs, so a start-up file can skip what
// only a terminal needs.
const resolving = "BOOSTER_RESOLVING_ENV"

// transient name the variables that describe the shell that was run, not the
// environment it made.
var transient = []string{"_", "SHLVL", "PWD", "OLDPWD", resolving}

// FromTerminal reports whether environ came through a terminal, whose shell
// has made the environment already.
func FromTerminal(environ []string) bool {
	term := Get(environ, "TERM")
	return term != "" && term != "dumb"
}

// Get returns the variable name in environ, or "".
func Get(environ []string, name string) string {
	for i := len(environ) - 1; i >= 0; i-- { // the last one counts, as for exec
		if value, ok := strings.CutPrefix(environ[i], name+"="); ok {
			return value
		}
	}
	return ""
}

// Resolve runs the login shell that environ names, interactive and with no
// terminal, and returns the environment it made from environ.
func Resolve(environ []string, timeout time.Duration) ([]string, error) {
	shell := Get(environ, "SHELL")
	if shell == "" {
		return nil, errors.New("the environment names no SHELL")
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	// The start-up files may print before and after, so marks enclose the
	// environment.
	mark := hex.EncodeToString(b)
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, shell, "-l", "-i", "-c", fmt.Sprintf("printf %%s %[1]s; /usr/bin/env -0; printf %%s %[1]s", mark))
	cmd.Env = append(slices.Clone(environ), resolving+"=1")
	// Its own session: an interactive shell takes the terminal it finds, and
	// on a timeout everything it started goes with it.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	// A start-up file may leave a process (an ssh-agent) that holds stdout.
	cmd.WaitDelay = time.Second
	var out bytes.Buffer
	cmd.Stdout = &out
	err := cmd.Run()
	if ctx.Err() != nil {
		return nil, fmt.Errorf("%s did not answer within %s", shell, timeout)
	}
	// The exit status and the WaitDelay do not matter when the environment
	// came whole.
	_, rest, _ := strings.Cut(out.String(), mark)
	block, _, whole := strings.Cut(rest, mark)
	if !whole {
		return nil, fmt.Errorf("%s printed no environment: %w", shell, errors.Join(err, errNoBlock))
	}
	return parse(block), nil
}

var errNoBlock = errors.New("the marks are missing")

// parse splits the output of env -0 and leaves the transient variables out.
func parse(block string) []string {
	var env []string
	for _, kv := range strings.Split(block, "\x00") {
		name, _, ok := strings.Cut(kv, "=")
		if ok && name != "" && !slices.Contains(transient, name) {
			env = append(env, kv)
		}
	}
	return env
}

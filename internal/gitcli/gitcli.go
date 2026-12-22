// Package gitcli runs the git command line in a checkout for the core, which
// only reads, but for a worktree that it makes again (project.AddWorktree): git
// is cut off from the variables of the core's own environment that point it at
// another repository, and it takes no optional lock, so an agent's own git
// command in the same checkout never finds the index locked.
package gitcli

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"slices"
	"strings"
	"time"
)

// Timeout bounds each git command, so a hung one cannot hold a request.
const Timeout = 10 * time.Second

// repoEnv are the variables that point git at another repository.
var repoEnv = []string{"GIT_DIR=", "GIT_WORK_TREE=", "GIT_COMMON_DIR=", "GIT_INDEX_FILE="}

// Run runs git in dir with stdin (nil for none) and returns its stdout. The
// error names the command and holds git's message; errors.As finds its
// *exec.ExitError.
func Run(dir string, stdin io.Reader, args ...string) ([]byte, error) {
	return RunWithin(Timeout, dir, stdin, args...)
}

// RunWithin is Run for a command that may take longer than Timeout.
func RunWithin(limit time.Duration, dir string, stdin io.Reader, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	cmd.Env = append(WithoutRepoEnv(os.Environ()), "GIT_OPTIONAL_LOCKS=0")
	cmd.Stdin = stdin
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("git %s in %s: %w: %s", strings.Join(args, " "), dir, err, bytes.TrimSpace(stderr.Bytes()))
	}
	return out, nil
}

// WithoutRepoEnv is environ without the variables that point git at another
// repository than the one around the working folder.
func WithoutRepoEnv(environ []string) []string {
	var env []string
	for _, kv := range environ {
		if !slices.ContainsFunc(repoEnv, func(prefix string) bool { return strings.HasPrefix(kv, prefix) }) {
			env = append(env, kv)
		}
	}
	return env
}

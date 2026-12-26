package kalfasetup

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/gitcli"
	"github.com/stevetosak/booster/internal/shellenv"
)

const (
	// updateLimit bounds the whole update. It takes some seconds, and longer where npm has
	// to fetch.
	updateLimit = 5 * time.Minute
	// mainBranch is the only one that kalfa goes live from.
	mainBranch = "main"
)

// Update brings the checkout that kalfa runs from to the newest main and builds it. That
// kalfa is then the one of every session, so it comes only at the Operator's click, and a
// checkout in which somebody works is refused. A harness can have changes of its settings
// after it, which wait for the Operator (Install).
func (s *Setup) Update(ctx context.Context) (State, error) {
	if !s.writing.TryLock() {
		return State{}, errors.New("kalfa is being changed at this moment")
	}
	defer s.writing.Unlock()
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), updateLimit) // a window that closes stops nothing
	defer cancel()
	dir := s.opts.Kalfa.Checkout()
	err := updatable(dir)
	if err == nil {
		err = s.renew(ctx, dir)
	}
	if err != nil {
		log.Printf("kalfa: the update in %q: %v", dir, err)
		return State{}, err
	}
	log.Printf("kalfa: updated in %s", dir)
	state := s.State(ctx, true)
	if s.opts.Updated != nil {
		s.opts.Updated()
	}
	return state, nil
}

// updatable says why the checkout of kalfa cannot be updated; nil when it can.
func updatable(dir string) error {
	if dir == "" {
		return fmt.Errorf("kalfa does not run from a checkout of its repository here, so it has to be updated the way it was installed: %s", page)
	}
	out, err := gitcli.Run(dir, nil, "rev-parse", "--abbrev-ref", "HEAD")
	if err != nil {
		return err
	}
	switch branch := strings.TrimSpace(string(out)); branch {
	case mainBranch:
	case "HEAD":
		return fmt.Errorf("kalfa's checkout %s is on no branch. Change it to %s, then click again", dir, mainBranch)
	default:
		return fmt.Errorf("kalfa's checkout %s is on the branch %s, not on %s. Change it, then click again", dir, branch, mainBranch)
	}
	if out, err = gitcli.Run(dir, nil, "status", "--porcelain", "-z"); err != nil {
		return err
	}
	if files := strings.FieldsFunc(string(out), func(r rune) bool { return r == 0 }); len(files) > 0 {
		return fmt.Errorf("kalfa's checkout %s has changes that are not committed, such as %s. Commit them or take them back, then click again", dir, files[0][3:])
	}
	return nil
}

// renew runs what a person would type. What fails leaves the kalfa of before, since the
// build writes its files at its end, and the same click goes on.
func (s *Setup) renew(ctx context.Context, dir string) error {
	said, err := gitcli.Talk(ctx, dir, s.environ(), func(string) {}, "pull", "--quiet", "--no-rebase", "--ff-only")
	if err != nil {
		return failed(ctx, "git pull", strings.Join(said, "\n"), err)
	}
	for _, args := range [][]string{{"ci"}, {"run", "build"}} {
		if err := s.npm(ctx, dir, args...); err != nil {
			return err
		}
	}
	return nil
}

func (s *Setup) environ() []string {
	if s.opts.Env == nil {
		return os.Environ()
	}
	return shellenv.Current(s.opts.Env)
}

func (s *Setup) npm(ctx context.Context, dir string, args ...string) error {
	cmd := exec.CommandContext(ctx, "npm", args...)
	cmd.Dir, cmd.Env = dir, s.environ()
	// npm runs programs of its own; at the limit the whole group ends.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = time.Second
	out, err := cmd.CombinedOutput()
	if err != nil {
		return failed(ctx, "npm "+strings.Join(args, " "), string(out), err)
	}
	return nil
}

// failed says why a command of the update did not do it, in the line that names the error.
func failed(ctx context.Context, what, said string, err error) error {
	if ctx.Err() != nil {
		return fmt.Errorf("%s did not end within %s", what, updateLimit)
	}
	lines := strings.FieldsFunc(said, func(r rune) bool { return r == '\n' || r == '\r' })
	for _, line := range lines[max(0, len(lines)-saidAtMost):] {
		log.Printf("kalfa: %s: %s", what, line)
	}
	why := err.Error()
	if i := slices.IndexFunc(lines, namesError); i >= 0 {
		why = strings.TrimPrefix(strings.TrimSpace(lines[i]), "npm error ")
	} else if len(lines) > 0 {
		why = strings.TrimSpace(lines[len(lines)-1])
	}
	return fmt.Errorf("%s: %s", what, why)
}

// saidAtMost is how many lines of a command that failed the log keeps.
const saidAtMost = 12

// errorLine finds the line that says what is wrong among those around it: git's, a
// program's own, and npm's after its code.
var errorLine = regexp.MustCompile(`^(fatal|error|npm error (?:[^c]|c[^o]))|\w*Error: `)

func namesError(line string) bool { return errorLine.MatchString(strings.TrimSpace(line)) }

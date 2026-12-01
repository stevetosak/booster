package core

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

// Launch is how Ensure starts a core that does not answer: as a transient
// systemd user service when Unit is set and systemd-run works, else as a fork
// in its own session. A fork stays in the cgroup of the program that started
// the window, and that cgroup can end every process in it: GNOME Shell's own
// service for a start from the app grid, a terminal's service otherwise. The
// unit keeps the core and its sessions out of it.
type Launch struct {
	Self string   // the booster binary
	Env  []string // the core's environment, as the window got it
	Unit string   // the user service's name; empty: always a fork
}

// systemdRunTimeout bounds the call to the user manager; the unit's start
// returns as soon as the core's process runs.
const systemdRunTimeout = 10 * time.Second

// envName is what systemd accepts as a variable's name; it refuses the whole
// unit for one name outside it (BASH_FUNC_f%%, a.b).
var envName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// start starts the core and writes its output to logf.
func (l Launch) start(logf *os.File) error {
	if l.Unit != "" {
		err := l.startUnit(logf)
		if err == nil {
			return nil
		}
		log.New(logf, "", log.LstdFlags).Printf("the core runs as a fork, not as the unit %s: %v", l.Unit, err)
	}
	return l.fork(logf)
}

func (l Launch) startUnit(logf *os.File) error {
	bin, err := exec.LookPath("systemd-run")
	if err != nil {
		return err
	}
	args, skipped := l.unitArgs(logf.Name())
	if len(skipped) > 0 {
		log.New(logf, "", log.LstdFlags).Printf("not passed to the unit %s, systemd refuses them: %s", l.Unit, strings.Join(skipped, ", "))
	}
	ctx, cancel := context.WithTimeout(context.Background(), systemdRunTimeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, bin, args...).CombinedOutput()
	if err != nil {
		return fmt.Errorf("systemd-run: %w: %s", err, strings.TrimSpace(string(out)))
	}
	return nil
}

// unitArgs are systemd-run's arguments for the core's unit, and the names of
// the variables of Env that systemd would refuse.
func (l Launch) unitArgs(logPath string) (args, skipped []string) {
	args = []string{
		"--user", "--collect", "--quiet", "--same-dir",
		"--unit=" + l.Unit,
		"--description=booster core",
		"--property=StandardOutput=append:" + logPath,
		"--property=StandardError=append:" + logPath,
	}
	for _, kv := range l.Env {
		name, value, ok := strings.Cut(kv, "=")
		if !ok || !envName.MatchString(name) || !utf8.ValidString(value) {
			skipped = append(skipped, name)
			continue
		}
		args = append(args, "--setenv="+kv)
	}
	return append(args, "--", l.Self, "core"), skipped
}

// settlePoll is how often settle looks at the unit and the core again.
const settlePoll = 50 * time.Millisecond

// settle waits while the core's unit runs and no core answers: a core that
// stops keeps its unit until its process ends, and a core that starts holds
// it before it answers. systemd-run refuses a unit name in use, and the fork
// that would follow puts a second core in the starter's cgroup. It reports
// whether a core answers.
func (l Launch) settle(answers func() bool, until time.Time) (bool, error) {
	for l.unitRuns() {
		if answers() {
			return true, nil
		}
		if time.Now().After(until) {
			return false, fmt.Errorf("the unit %s runs, and its core does not answer", l.Unit)
		}
		time.Sleep(settlePoll)
	}
	return answers(), nil
}

// unitRuns reports whether the core's unit exists in a state other than
// inactive or failed. Without a user systemd there is no unit to wait for.
func (l Launch) unitRuns() bool {
	if l.Unit == "" {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), systemdRunTimeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, "systemctl", "--user", "show", "--property=ActiveState", "--value", l.Unit+".service").Output()
	if err != nil {
		return false
	}
	switch strings.TrimSpace(string(out)) {
	case "active", "activating", "deactivating", "reloading":
		return true
	}
	return false
}

func (l Launch) fork(logf *os.File) error {
	cmd := exec.Command(l.Self, "core")
	cmd.Env = l.Env
	cmd.Stdout, cmd.Stderr = logf, logf
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true} // the core outlives the window and its terminal
	if err := cmd.Start(); err != nil {
		return errors.Join(errors.New("start the core"), err)
	}
	return cmd.Process.Release()
}

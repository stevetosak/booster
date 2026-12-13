package core

import (
	"fmt"
	"log"
	"os"
	"os/exec"
	"syscall"
	"time"
)

// Launch is how Ensure starts a core that does not answer: as a service of the
// system when Unit is set and the platform has one (startUnit), else as a fork
// in its own session. On Linux a fork stays in the cgroup of the program that
// started the window, and that cgroup can end every process in it: GNOME
// Shell's own service for a start from the app grid, a terminal's service
// otherwise. A transient systemd user service keeps the core and its sessions
// out of it. On macOS a fork in its own session is enough (launch_other.go).
type Launch struct {
	Self string   // the booster binary
	Env  []string // the core's environment, as the window got it
	Unit string   // the user service's name; empty: always a fork
}

// start starts the core and writes its output to logf.
func (l Launch) start(logf *os.File) error {
	if hasUnits && l.Unit != "" {
		err := l.startUnit(logf)
		if err == nil {
			return nil
		}
		log.New(logf, "", log.LstdFlags).Printf("the core runs as a fork, not as the unit %s: %v", l.Unit, err)
	}
	return l.fork(logf)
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

func (l Launch) fork(logf *os.File) error {
	cmd := exec.Command(l.Self, "core")
	cmd.Env = l.Env
	cmd.Stdout, cmd.Stderr = logf, logf
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true} // the core outlives the window and its terminal
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start the core: %w", err)
	}
	return cmd.Process.Release()
}

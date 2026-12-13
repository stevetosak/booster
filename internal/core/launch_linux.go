package core

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// hasUnits says that the platform's service manager can run the core.
const hasUnits = true

// systemdRunTimeout bounds the call to the user manager; the unit's start
// returns as soon as the core's process runs.
const systemdRunTimeout = 10 * time.Second

// envName is what systemd accepts as a variable's name; it refuses the whole
// unit for one name outside it (BASH_FUNC_f%%, a.b).
var envName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// startUnit starts the core as a transient systemd user service.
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

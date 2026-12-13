//go:build !linux

package core

import (
	"errors"
	"os"
)

// hasUnits says that the platform's service manager can run the core. On macOS
// the core is a fork in its own session: macOS has no cgroups, and launchd ends
// at most the process group of an app that quits, so the fork lives on, as a
// tmux server does after its terminal app. A launchd agent was weighed: it runs
// only in the domain of a login window (not over ssh), its property list would
// hold the Operator's whole environment in a file, its label stays taken after
// the core ends, until a bootout, and the system shows and may forbid it as a
// background item.
const hasUnits = false

func (l Launch) startUnit(*os.File) error { return errors.ErrUnsupported }

func (l Launch) unitRuns() bool { return false }

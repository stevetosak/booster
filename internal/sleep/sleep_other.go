//go:build !linux && !darwin

package sleep

import (
	"errors"
	"time"
)

// none is a system whose sleep booster does not hear of.
type none struct{}

func newMachine() machine { return none{} }

func (none) take() (time.Duration, error) {
	return 0, errors.New("booster does not hear of a sleep on this system")
}

func (none) free() {}

func (none) signs() <-chan sign { return nil }

package ptyhost

import (
	"strings"
	"time"
)

var quietTime = 10 * time.Minute

// expiry ends a temporary shell that was quiet for too long.
type expiry struct {
	after time.Duration // how long the shell may be quiet
	timer *time.Timer
}

// newExpiry starts the time; end is called when it is over.
func newExpiry(after time.Duration, end func()) *expiry {
	e := &expiry{after: after, timer: time.AfterFunc(after, end)}
	e.timer.Stop()
	return e
}

// heard takes a message of the shell: "C" when a command starts, "D" or
// "D;0" when it finished.
func (e *expiry) heard(mark string) {
	if strings.HasPrefix(mark, "C") {
		e.timer.Stop()
		return
	}

	if strings.HasPrefix(mark, "D") {
		e.timer.Reset(e.after)
	}

}

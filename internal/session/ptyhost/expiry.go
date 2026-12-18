package ptyhost

import (
	"strings"
	"time"
)

// quietTime is how long a temporary shell stays after its last command
// finished. Only the tests change it.
var quietTime = 10 * time.Minute

// expiry ends a temporary shell that was quiet for too long.
type expiry struct {
	after time.Duration // how long the shell may be quiet
	timer *time.Timer
}

// newExpiry calls end once the shell was quiet for after. The time starts with
// the first command that finished, or the first prompt, so a shell that sends
// no marks never ends by itself.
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

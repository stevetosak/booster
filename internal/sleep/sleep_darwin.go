package sleep

/*
#cgo LDFLAGS: -framework CoreFoundation -framework IOKit
#include "sleep_darwin.h"
*/
import "C"

import (
	"errors"
	"sync"
	"time"
)

// allowed is how long macOS waits for the answer of a program (Apple's Technical Q&A
// QA1340).
const allowed = 30 * time.Second

// power is macOS' power management. It tells of each sleep from the first take on, and
// waits for the answer to each: free.
type power struct {
	heard chan sign

	mu      sync.Mutex
	listens bool
	waiting []C.intptr_t // the sleeps with no answer yet
}

// thePower gets the system's calls. A process has one.
var thePower = &power{heard: make(chan sign, 16)}

func newMachine() machine { return thePower }

func (p *power) signs() <-chan sign { return p.heard }

func (p *power) take() (time.Duration, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.listens && !bool(C.sleep_listen()) {
		return 0, errors.New("macOS does not tell of its sleep")
	}
	p.listens = true
	return allowed, nil
}

func (p *power) free() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, sleep := range p.waiting {
		C.sleep_allow(sleep)
	}
	p.waiting = nil
}

//export sleepFalls
func sleepFalls(sleep C.intptr_t) {
	thePower.mu.Lock()
	thePower.waiting = append(thePower.waiting, sleep)
	thePower.mu.Unlock()
	thePower.heard <- falls
}

//export sleepWoke
func sleepWoke() { thePower.heard <- woke }

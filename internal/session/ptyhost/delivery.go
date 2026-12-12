package ptyhost

import (
	"log"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// A prompt typed while the agent works lands inside its turn, and one typed
// while it asks the Operator can answer the question. So a prompt sent as the
// agent's next turn waits in its session until the agent is idle and quiet,
// and each one typed must be taken (a turn or a conversation begun, or the
// agent busy again) before the next one follows. A close may wait in the same
// line: the program ends once its agent's turn has ended and no background
// task runs, so a session can be closed from inside its own turn.

// deliveryTiming is how a session paces the prompts that wait in it.
type deliveryTiming struct {
	// poll is how often a session with waiting prompts looks at its agent.
	poll time.Duration
	// quiet is how long an idle agent must do nothing before a waiting prompt
	// is typed: Claude Code shows idle up to 0.1 s before its hook says that
	// it asks, and a new one reads its input only after its start.
	quiet time.Duration
	// grace is how long a typed prompt may go untaken before the next one
	// follows anyway, so an agent that reports no turn holds no prompt for
	// ever.
	grace time.Duration
}

var defaultTiming = deliveryTiming{poll: 200 * time.Millisecond, quiet: time.Second, grace: 15 * time.Second}

// maxWaiting is how many prompts may wait in one session.
const maxWaiting = 32

// delivery is a session's queue of prompts for its agent's next turns.
type delivery struct {
	timing deliveryTiming

	mu      sync.Mutex
	waiting []waitingPrompt
	typed   *typedPrompt // the last prompt typed, until the agent takes it
	polling bool         // deliverWaiting runs
}

type waitingPrompt struct {
	text   string
	submit bool
	// close ends the program in place of typing a prompt.
	close bool
}

type typedPrompt struct {
	at    time.Time
	begun uint64 // the agent's Begun before it was typed
}

// taken reports whether the agent took the prompt, or had the time to.
func (p typedPrompt) taken(a agentstate.Activity, now time.Time, grace time.Duration) bool {
	return a.Begun != p.begun || a.Status.State != agentstate.Idle || now.Sub(p.at) >= grace
}

// deliver types p at once, or keeps it for the agent's next turn when p asks
// for that and the agent is not ready or other prompts wait before it.
func (s *ptySession) deliver(p session.Prompt) (session.Delivery, error) {
	if s.agent == nil {
		return session.Delivery{}, s.prompt(p.Text, p.Submit)
	}
	d := &s.delivery
	d.mu.Lock()
	defer d.mu.Unlock()
	if !p.WhenIdle || len(d.waiting) == 0 && d.ready(s.agent.Activity(), time.Now()) {
		return session.Delivery{}, d.typeNow(s, p.Text, p.Submit)
	}
	if len(d.waiting) >= maxWaiting {
		return session.Delivery{}, session.ErrQueueFull
	}
	d.waiting = append(d.waiting, waitingPrompt{text: p.Text, submit: p.Submit})
	if !d.polling {
		d.polling = true
		go s.deliverWaiting()
	}
	return session.Delivery{Queued: true}, nil
}

// closeWhenIdle ends the program once its agent is idle and quiet with no
// background task, after the prompts that wait before it; a program that is
// no agent, or an agent ready now, ends at once.
func (s *ptySession) closeWhenIdle() (session.Delivery, error) {
	if s.agent == nil {
		return session.Delivery{}, s.close()
	}
	d := &s.delivery
	d.mu.Lock()
	if len(d.waiting) == 0 && d.closable(s.agent.Activity(), time.Now()) {
		d.mu.Unlock()
		return session.Delivery{}, s.close()
	}
	defer d.mu.Unlock()
	if len(d.waiting) >= maxWaiting {
		return session.Delivery{}, session.ErrQueueFull
	}
	d.waiting = append(d.waiting, waitingPrompt{close: true})
	if !d.polling {
		d.polling = true
		go s.deliverWaiting()
	}
	return session.Delivery{Queued: true}, nil
}

// closable reports whether a waiting close may end the program now: a
// prompt could be typed, and no background task would end with it. The
// caller holds d.mu.
func (d *delivery) closable(a agentstate.Activity, now time.Time) bool {
	return d.ready(a, now) && a.Status.Background == 0
}

// ready reports whether a waiting prompt may be typed now: the agent took the
// last prompt typed, and it is idle and quiet. The caller holds d.mu.
func (d *delivery) ready(a agentstate.Activity, now time.Time) bool {
	if d.typed != nil {
		if !d.typed.taken(a, now, d.timing.grace) {
			return false
		}
		d.typed = nil
	}
	return a.Status.State == agentstate.Idle && now.Sub(a.Last) >= d.timing.quiet
}

// typeNow types a prompt; one that submits starts a turn, which the agent
// must take before a waiting prompt follows. The caller holds d.mu.
func (d *delivery) typeNow(s *ptySession, text string, submit bool) error {
	begun := s.agent.Activity().Begun
	if err := s.prompt(text, submit); err != nil {
		return err
	}
	if submit {
		d.typed = &typedPrompt{at: time.Now(), begun: begun}
	}
	return nil
}

// deliverWaiting types the waiting prompts one by one as the agent gets
// ready, until none waits or the program ends.
func (s *ptySession) deliverWaiting() {
	tick := time.NewTicker(s.delivery.timing.poll)
	defer tick.Stop()
	for {
		select {
		case <-s.done:
			s.dropWaiting()
			return
		case now := <-tick.C:
			if !s.deliverNext(now) {
				return
			}
		}
	}
}

// deliverNext types the first waiting prompt when the agent is ready, or
// ends the program when a close is first and the agent may be closed, and
// reports whether prompts still wait.
func (s *ptySession) deliverNext(now time.Time) bool {
	d := &s.delivery
	d.mu.Lock()
	if len(d.waiting) > 0 && d.waiting[0].close {
		if !d.closable(s.agent.Activity(), now) {
			d.mu.Unlock()
			return true
		}
		// What waits after a close would go into a closed terminal.
		if dropped := len(d.waiting) - 1; dropped > 0 {
			log.Printf("session %s: closed when idle; %d waiting prompt(s) after the close dropped", s.info.ID, dropped)
		}
		d.waiting, d.polling = nil, false
		d.mu.Unlock()
		// Outside the lock: close waits for the program to end.
		if err := s.close(); err != nil {
			log.Printf("session %s: the close when idle failed: %v", s.info.ID, err)
		}
		return false
	}
	defer d.mu.Unlock()
	if len(d.waiting) > 0 && d.ready(s.agent.Activity(), now) {
		next := d.waiting[0]
		d.waiting = d.waiting[1:]
		if err := d.typeNow(s, next.text, next.submit); err != nil {
			log.Printf("session %s: a waiting prompt could not be typed: %v", s.info.ID, err)
		}
	}
	if len(d.waiting) == 0 {
		d.polling = false
		return false
	}
	return true
}

// dropWaiting forgets the prompts of a program that ended.
func (s *ptySession) dropWaiting() {
	d := &s.delivery
	d.mu.Lock()
	defer d.mu.Unlock()
	if len(d.waiting) > 0 {
		log.Printf("session %s: the program ended; %d waiting prompt(s) dropped", s.info.ID, len(d.waiting))
	}
	d.waiting, d.polling = nil, false
}

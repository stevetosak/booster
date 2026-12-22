package newagent

import (
	"context"
	"errors"
	"fmt"
	"sync"

	"github.com/stevetosak/booster/internal/project"
)

type Running struct {
	Step     StepID `json:"step,omitempty"`
	Progress string `json:"progress,omitempty"`
	Stops    bool   `json:"stops"`
}

type running struct {
	mu     sync.Mutex
	now    Running
	cancel context.CancelFunc
	ended  chan struct{}
	closed bool
}

var (
	errStopped = errors.New("Stopped")
	errCloses  = errors.New("booster stops")
)

func (m *Maker) run(ctx context.Context, step step, s *site, out *Outcome) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	ended := make(chan struct{})
	defer close(ended)
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return errCloses
	}
	m.now, m.cancel, m.ended = Running{Step: step.id, Stops: step.stops}, cancel, ended
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		m.now, m.cancel = Running{}, nil
		m.mu.Unlock()
	}()
	s.progress = func(line string) {
		m.mu.Lock()
		m.now.Progress = line
		m.mu.Unlock()
	}
	err := step.do(ctx, s, out)
	if err != nil && ctx.Err() != nil {
		return errStopped
	}
	return err
}

func (m *Maker) Running() Running {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.now
}

func (m *Maker) Stop() error {
	m.mu.Lock()
	now, cancel, ended := m.now, m.cancel, m.ended
	m.mu.Unlock()
	if !now.Stops || cancel == nil {
		return fmt.Errorf("%w: no step runs that can be stopped", project.ErrConflict)
	}
	cancel()
	<-ended
	return nil
}

func (m *Maker) Close() {
	m.mu.Lock()
	m.closed = true
	m.mu.Unlock()
	_ = m.Stop()
}

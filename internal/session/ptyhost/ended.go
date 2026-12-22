package ptyhost

import (
	"fmt"
	"log"
	"time"

	"github.com/stevetosak/booster/internal/session"
)

const endedText = "its program ended, Enter in its terminal brings it back"

func (h *Host) keepsPlace(s *ptySession, exitErr error) bool {
	if s.agent == nil || s.closed.Load() || !s.talks.Load() || h.isStopping() {
		return false
	}
	s.delivery.typing.Lock()
	defer s.delivery.typing.Unlock()
	if s.again.Load() {
		h.startAgain(s)
		return true
	}
	if next, waits := s.delivery.first(); waits && next.close {
		s.finished.Store(next.finished)
		return false
	}
	info := s.snapshotInfo()
	switch {
	case isMain(info):
		if time.Since(s.launched) >= h.opts.timing.mainBack {
			log.Printf("session %s: %s's main session ended by itself and comes back in its conversation", info.ID, info.KalfaAgent)
			s.again.Store(true)
			h.startAgain(s)
			return true
		}
	case exitErr == nil && !s.input.endsByKey() && (info.KalfaRole == "" || h.opts.TaskClosed(info)):
		return false
	}
	log.Printf("session %s: its program ended (%v); it keeps its place", info.ID, exitErr)
	h.stop(s, session.Stop{At: time.Now()}, endedText)
	return true
}

func (h *Host) stop(s *ptySession, how session.Stop, says string) {
	s.wanted.Store(nil)
	s.again.Store(false)
	s.stopped.Store(&how)
	s.down.Store(true)
	s.agent.Down(says)
	h.save()
	h.opts.OnChange()
}

func (h *Host) isStopping() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.stopping
}

func (h *Host) BringBack(was session.Info) (session.Info, error) {
	h.returns.Lock()
	defer h.returns.Unlock()
	if s, err := h.get(was.ID); err == nil {
		if s.down.Load() {
			h.tryAgain(s)
		}
		return s.snapshotInfo(), nil
	}
	if !h.opts.Programs[was.Kind].hasSession() || was.Agent == "" {
		return session.Info{}, fmt.Errorf("%w: session %s has no conversation", session.ErrNoSession, was.ID)
	}
	if was.Size.Cols == 0 || was.Size.Rows == 0 {
		was.Size = defaultSize
	}
	info, err := h.start(recordOf(was), launch{resume: true, restarted: true, talks: true})
	if err == nil {
		log.Printf("session %s: the Operator brought it back", info.ID)
		h.save()
	}
	return info, err
}

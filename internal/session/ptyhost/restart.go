package ptyhost

import (
	"cmp"
	"errors"
	"fmt"
	"log"
	"os/exec"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/stevetosak/booster/internal/session"
)

var errMoved = errors.New("another program took the place of this one")

type restarts struct {
	restarted bool
	talks     atomic.Bool
	again     atomic.Bool
	down      atomic.Bool
	wanted    atomic.Pointer[wantedRestart]
}

type wantedRestart struct {
	now   bool
	holds session.WaitReason
}

type trial struct {
	session string
	proven  bool
}

const provenAfter = 10 * time.Second

func (s *ptySession) restartHeld() session.WaitReason {
	if w := s.wanted.Load(); w != nil {
		return w.holds
	}
	return ""
}

func (s *ptySession) holdRestart(holds session.WaitReason) (changed bool) {
	w := s.wanted.Load()
	return w != nil && w.holds != holds && s.wanted.CompareAndSwap(w, &wantedRestart{now: w.now, holds: holds})
}

func (s *ptySession) holdsRestart(now time.Time) session.WaitReason {
	if s.down.Load() {
		return ""
	}
	if why := s.blocked(now); why != "" {
		return why
	}
	a := s.agent.Activity()
	next, waits := s.delivery.first()
	switch {
	case s.input.holdsAside(a.Begun):
		return session.WaitDraft
	case a.Status.Background > 0:
		return session.WaitBackground
	case a.Wakeups > 0:
		return session.WaitWakeup
	case waits && next.close:
		return session.WaitQueue
	}
	return ""
}

func (h *Host) agentSessions() []*ptySession {
	all := slices.DeleteFunc(h.all(), func(s *ptySession) bool { return s.agent == nil })
	slices.SortFunc(all, func(a, b *ptySession) int { return a.info.Started.Compare(b.info.Started) })
	return all
}

func (h *Host) dueRestarts() []*ptySession {
	return slices.DeleteFunc(h.agentSessions(), func(s *ptySession) bool { return s.wanted.Load() == nil })
}

func (h *Host) RestartSteps() []session.RestartStep {
	now, steps := time.Now(), []session.RestartStep{}
	for _, s := range h.agentSessions() {
		steps = append(steps, session.RestartStep{Session: s.info.ID, Kind: s.info.Kind, Holds: s.holdsRestart(now)})
	}
	return steps
}

func (h *Host) RestartAgents(now bool) {
	due := h.dueRestarts()
	if len(due) == 0 {
		due = h.agentSessions()
		h.mu.Lock()
		clear(h.trials)
		h.mu.Unlock()
	}
	for _, s := range due {
		s.wanted.Store(&wantedRestart{now: now, holds: cmp.Or(s.holdsRestart(time.Now()), session.WaitQuiet)})
	}
	h.opts.OnChange()
	h.startRestarting()
}

func (h *Host) KeepAgents() {
	for _, s := range h.dueRestarts() {
		s.wanted.Store(nil)
	}
	h.opts.OnChange()
}

func (h *Host) tryAgain(s *ptySession) {
	s.wanted.Store(&wantedRestart{now: true, holds: session.WaitQuiet})
	h.startRestarting()
}

func (h *Host) startRestarting() {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.restarting {
		return
	}
	h.restarting = true
	go func() {
		tick := time.NewTicker(h.opts.timing.poll)
		defer tick.Stop()
		for range tick.C {
			if !h.restartRound() {
				return
			}
		}
	}()
}

func (h *Host) stopRestarting() {
	h.rounds.Lock()
	defer h.rounds.Unlock()
	h.restartsStopped = true
}

func (h *Host) restartRound() (more bool) {
	h.rounds.Lock()
	defer h.rounds.Unlock()
	if h.restartsStopped {
		return false
	}
	byKind := map[session.Kind][]*ptySession{}
	for _, s := range h.dueRestarts() {
		byKind[s.info.Kind] = append(byKind[s.info.Kind], s)
	}
	for kind, due := range byKind {
		h.restartKind(kind, due)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, s := range h.sessions {
		if s.wanted.Load() != nil {
			return true
		}
	}
	h.restarting = false
	return false
}

func (h *Host) restartKind(kind session.Kind, due []*ptySession) {
	proven, runs := h.trialOf(kind)
	if runs {
		h.holdAll(due, session.WaitTrial)
		return
	}
	if _, err := exec.LookPath(h.opts.Programs[kind].Argv[0]); err != nil {
		h.holdAll(due, session.WaitProgram)
		return
	}
	now := time.Now()
	var ready, forced []*ptySession
	for _, s := range due {
		w, holds := s.wanted.Load(), s.holdsRestart(now)
		switch {
		case holds == "":
			ready = append(ready, s)
		case w != nil && w.now:
			forced = append(forced, s)
		default:
			h.holdAll([]*ptySession{s}, holds)
		}
	}
	ready = append(ready, forced...)
	if len(ready) == 0 {
		return
	}
	if proven {
		var all sync.WaitGroup
		for _, s := range ready {
			all.Go(func() { h.restart(s) })
		}
		all.Wait()
		return
	}
	h.holdAll(ready[1:], session.WaitTrial)
	first := ready[0]
	h.setTrial(kind, &trial{session: first.info.ID})
	if !h.restart(first) {
		h.setTrial(kind, nil)
	}
}

func (h *Host) holdAll(all []*ptySession, holds session.WaitReason) {
	changed := false
	for _, s := range all {
		changed = s.holdRestart(holds) || changed
	}
	if changed {
		h.opts.OnChange()
	}
}

func (h *Host) setTrial(kind session.Kind, t *trial) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if t == nil {
		delete(h.trials, kind)
		return
	}
	h.trials[kind] = t
}

func (h *Host) trialOf(kind session.Kind) (proven, runs bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	t := h.trials[kind]
	if t == nil || t.proven {
		return t != nil, false
	}
	s := h.sessions[t.session]
	switch {
	case s == nil || s.down.Load():
		delete(h.trials, kind)
		return false, false
	case s.restarted && (s.agent.Activity().Heard || time.Since(s.launched) >= provenAfter):
		t.proven = true
		return true, false
	}
	return false, true
}

func (h *Host) restart(s *ptySession) (begun bool) {
	d := &s.delivery
	d.typing.Lock()
	defer d.typing.Unlock()
	w := s.wanted.Load()
	if w == nil || d.halted || d.moved.Load() || s.closed.Load() {
		return false
	}
	if holds := s.holdsRestart(time.Now()); holds != "" && !w.now {
		h.holdAll([]*ptySession{s}, holds)
		return false
	}
	s.again.Store(true)
	if s.down.Load() {
		h.startAgain(s)
		return true
	}
	log.Printf("session %s: its program starts again", s.info.ID)
	if err := s.end(); err != nil {
		log.Printf("session %s: end its program: %v", s.info.ID, err)
	}
	select {
	case <-s.left:
	case <-time.After(3 * time.Second):
		log.Printf("session %s: its program does not end", s.info.ID)
	}
	return true
}

func (h *Host) startAgain(s *ptySession) {
	if err := h.replace(s, true); err != nil {
		h.standDown(s, err.Error())
	}
}

func (h *Host) replace(s *ptySession, resume bool) error {
	r := s.record()
	r.Prompts = nil
	_, err := h.start(r, launch{resume: resume, restarted: s.restarted || s.again.Load(), talks: s.talks.Load(), line: s.delivery.line()})
	if err != nil {
		return err
	}
	s.delivery.moved.Store(true)
	s.release()
	h.save()
	return nil
}

func (h *Host) cameBack(s *ptySession, exitErr error) bool {
	if s.agent == nil || s.closed.Load() {
		return false
	}
	if s.again.Load() {
		h.startAgain(s)
		return true
	}
	if time.Since(s.launched) >= resumeGrace || exitErr == nil && (!s.restarted || s.agent.Activity().Heard) {
		return false
	}
	if s.resumed && !(s.restarted && s.talks.Load()) {
		log.Printf("session %s: the agent did not resume (%v); starting it new", s.info.ID, exitErr)
		s.delivery.typing.Lock()
		err := h.replace(s, false)
		s.delivery.typing.Unlock()
		if err == nil {
			return true
		}
		log.Printf("session %s: %v", s.info.ID, err)
	}
	if !s.restarted {
		return false
	}
	why := "it ended at once"
	if exitErr != nil {
		why = exitErr.Error()
	}
	h.standDown(s, why)
	return true
}

func (h *Host) standDown(s *ptySession, why string) {
	id, kind := s.info.ID, s.info.Kind
	left := 0
	h.mu.Lock()
	if t := h.trials[kind]; t != nil && t.session == id && !t.proven {
		for _, other := range h.sessions {
			if other.info.ID != id && other.info.Kind == kind && other.wanted.Swap(nil) != nil {
				left++
			}
		}
	}
	h.mu.Unlock()
	log.Printf("session %s: its program did not start again: %s; %d others are left as they are", id, why, left)
	s.wanted.Store(nil)
	s.again.Store(false)
	s.mu.Lock()
	s.scr.write(fmt.Appendf(nil, "\r\n\x1b[0m\x1b[2mbooster: %s did not start again (%s). Enter tries it again.\x1b[0m\r\n", h.opts.Programs[kind].Argv[0], why))
	s.mu.Unlock()
	s.down.Store(true)
	s.agent.Down(downText(left))
	h.save()
	h.opts.OnChange()
}

func downText(left int) string {
	const text = "it did not start again, Enter in its terminal tries it"
	switch left {
	case 0:
		return text
	case 1:
		return text + "; the restart of 1 other session was called off"
	}
	return fmt.Sprintf("%s; the restart of %d other sessions was called off", text, left)
}

func (h *Host) dismiss(s *ptySession) error {
	s.delivery.typing.Lock()
	defer s.delivery.typing.Unlock()
	if s.delivery.moved.Load() {
		return errMoved
	}
	info := s.lastInfo()
	s.closed.Store(true)
	h.mu.Lock()
	current := h.sessions[info.ID] == s
	if current {
		delete(h.sessions, info.ID)
	}
	h.mu.Unlock()
	if !current {
		return nil
	}
	s.release()
	h.opts.OnChange()
	h.save()
	h.opts.OnEnd(info, true)
	return nil
}

func (h *Host) on(id string, do func(*ptySession) error) error {
	for {
		s, err := h.get(id)
		if err != nil {
			return err
		}
		if err := do(s); !errors.Is(err, errMoved) {
			return err
		}
	}
}

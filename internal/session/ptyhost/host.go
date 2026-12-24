// Package ptyhost is a session.Backend on PTYs: each session is a program on
// its own PTY whose output also feeds a terminal emulator (charmbracelet/x/vt),
// so a client that attaches later gets the screen as it is. The programs end
// with the core, so the host keeps the session list in a file and the next
// core starts each session again, its agent resumed. The main session of a
// kalfa Agent stays in that list until the Operator closes it, also while its
// program is down (see DueMains).
package ptyhost

import (
	"cmp"
	"errors"
	"fmt"
	"log"
	"maps"
	"os"
	"os/exec"
	"slices"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/creack/pty"

	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/priority"
	"github.com/stevetosak/booster/internal/realpath"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/shellenv"
)

const hangup = syscall.SIGHUP

// Options configure a Host.
type Options struct {
	// Programs maps each kind to the program it starts.
	Programs map[session.Kind]Program
	// Env is the base environment of every program; identity variables are
	// removed from it (see childEnv).
	Env []string
	// Socket is the core's Unix socket, for the agents' reports; "" when the
	// agents cannot report.
	Socket string
	// Scrollback is how many lines a new session keeps above its screen;
	// nil, or a value of 0 or less, for 10,000.
	Scrollback func() int
	// StateFile keeps the session list for the next core; "" keeps none.
	StateFile string
	// OnChange, when set, runs after List may have changed, except for a
	// session's size and clients. It must not block or call the Host.
	OnChange func()
	// OnEnd, when set, runs after a session left the list because its
	// program ended, with whether Close ended it; not during Shutdown. It
	// must not block, and it may call the Host. info.Waiting are the prompts
	// the agent never got, and info.Finished is its work when that was done.
	OnEnd func(info session.Info, closed bool)
	// OnPrompt, when set, runs after the agent of a session said that a prompt
	// began its turn; not when the end of a background task did. It must not
	// block, and it may call the Host.
	OnPrompt func(id string)
	// OnReport, when set, runs after the agent of a session reported, with
	// whether a prompt that the Operator typed began its turn. It must not block,
	// and it may call the Host.
	OnReport func(id string, r agentstate.Report, own bool)
	// OnTyped, when set, runs after a prompt with a key was typed into the
	// session that it waited in (see session.Prompt.Key). It must not block or
	// call the Host.
	OnTyped func(id, key string)
	// TaskClosed reports whether the kalfa Task of a session is known to be
	// closed; nil for never. It may read git, and may not call the Host.
	TaskClosed func(session.Info) bool

	// timing paces the prompts that wait for an agent's next turn; the zero
	// value takes defaultTiming. Only the tests change it.
	timing deliveryTiming
	// tasksPoll is how often the background tasks of an idle agent are looked
	// at; 0 takes the const of that name. Only the tests change it.
	tasksPoll time.Duration
}

// Host is the PTY session host.
type Host struct {
	opts Options

	mu         sync.Mutex
	sessions   map[string]*ptySession
	due        map[string]record // by kalfa Agent, see DueMains
	limits     agentwork.Limits
	stopping   bool // Shutdown runs: the saved list stays for the next core
	restarting bool // restartRound runs until no restart is due
	trials     map[session.Kind]*trial

	returns sync.Mutex // held while BringBack looks for a session and starts it

	rounds          sync.Mutex // held during a round of restarts, and taken before every other lock
	restartsStopped bool       // guarded by rounds

	told atomic.Bool // a change of an agent's work is to be told (see workChanged)
}

// workSettle is how long the changes of the agents' work gather before
// OnChange hears of them: a working agent changes its context with each
// answer, and no one needs each of them at once.
const workSettle = time.Second

// resumeGrace is how soon after a resume an agent that ends with an error is
// taken as one that could not resume. Claude Code ends at once when its
// session id has no conversation, as when no message was sent before the
// restart; the host then starts it new with the same id.
const resumeGrace = 10 * time.Second

var _ session.Backend = (*Host)(nil)

func New(opts Options) *Host {
	if opts.OnChange == nil {
		opts.OnChange = func() {}
	}
	if opts.OnEnd == nil {
		opts.OnEnd = func(session.Info, bool) {}
	}
	if opts.TaskClosed == nil {
		opts.TaskClosed = func(session.Info) bool { return false }
	}
	if opts.timing == (deliveryTiming{}) {
		opts.timing = defaultTiming
	}
	if opts.tasksPoll == 0 {
		opts.tasksPoll = tasksPoll
	}
	return &Host{opts: opts, sessions: map[string]*ptySession{}, due: map[string]record{}, trials: map[session.Kind]*trial{}}
}

var defaultSize = session.Size{Cols: 120, Rows: 36}

// defaultScrollback is how many lines a session keeps when the Options name none.
const defaultScrollback = 10000

// scrollback is how many lines a session that starts now keeps.
func (h *Host) scrollback() int {
	if h.opts.Scrollback != nil {
		if n := h.opts.Scrollback(); n > 0 {
			return n
		}
	}
	return defaultScrollback
}

func (h *Host) Create(spec session.Spec) (session.Info, error) {
	if spec.Size.Cols == 0 || spec.Size.Rows == 0 {
		spec.Size = defaultSize
	}
	prog, known := h.opts.Programs[spec.Kind]
	if known && spec.Prompt != "" && len(prog.Prompt) == 0 {
		return session.Info{}, fmt.Errorf("%w: %s", session.ErrNoPrompt, spec.Kind)
	}
	if spec.KalfaAgent != "" || spec.KalfaRole != "" {
		if known && !prog.hasSession() {
			return session.Info{}, fmt.Errorf("%w: %s runs no agent", session.ErrBadAgent, spec.Kind)
		}
		if err := kalfa.CheckAgent(spec.KalfaAgent, spec.KalfaRole); err != nil {
			return session.Info{}, fmt.Errorf("%w: %v", session.ErrBadAgent, err)
		}
	}
	r := record{ID: newID(), Kind: spec.Kind, Dir: spec.Dir, Size: spec.Size, Started: time.Now(), KalfaAgent: spec.KalfaAgent, KalfaRole: spec.KalfaRole, StartedBy: spec.StartedBy}
	if prog.hasSession() {
		r.Agent = newAgentID()
	}
	info, err := h.start(r, launch{prompt: spec.Prompt})
	if err == nil {
		h.save()
	}
	return info, err
}

// Restore starts each session of the list the last core saved again, with
// the same id and its agent resumed. A session that cannot start leaves the
// list, but for a main session (see DueMains); Restore returns why. The core
// calls it once, holding its lock, before any Create.
func (h *Host) Restore() ([]session.Info, []error) {
	saved, err := h.load()
	if err != nil {
		return nil, []error{err}
	}
	if saved.Limits != nil {
		h.mu.Lock()
		h.limits = h.limits.Join(*saved.Limits)
		h.mu.Unlock()
	}
	var started []session.Info
	var errs []error
	for _, r := range saved.Sessions {
		info, err := h.start(r, launch{resume: true})
		if err != nil {
			errs = append(errs, fmt.Errorf("session %s (%s in %s): %w", r.ID, r.Kind, r.Dir, err))
			h.mu.Lock()
			h.setDue(r)
			h.mu.Unlock()
			continue
		}
		started = append(started, info)
	}
	h.save()
	return started, errs
}

// launch is how the program of a session starts: new, with its first prompt
// when it has one, or with its agent resumed.
type launch struct {
	resume bool
	prompt string
	// restarted says that it takes the place of a program that a restart ended,
	// talks that the conversation of that one had a prompt, and line is what
	// waited in it.
	restarted bool
	talks     bool
	line      []waitingPrompt
}

// start runs the program of a session.
func (h *Host) start(r record, how launch) (session.Info, error) {
	prog, ok := h.opts.Programs[r.Kind]
	if !ok || len(prog.Argv) == 0 {
		return session.Info{}, fmt.Errorf("%w: %q", session.ErrUnknownKind, r.Kind)
	}
	if st, err := os.Stat(r.Dir); err != nil || !st.IsDir() {
		return session.Info{}, fmt.Errorf("the folder %q does not exist", r.Dir)
	}
	// The real path, as git names a worktree, so a session in a linked folder
	// belongs to the worktree behind it.
	r.Dir = realpath.Or(r.Dir)
	argv := prog.command(r.Agent, how.resume, how.prompt)
	cmd := exec.Command(argv[0], argv[1:]...)
	if prog.hasSession() {
		priority.Lower(cmd) // an agent's program; a shell is the Operator's
	}
	cmd.Dir = r.Dir
	extra := append(slices.Clone(prog.Env), agents.EnvSession+"="+r.ID, agents.EnvSocket+"="+h.opts.Socket)
	cmd.Env = childEnv(shellenv.Current(h.opts.Env), append(extra, kalfa.AgentEnv(r.KalfaAgent, r.KalfaRole)...)...)
	f, err := pty.StartWithSize(cmd, &pty.Winsize{Cols: r.Size.Cols, Rows: r.Size.Rows})
	if errors.Is(err, exec.ErrNotFound) {
		return session.Info{}, fmt.Errorf("%s is not installed, or your shell does not find it; “Set up booster” says how to get it", argv[0])
	}
	if err != nil {
		return session.Info{}, fmt.Errorf("start %s: %w", argv[0], err)
	}

	info := r.info()
	s := &ptySession{
		info:     info,
		pty:      f,
		cmd:      cmd,
		resumed:  how.resume,
		restarts: restarts{restarted: how.restarted},
		launched: time.Now(),
		scr:      newScreen(int(r.Size.Cols), int(r.Size.Rows), h.scrollback()),
		clients:  map[*attachment]struct{}{},
		done:     make(chan struct{}),
		left:     make(chan struct{}),
		input:    input{source: prog.Input},
		aside:    prog.Aside,
		delivery: delivery{timing: h.opts.timing, changed: h.queueChanged},
		tasks:    tasks{poll: h.opts.tasksPoll},
	}
	if h.opts.OnTyped != nil {
		s.delivery.told = func(key string) { h.opts.OnTyped(info.ID, key) }
	}
	s.talks.Store(how.talks || how.prompt != "" || how.resume && !how.restarted)
	s.delivery.restore(r.Prompts)
	s.delivery.waiting = append(s.delivery.waiting, how.line...)
	if how.resume && !prog.hasSession() {
		s.scr.write(restartNotice(time.Now()))
	}
	if prog.hasSession() {
		s.agent = agentstate.NewTracker(prog.Source, h.opts.OnChange)
		s.agent.SetQuestion(r.Question)
		if how.prompt != "" {
			s.agent.Typed()
		}
		s.scr.osc.onProgram = s.agent.Program
		s.work = agentwork.NewLog(r.Work)
	}
	s.scr.onTitle = func(title string) {
		s.called = cmp.Or(agentstate.Label(title), s.called) // under the session's lock, as each write to the screen
		if s.agent != nil {
			s.agent.Title(title)
		}
		h.opts.OnChange()
	}
	h.mu.Lock()
	h.sessions[info.ID] = s
	if isMain(info) {
		delete(h.due, info.KalfaAgent)
	}
	h.mu.Unlock()
	h.opts.OnChange()

	s.startDelivering()
	go s.answerQueries()
	go s.readOutput(func(exitErr error) { h.ended(s, exitErr) })
	return s.snapshotInfo(), nil
}

// queueChanged tells of a change in the prompts that wait in a session. The
// next core gets the line as it is now, also after a crash.
func (h *Host) queueChanged(queue bool) {
	h.opts.OnChange()
	if queue {
		h.save()
	}
}

// restartNotice is the first line on the screen of a program that a new core
// started plain again: it has no conversation to resume, so what ran in it
// and its scrollback are gone, and the line says why.
func restartNotice(now time.Time) []byte {
	return fmt.Appendf(nil, "\x1b[2mbooster's core started again on %s; what ran here has ended.\x1b[0m\r\n", now.Format("2 Jan at 15:04"))
}

// ended takes a session whose program ended off the list, unless it keeps its
// place for the Operator to bring it back (see keepsPlace); during Shutdown
// save keeps the file as it was. An agent that could not resume starts new
// with the same ids, in the same place in the list; a client attached to the
// failed resume sees it end and attaches again. Close marks a session
// closed, so a closed agent never starts new, and OnEnd tells which. The
// prompts that wait go to the agent started new, or to OnEnd.
func (h *Host) ended(s *ptySession, exitErr error) {
	info := s.lastInfo()
	h.mu.Lock()
	current := h.sessions[info.ID] == s
	h.mu.Unlock()
	if !current {
		return
	}
	if h.cameBack(s, exitErr) || h.keepsPlace(s, exitErr) {
		return
	}
	h.mu.Lock()
	if h.sessions[info.ID] == s {
		delete(h.sessions, info.ID)
		if !s.closed.Load() {
			r := s.record()
			r.Prompts = nil // OnEnd tells that they are not delivered
			h.setDue(r)
		}
	}
	stopping := h.stopping
	h.mu.Unlock()
	defer h.opts.OnChange() // a look at the list also finds what OnEnd keeps
	h.save()
	if stopping {
		return // the next core has the prompts that wait
	}
	if info.Waiting != nil {
		log.Printf("session %s: the program ended; %d waiting prompt(s) not delivered", info.ID, info.Waiting.Count)
	}
	h.opts.OnEnd(info, s.closed.Load())
}

func isMain(i session.Info) bool { return i.KalfaAgent != "" && i.KalfaRole == kalfa.RoleMain }

// setDue keeps the main session of an Agent that has no other one as due; h.mu
// is held.
func (h *Host) setDue(r record) {
	if !isMain(r.info()) {
		return
	}
	for _, s := range h.sessions {
		if i := s.snapshotInfo(); isMain(i) && i.KalfaAgent == r.KalfaAgent {
			return
		}
	}
	h.due[r.KalfaAgent] = r
}

// DueMains are the main sessions that are to start again, one for each kalfa
// Agent, the first started first: the Operator did not close them, and their
// program ended by itself with no conversation to go on with, or did not start
// with this core. List has the running ones only, but the saved list has these
// too, so a core that stops meanwhile loses none. One goes when a main session
// of its Agent starts, or with DropMain.
func (h *Host) DueMains() []session.Info {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := make([]session.Info, 0, len(h.due))
	for _, r := range h.due {
		out = append(out, r.info())
	}
	slices.SortFunc(out, func(a, b session.Info) int { return a.Started.Compare(b.Started) })
	return out
}

// DropMain takes the Agent's due main session off the saved list.
func (h *Host) DropMain(agent string) {
	h.mu.Lock()
	delete(h.due, agent)
	h.mu.Unlock()
	h.save()
}

func (h *Host) List() []session.Info {
	all := h.all()
	out := make([]session.Info, 0, len(all))
	for _, s := range all {
		out = append(out, s.snapshotInfo())
	}
	slices.SortFunc(out, func(a, b session.Info) int { return a.Started.Compare(b.Started) })
	return out
}

func (h *Host) Attach(id string) (session.Attachment, error) {
	s, err := h.get(id)
	if err != nil {
		return nil, err
	}
	return s.attach()
}

func (h *Host) Write(id string, input []byte) error {
	return h.on(id, func(s *ptySession) error {
		if s.agent == nil {
			return s.write(input)
		}
		// Not between a prompt of the core's and its Enter.
		s.delivery.typing.Lock()
		defer s.delivery.typing.Unlock()
		switch {
		case s.delivery.moved.Load():
			return errMoved
		case s.down.Load():
			if agentstate.Submits(input) {
				h.tryAgain(s)
			}
			return nil
		}
		s.input.typed(input, s.agent.Activity(), time.Now())
		s.agent.Input(input)
		return s.write(input)
	})
}

func (h *Host) Resize(id string, size session.Size) error {
	if size.Cols == 0 || size.Rows == 0 {
		return fmt.Errorf("size %dx%d is empty", size.Cols, size.Rows)
	}
	s, err := h.get(id)
	if err != nil {
		return err
	}
	return s.resize(size)
}

func (h *Host) Prompt(id string, p session.Prompt) (d session.Delivery, err error) {
	err = h.on(id, func(s *ptySession) (err error) {
		d, err = s.deliver(p)
		return err
	})
	return d, err
}

func (h *Host) Withdraw(id, key string) (found bool, err error) {
	err = h.on(id, func(s *ptySession) (err error) {
		found, err = s.withdraw(key)
		return err
	})
	return found, err
}

func (h *Host) DeliverNow(id string) error { return h.on(id, (*ptySession).deliverNow) }

func (h *Host) ReportDraft(id string, draft bool) error {
	s, err := h.get(id)
	if err != nil {
		return err
	}
	if s.agent == nil {
		return fmt.Errorf("%w: session %s is no agent", session.ErrBadReport, id)
	}
	s.input.report(draft)
	return nil
}

// Report takes what the session's agent says about itself. An agent that
// began another conversation has another session id, which the next core
// resumes.
func (h *Host) Report(id string, r agentstate.Report) error {
	s, err := h.get(id)
	if err != nil {
		return err
	}
	if err := r.Check(); err != nil {
		return fmt.Errorf("%w: %v", session.ErrBadReport, err)
	}
	if s.agent == nil {
		return fmt.Errorf("%w: session %s is no agent", session.ErrBadReport, id)
	}
	asked := s.agent.Question()
	own := s.report(r)
	if r.Event == agentstate.Prompted {
		s.talks.Store(true)
	}
	if s.agent.Question() != asked {
		h.save() // the next core shows it
	}
	if h.opts.OnReport != nil {
		h.opts.OnReport(id, r, own)
	}
	if r.Event == agentstate.Prompted && !r.Woken && h.opts.OnPrompt != nil {
		h.opts.OnPrompt(id)
	}
	if r.Agent != "" && s.setAgentID(r.Agent) {
		log.Printf("session %s: the agent's session id is now %s", id, r.Agent)
		if r.Event == agentstate.Started {
			s.talks.Store(false) // no prompt came in it yet
		}
		h.opts.OnChange()
		h.save()
	}
	return nil
}

func (h *Host) DropQuestion(id string) error {
	s, err := h.get(id)
	if err != nil {
		return err
	}
	if s.agent == nil || s.agent.Question() == (agentstate.Question{}) {
		return session.ErrNoQuestion
	}
	s.agent.SetQuestion(agentstate.Question{})
	h.save()
	return nil
}

func (h *Host) ReportWork(id string, r agentwork.Report) error {
	s, err := h.get(id)
	if err != nil {
		return err
	}
	if err := r.Check(); err != nil {
		return fmt.Errorf("%w: %v", session.ErrBadReport, err)
	}
	if s.work == nil {
		return fmt.Errorf("%w: session %s is no agent", session.ErrBadReport, id)
	}
	changed := s.work.Report(r)
	if r.Limits != nil {
		h.mu.Lock()
		joined := h.limits.Join(*r.Limits)
		changed = changed || joined != h.limits
		h.limits = joined
		h.mu.Unlock()
	}
	if changed {
		h.workChanged()
	}
	return nil
}

// workChanged runs OnChange within workSettle. The work is saved only with
// the session list and at Shutdown, so a core that crashes loses the last of
// it.
func (h *Host) workChanged() {
	if h.told.CompareAndSwap(false, true) {
		time.AfterFunc(workSettle, func() {
			h.told.Store(false)
			h.opts.OnChange()
		})
	}
}

func (h *Host) Files(id string) ([]agentwork.File, error) {
	s, err := h.get(id)
	if err != nil || s.work == nil {
		return nil, err
	}
	return s.work.Files(), nil
}

func (h *Host) Commands(id string) ([]session.Command, error) {
	s, err := h.get(id)
	if err != nil {
		return nil, err
	}
	return s.commands()
}

func (h *Host) Limits() *agentwork.Limits {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.limits.At(time.Now())
}

func (h *Host) Rename(id, name string) error {
	s, err := h.get(id)
	if err != nil {
		return err
	}
	s.rename(session.CleanName(name))
	h.opts.OnChange()
	h.save()
	return nil
}

// SetWorkName gives a session the name of its work, "" to take it away; the next
// core has it too. The Operator's name stays before it (see session.Info.Called).
func (h *Host) SetWorkName(id, name string) {
	s, err := h.get(id)
	if err != nil || !s.setWorkName(session.CleanName(name)) {
		return // it ended a moment ago, or has the name
	}
	h.opts.OnChange()
	h.save()
}

// SetBrief gives a session what it is about, nil to take that away; the next
// core has it too. It says false for a session that has ended.
func (h *Host) SetBrief(id string, b *session.Brief) bool {
	s, err := h.get(id)
	if err != nil {
		return false
	}
	s.setBrief(b)
	h.opts.OnChange()
	h.save()
	return true
}

func (h *Host) Close(id string) error {
	return h.on(id, func(s *ptySession) error {
		if s.down.Load() {
			return h.dismiss(s)
		}
		if err := s.close(); err != nil {
			return err
		}
		if s.delivery.moved.Load() {
			return errMoved
		}
		return nil
	})
}

func (h *Host) CloseWhenIdle(id string, finished *session.Finish) (d session.Delivery, err error) {
	if _, err := h.get(id); err != nil {
		return session.Delivery{}, err
	}
	if finished != nil {
		clean, err := finished.Clean()
		if err != nil {
			return session.Delivery{}, err
		}
		finished = &clean
	}
	err = h.on(id, func(s *ptySession) (err error) {
		if s.down.Load() && s.queued() == 0 {
			s.finished.Store(finished)
			return h.dismiss(s)
		}
		d, err = s.closeWhenIdle(finished)
		return err
	})
	return d, err
}

// Shutdown ends every session and keeps the saved list for the next core. The
// lines of prompts stop first: one that was typed after the save would be typed
// again by the next core.
func (h *Host) Shutdown() {
	h.stopRestarting()
	for _, s := range h.all() {
		s.delivery.halt()
	}
	h.save() // also the agents' work since the last change of the list
	h.mu.Lock()
	h.stopping = true
	h.mu.Unlock()
	all := h.all()
	var wg sync.WaitGroup
	for _, s := range all {
		wg.Go(func() { _ = s.close() })
	}
	wg.Wait()
}

// all are the sessions at this moment, in no order.
func (h *Host) all() []*ptySession {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.AppendSeq(make([]*ptySession, 0, len(h.sessions)), maps.Values(h.sessions))
}

func (h *Host) get(id string) (*ptySession, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, ok := h.sessions[id]
	if !ok {
		return nil, fmt.Errorf("%w: %q", session.ErrNoSession, id)
	}
	return s, nil
}

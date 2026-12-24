package ptyhost

import (
	"cmp"
	"errors"
	"io"
	"log"
	"os"
	"os/exec"
	"sync"
	"sync/atomic"
	"time"

	"github.com/creack/pty"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/session"
)

// outputQueue is how many output chunks a client may fall behind before it is
// dropped and must attach again.
const outputQueue = 1024

// ptySession is one program on a PTY. Every output chunk goes to the emulator
// and to the attached clients under one lock, so a snapshot and the output
// after it never overlap or leave a gap.
type ptySession struct {
	info     session.Info
	pty      *os.File
	cmd      *exec.Cmd
	resumed  bool        // started with its agent resumed, after a core restart
	launched time.Time   // when this program started; Started keeps the session's first start
	closed   atomic.Bool // Close ended it, not the program itself
	restarts             // what a restart needs to know
	// finished is the work that is done, from the moment the close that says so
	// ends the program.
	finished atomic.Pointer[session.Finish]

	agent    *agentstate.Tracker // nil for a program that is no agent
	input    input               // what stands in the agent's input
	aside    string              // Program.Aside
	work     *agentwork.Log      // nil for a program that is no agent
	delivery delivery            // prompts that wait for the agent's next turn
	tasks    tasks               // programs that run on after the agent's turn

	mu      sync.Mutex
	scr     *screen
	called  string    // the last title that said something
	drawnAt time.Time // when the program last wrote
	clients map[*attachment]struct{}
	ended   bool

	attached atomic.Int32  // len(clients), read without the lock
	left     chan struct{} // closed once the host took the ended session off its list
	done     chan struct{}
}

func (s *ptySession) snapshotInfo() session.Info {
	s.mu.Lock()
	defer s.mu.Unlock()
	info := s.info
	info.Title = s.scr.title
	info.Clients = len(s.clients)
	if s.agent != nil {
		info.Title = agentstate.Label(info.Title)
		status, shown := s.agent.Status(), s.agent.Shown(s.delivery.closes())
		info.Status, info.Shown = &status, &shown
		info.Usage, info.Subagents = s.work.Usage(), s.work.Subagents()
		info.FilesWritten, info.LastWrite = s.work.FileCount(), s.work.LastWrite()
		// After an Esc no hook says that the tool ended.
		if status.State == agentstate.Working || status.State == agentstate.Waiting {
			info.Tool = s.work.Tool()
		}
		info.Waiting = s.delivery.info()
		info.Restart = s.restartHeld()
		info.Stopped = s.stopped.Load()
	}
	return info
}

// lastInfo is the session at its end. An agent takes its title away when it
// ends, and the one before names the session for good.
func (s *ptySession) lastInfo() session.Info {
	info := s.snapshotInfo()
	info.Finished = s.finished.Load()
	s.mu.Lock()
	defer s.mu.Unlock()
	info.Title = cmp.Or(info.Title, s.called)
	return info
}

// record is the session as the next core needs it.
func (s *ptySession) record() record {
	r := recordOf(s.snapshotInfo())
	if s.work != nil {
		r.Work = s.work.Save()
	}
	r.Prompts = s.delivery.prompts()
	if s.agent != nil {
		r.Question = s.agent.Question()
	}
	return r
}

// setAgentID keeps the agent's session id and reports whether it changed.
func (s *ptySession) setAgentID(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	changed := s.info.Agent != id
	s.info.Agent = id
	return changed
}

// hasEnded reports whether the program ended.
func (s *ptySession) hasEnded() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.ended
}

// rename names the session.
func (s *ptySession) rename(name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.info.Name = name
}

// setWorkName gives the session the name of its work and reports whether that is
// another one than before.
func (s *ptySession) setWorkName(name string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	changed := s.info.WorkName != name
	s.info.WorkName = name
	return changed
}

// setBrief gives the session what it is about.
func (s *ptySession) setBrief(b *session.Brief) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.info.Brief = b
}

// readOutput copies the program's output into the emulator and to the
// clients until the program ends, then calls onEnd with its exit error.
func (s *ptySession) readOutput(onEnd func(error)) {
	buf := make([]byte, 64*1024)
	for {
		n, err := s.pty.Read(buf)
		if n > 0 {
			chunk := append([]byte(nil), buf[:n]...)
			s.mu.Lock()
			s.scr.write(chunk)
			s.drawnAt = time.Now()
			for a := range s.clients {
				if !a.send(chunk) {
					delete(s.clients, a)
				}
			}
			s.attached.Store(int32(len(s.clients)))
			s.mu.Unlock()
		}
		if err != nil {
			break // EIO once the program and its children closed the PTY
		}
	}
	exitErr := s.cmd.Wait()
	s.mu.Lock()
	s.ended = true
	s.mu.Unlock()
	s.release()
	// End answerQueries. Emulator.Close would race with its Read (x/vt
	// v0.1.0 keeps its closed flag in a plain bool), so close the reply pipe.
	if pw, ok := s.scr.emu.InputPipe().(*io.PipeWriter); ok {
		_ = pw.CloseWithError(io.EOF)
	}
	_ = s.pty.Close()
	close(s.done)
	onEnd(exitErr)
	close(s.left)
}

// release ends the output of every client.
func (s *ptySession) release() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for a := range s.clients {
		a.end(session.ErrEnded)
	}
	clear(s.clients)
	s.attached.Store(0)
}

// answerQueries forwards the emulator's replies to terminal queries (cursor
// position, device attributes) to the program while no client is attached.
// An attached client's terminal answers on its own, so the emulator's reply is
// dropped then. The emulator writes its replies into a pipe that blocks until
// read, so this loop must run for the whole session.
func (s *ptySession) answerQueries() {
	buf := make([]byte, 4096)
	for {
		n, err := s.scr.emu.Read(buf)
		if n > 0 && s.attached.Load() == 0 {
			_, _ = s.pty.Write(buf[:n])
		}
		if err != nil {
			return
		}
	}
}

func (s *ptySession) attach() (*attachment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ended && !s.down.Load() {
		return nil, session.ErrEnded
	}
	a := &attachment{
		snapshot: s.scr.snapshot(),
		size:     s.info.Size,
		out:      make(chan []byte, outputQueue),
	}
	a.detach = func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if _, ok := s.clients[a]; ok {
			delete(s.clients, a)
			s.attached.Store(int32(len(s.clients)))
			a.end(nil)
		}
	}
	s.clients[a] = struct{}{}
	s.attached.Store(int32(len(s.clients)))
	return a, nil
}

func (s *ptySession) write(p []byte) error {
	_, err := s.pty.Write(p)
	return err
}

func (s *ptySession) resize(size session.Size) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.down.Load() {
		if err := pty.Setsize(s.pty, &pty.Winsize{Cols: size.Cols, Rows: size.Rows}); err != nil {
			return err
		}
	}
	s.scr.emu.Resize(int(size.Cols), int(size.Rows))
	s.info.Size = size
	return nil
}

// submitDelay separates a pasted prompt from the Enter that submits it, so an
// agent that reads the paste and the Enter in one chunk does not take the
// Enter as part of the paste.
var submitDelay = 80 * time.Millisecond

// pasteOf is an Action prompt as the program takes it as a paste: in brackets
// when the program asked for them, so a multi-line prompt arrives whole.
func (s *ptySession) pasteOf(text string) ([]byte, error) {
	s.mu.Lock()
	bracketed := s.scr.bracketedPaste()
	s.mu.Unlock()
	if bracketed {
		return []byte("\x1b[200~" + text + "\x1b[201~"), nil
	}
	// A newline that is typed is an Enter, in a draft too.
	if containsNewline(text) {
		return nil, errors.New("the program did not turn on bracketed paste, so a multi-line prompt would submit at its first line")
	}
	return []byte(text), nil
}

// typePaste types what pasteOf gave, and then the Enter when submit asks for
// one.
func (s *ptySession) typePaste(paste []byte, submit bool) error {
	if err := s.write(paste); err != nil {
		return err
	}
	if !submit {
		return nil
	}
	time.Sleep(submitDelay)
	return s.write([]byte("\r"))
}

func containsNewline(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] == '\n' || s[i] == '\r' {
			return true
		}
	}
	return false
}

// closeFinished ends the program of an agent whose work is done; with no work
// named it is a close like the others.
func (s *ptySession) closeFinished(work *session.Finish) error {
	s.finished.Store(work)
	err := s.close()
	if err != nil {
		s.finished.Store(nil)
	}
	return err
}

// close ends the program and returns once the session is off the host's list,
// so that whoever reads the list next does not see it.
func (s *ptySession) close() error {
	s.closed.Store(true)
	return s.end()
}

func (s *ptySession) end() error {
	if s.cmd.Process == nil {
		return nil
	}
	// SIGHUP, as a terminal that closes sends it; the read loop sees the end.
	if err := s.cmd.Process.Signal(hangup); err != nil && !errors.Is(err, os.ErrProcessDone) {
		return err
	}
	select {
	case <-s.left:
	case <-time.After(3 * time.Second):
		log.Printf("session %s: no exit 3 s after SIGHUP, killing it", s.info.ID)
		_ = s.cmd.Process.Kill()
	}
	return nil
}

// attachment is one client of a session.
type attachment struct {
	snapshot []byte
	size     session.Size
	out      chan []byte
	detach   func()

	once sync.Once
	err  atomic.Value // error
}

func (a *attachment) Snapshot() []byte      { return a.snapshot }
func (a *attachment) Size() session.Size    { return a.size }
func (a *attachment) Output() <-chan []byte { return a.out }
func (a *attachment) Detach()               { a.detach() }
func (a *attachment) Err() error {
	if err, ok := a.err.Load().(error); ok {
		return err
	}
	return nil
}

// send queues a chunk. A client that fell outputQueue chunks behind is ended
// with ErrTooSlow, and send reports false so the session drops it. The
// session's lock is held.
func (a *attachment) send(chunk []byte) bool {
	select {
	case a.out <- chunk:
		return true
	default:
		a.end(session.ErrTooSlow)
		return false
	}
}

// end closes the output once; err nil means the client detached.
func (a *attachment) end(err error) {
	a.once.Do(func() {
		if err != nil {
			a.err.Store(err)
		}
		close(a.out)
	})
}

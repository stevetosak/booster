package lsp

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"slices"
	"sync"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/shellenv"
)

// grace is how long a server has to end by itself once its input closes,
// before its process group is killed.
const grace = 2 * time.Second

// ErrClosed means the pool has stopped.
var ErrClosed = errors.New("the language servers have stopped")

// Pool starts the servers of a table of languages with one environment, and
// ends the ones still running when it closes.
type Pool struct {
	languages []Language
	env       []string
	mu        sync.Mutex
	live      map[*Process]struct{}
	closed    bool
}

// NewPool returns a pool of the languages' servers, which get env, the login
// shell's environment.
func NewPool(languages []Language, env []string) *Pool {
	return &Pool{languages: languages, env: env, live: map[*Process]struct{}{}}
}

// Find returns the language by its name.
func (p *Pool) Find(name string) (Language, error) {
	i := slices.IndexFunc(p.languages, func(l Language) bool { return l.Name == name })
	if i < 0 {
		return Language{}, fmt.Errorf("%w: %q", ErrUnknown, name)
	}
	return p.languages[i], nil
}

// Languages returns the languages of the checkout dir.
func (p *Pool) Languages(dir string) ([]Status, error) {
	return detect(p.languages, dir, p.env)
}

// Process is a running server.
type Process struct {
	lang   Language
	dir    string
	cmd    *exec.Cmd
	out    *bufio.Reader
	outR   *os.File
	in     io.WriteCloser
	writes sync.Mutex
	exited chan struct{}
	once   sync.Once
	pool   *Pool
}

// Start starts lang's server in the checkout dir, in its own process group.
func (p *Pool) Start(lang Language, dir string) (*Process, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return nil, ErrClosed
	}
	env := shellenv.Current(p.env)
	program, err := lang.find(env)
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(program, lang.Args...)
	cmd.Dir, cmd.Env = dir, env
	// gopls runs go list, the TypeScript server runs tsserver: they end
	// with the group.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Stderr = &lineLog{prefix: fmt.Sprintf("lsp %s %s: ", lang.Name, dir)}
	cmd.WaitDelay = time.Second
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	// An own pipe, not StdoutPipe: Wait closes that one, and the last
	// messages would be lost.
	outR, outW, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	cmd.Stdout = outW
	err = cmd.Start()
	_ = outW.Close()
	if err != nil {
		_ = outR.Close()
		return nil, err
	}
	proc := &Process{lang: lang, dir: dir, cmd: cmd, out: bufio.NewReaderSize(outR, 64<<10), outR: outR, in: in, exited: make(chan struct{}), pool: p}
	go func() {
		err := cmd.Wait()
		log.Printf("lsp %s %s: pid %d ended: %v", lang.Name, dir, cmd.Process.Pid, err)
		close(proc.exited)
	}()
	p.live[proc] = struct{}{}
	log.Printf("lsp %s %s: started %s (pid %d)", lang.Name, dir, program, cmd.Process.Pid)
	return proc, nil
}

// Read returns the next message from the server; io.EOF when it has ended.
func (proc *Process) Read() ([]byte, error) {
	return ReadMessage(proc.out)
}

// Write gives one message to the server.
func (proc *Process) Write(body []byte) error {
	proc.writes.Lock()
	defer proc.writes.Unlock()
	return WriteMessage(proc.in, body)
}

// Close ends the server: its input closes, and its process group is killed
// when it has not ended within grace.
func (proc *Process) Close() {
	proc.once.Do(func() {
		_ = proc.in.Close()
		select {
		case <-proc.exited:
		case <-time.After(grace):
		}
		// What the server started may outlive it; the group goes too.
		_ = syscall.Kill(-proc.cmd.Process.Pid, syscall.SIGKILL)
		<-proc.exited
		_ = proc.outR.Close()
		proc.pool.mu.Lock()
		delete(proc.pool.live, proc)
		proc.pool.mu.Unlock()
	})
}

// Close ends every running server and starts no more.
func (p *Pool) Close() {
	p.mu.Lock()
	p.closed = true
	live := make([]*Process, 0, len(p.live))
	for proc := range p.live {
		live = append(live, proc)
	}
	p.mu.Unlock()
	var wg sync.WaitGroup
	for _, proc := range live {
		wg.Go(proc.Close)
	}
	wg.Wait()
}

// Running is how many servers run.
func (p *Pool) Running() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.live)
}

// lineLog writes a server's error output to the core's log, a line at a
// time, each line cut to maxLine.
type lineLog struct {
	prefix string
	buf    []byte
}

const maxLine = 500

func (l *lineLog) Write(b []byte) (int, error) {
	l.buf = append(l.buf, b...)
	for {
		i := bytes.IndexByte(l.buf, '\n')
		if i < 0 {
			break
		}
		l.print(l.buf[:i])
		l.buf = l.buf[i+1:]
	}
	if len(l.buf) > maxLine {
		l.print(l.buf)
		l.buf = l.buf[:0]
	}
	return len(b), nil
}

func (l *lineLog) print(line []byte) {
	if len(line) > maxLine {
		line = line[:maxLine]
	}
	log.Printf("%s%s", l.prefix, bytes.TrimRight(line, "\r"))
}

package ask

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

// system is added to Claude Code's system prompt.
const system = "You answer the Operator's questions about the code of this checkout, in the Ask drawer of the booster IDE: " +
	"a narrow panel beside the editor. You can read the files and run read-only commands such as git log; " +
	"you cannot change anything, so do not offer to. Answer briefly: a few short paragraphs or a short list, " +
	"with code only where it helps. Name places as path:line, relative to the checkout."

// args are Claude Code's arguments for a run: headless, with the
// conversation as JSON lines both ways, and read-only.
func args(resume string, c Choice) []string {
	a := []string{
		"-p",
		// No settings files of the Operator's or the checkout's (so no
		// hooks), no MCP servers, no plugins' language servers, and the
		// file tools confined to the checkout.
		"--restricted", "--strict-mcp-config",
		"--tools", "Read,Grep,Glob,Bash",
		// No allow rule: Bash runs only Claude Code's own set of read-only
		// commands (read-only git among them) and refuses every other.
		"--permission-mode", "dontAsk",
		"--model", c.Model, "--effort", c.Effort,
		"--input-format", "stream-json", "--output-format", "stream-json", "--include-partial-messages", "--verbose",
		"--append-system-prompt", system,
	}
	if resume != "" {
		a = append(a, "--resume", resume)
	}
	return a
}

// prompt is the first message of a conversation: the quote, fenced, with its
// place, then the question.
func prompt(q *Quote, question string) string {
	if q == nil {
		return question
	}
	fence := "```"
	for strings.Contains(q.Text, fence) {
		fence += "`"
	}
	place := fmt.Sprintf("%s, line %d", q.Path, q.From)
	if q.To > q.From {
		place = fmt.Sprintf("%s, lines %d to %d", q.Path, q.From, q.To)
	}
	return fmt.Sprintf("%s:\n\n%s%s\n%s\n%s\n\n%s", place, fence, q.Language, strings.TrimRight(q.Text, "\n"), fence, question)
}

const (
	// stopGrace is how long a stopped turn has to end before its run ends.
	stopGrace = 5 * time.Second
	// endGrace is how long a run has to end once its input closes, before
	// its process group is killed.
	endGrace = 2 * time.Second
)

// run is a Claude Code process, which answers one question after another.
type run struct {
	cmd    *exec.Cmd
	in     io.WriteCloser
	stderr *tail
	exited chan struct{}
	err    error // how it exited, once exited is closed
	// idle ends the run when no follow-up comes.
	idle *time.Timer
	// stopping is set when the Operator stopped the turn; stop ends the run
	// when the turn does not end. Both under the Asker's lock.
	stopping bool
	stop     *time.Timer
	ending   atomic.Bool
}

// start starts a run in th's checkout, which resumes th's conversation when
// it has one, and asks text. Called with a.mu held.
func (a *Asker) start(th *thread, text string) error {
	cmd := exec.Command(a.program, args(th.session, a.opts.choice())...)
	cmd.Dir, cmd.Env = th.Dir, a.env
	// The commands it runs end with it.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	r := &run{cmd: cmd, stderr: &tail{prefix: "ask " + th.Dir + ": "}, exited: make(chan struct{})}
	cmd.Stderr = r.stderr
	cmd.WaitDelay = time.Second
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	// An own pipe, not StdoutPipe: Wait closes that one, and the result
	// line would be lost.
	outR, outW, err := os.Pipe()
	if err != nil {
		return err
	}
	cmd.Stdout = outW
	err = cmd.Start()
	_ = outW.Close()
	if err != nil {
		_ = outR.Close()
		return fmt.Errorf("Claude Code did not start: %w", err)
	}
	r.in = in
	r.idle = time.AfterFunc(a.idle, func() { a.idled(th, r) })
	r.idle.Stop()
	th.run, th.Running = r, true
	log.Printf("ask %s: started %s (pid %d)", th.Dir, a.program, cmd.Process.Pid)
	a.runs.Add(2)
	go func() {
		defer a.runs.Done()
		r.err = cmd.Wait()
		log.Printf("ask %s: pid %d ended: %v", th.Dir, cmd.Process.Pid, r.err)
		close(r.exited)
	}()
	go a.read(th, r, outR)
	go r.ask(text)
	a.send(th)
	return nil
}

// ask gives the run a question. A run that cannot take it ends, which fails
// the turn.
func (r *run) ask(text string) {
	line, _ := json.Marshal(map[string]any{"type": "user", "message": map[string]string{"role": "user", "content": text}})
	if _, err := r.in.Write(append(line, '\n')); err != nil {
		r.end()
	}
}

// interrupt stops the turn: Claude Code ends a turn on SIGINT. Called with the
// Asker's lock held.
func (r *run) interrupt() {
	if r.stopping {
		return
	}
	r.stopping = true
	_ = r.cmd.Process.Signal(syscall.SIGINT)
	r.stop = time.AfterFunc(stopGrace, r.end)
}

// end closes the run's input, which ends a run that waits, and kills its
// process group when it has not ended within endGrace. It does not wait.
func (r *run) end() {
	if r.ending.Swap(true) {
		return
	}
	_ = r.in.Close()
	go func() {
		select {
		case <-r.exited:
		case <-time.After(endGrace):
		}
		// What it started may outlive it; the group goes too.
		_ = syscall.Kill(-r.cmd.Process.Pid, syscall.SIGKILL)
	}()
}

// why says why a run ended before it answered.
func (r *run) why() string {
	msg := "Claude Code ended before it answered"
	if r.err != nil {
		msg += " (" + r.err.Error() + ")"
	}
	if last := r.stderr.last(); last != "" {
		msg += ": " + last
	}
	return msg
}

// read applies the run's output to its thread, while the thread is the
// checkout's and the run is its run, and ends the run with the output.
func (a *Asker) read(th *thread, r *run, out *os.File) {
	defer a.runs.Done()
	defer out.Close()
	br := bufio.NewReaderSize(out, 64<<10)
	for {
		line, err := br.ReadBytes('\n')
		if steps := parse(line, th.Dir); len(steps) > 0 {
			a.mu.Lock()
			if a.current(th, r) {
				for _, s := range steps {
					a.apply(th, r, s)
				}
			}
			a.mu.Unlock()
		}
		if err != nil {
			break
		}
	}
	<-r.exited
	a.mu.Lock()
	defer a.mu.Unlock()
	a.ended(th, r)
}

// apply applies a step of the run's output. Called with a.mu held.
func (a *Asker) apply(th *thread, r *run, s step) {
	if s.kind == stepSession {
		th.session = s.text
		return
	}
	if !th.asking() {
		return
	}
	t := th.last()
	switch s.kind {
	case stepBlock:
		if t.Answer != "" {
			a.grow(th, "\n\n")
		}
	case stepText:
		a.grow(th, s.text)
	case stepTool:
		t.Tools = append(t.Tools, s.tool)
		a.send(th)
	case stepResult:
		if t.Answer == "" && !s.failed {
			t.Answer = s.text
		}
		switch {
		case r.stopping:
			a.finish(th, Stopped, "")
		case s.failed:
			a.finish(th, Failed, s.text)
		default:
			a.finish(th, Done, "")
		}
		r.stopping = false
		if r.stop != nil {
			r.stop.Stop()
		}
		r.idle.Reset(a.idle)
	}
}

// grow adds text to the last turn's answer. Called with a.mu held.
func (a *Asker) grow(th *thread, text string) {
	th.last().Answer += text
	a.broadcast(th.Dir, Event{Type: "text", Turn: len(th.Turns) - 1, Text: text})
}

// ended lets go of a run that ended. Called with a.mu held.
func (a *Asker) ended(th *thread, r *run) {
	r.idle.Stop()
	if r.stop != nil {
		r.stop.Stop()
	}
	if !a.current(th, r) {
		return
	}
	th.run, th.Running = nil, false
	switch {
	case !th.asking():
		a.send(th)
	case r.stopping:
		a.finish(th, Stopped, "")
	default:
		a.finish(th, Failed, r.why())
	}
}

// idled ends a run that waited for a follow-up for a.idle.
func (a *Asker) idled(th *thread, r *run) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.current(th, r) && !th.asking() {
		r.end()
	}
}

// The steps of a run's output that Ask uses.
type stepKind int

const (
	stepSession stepKind = iota // the conversation's session id
	stepBlock                   // a text block of the answer starts
	stepText                    // the answer grows
	stepTool                    // a tool use
	stepResult                  // the turn ended
)

type step struct {
	kind   stepKind
	text   string
	tool   Tool
	failed bool
}

// outLine is a line of Claude Code's stream-json output, the parts Ask reads.
type outLine struct {
	Type      string          `json:"type"`
	Subtype   string          `json:"subtype"`
	SessionID string          `json:"session_id"`
	Parent    *string         `json:"parent_tool_use_id"`
	Event     *streamEvent    `json:"event"`
	Message   json.RawMessage `json:"message"`
	IsError   bool            `json:"is_error"`
	Result    json.RawMessage `json:"result"`
	Errors    json.RawMessage `json:"errors"`
}

type streamEvent struct {
	Type         string `json:"type"`
	ContentBlock struct {
		Type string `json:"type"`
	} `json:"content_block"`
	Delta struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"delta"`
}

type assistantMessage struct {
	Content []struct {
		Type  string          `json:"type"`
		Name  string          `json:"name"`
		Input json.RawMessage `json:"input"`
	} `json:"content"`
}

// parse returns the steps of a line of output. The answer's text comes from
// the partial messages as it is written; the tool uses come from the whole
// assistant messages, which carry their input.
func parse(line []byte, dir string) []step {
	var l outLine
	if len(bytes.TrimSpace(line)) == 0 || json.Unmarshal(line, &l) != nil || l.Parent != nil && *l.Parent != "" {
		return nil
	}
	switch l.Type {
	case "system":
		if l.Subtype == "init" && l.SessionID != "" {
			return []step{{kind: stepSession, text: l.SessionID}}
		}
	case "stream_event":
		switch {
		case l.Event == nil:
		case l.Event.Type == "content_block_start" && l.Event.ContentBlock.Type == "text":
			return []step{{kind: stepBlock}}
		case l.Event.Type == "content_block_delta" && l.Event.Delta.Type == "text_delta":
			return []step{{kind: stepText, text: l.Event.Delta.Text}}
		}
	case "assistant":
		var m assistantMessage
		_ = json.Unmarshal(l.Message, &m)
		var steps []step
		for _, c := range m.Content {
			if c.Type == "tool_use" {
				steps = append(steps, step{kind: stepTool, tool: Tool{Name: c.Name, Detail: detail(c.Name, c.Input, dir)}})
			}
		}
		return steps
	case "result":
		var steps []step
		if l.SessionID != "" {
			steps = append(steps, step{kind: stepSession, text: l.SessionID})
		}
		s := step{kind: stepResult, failed: l.IsError || l.Subtype != "success"}
		_ = json.Unmarshal(l.Result, &s.text)
		if s.failed && s.text == "" {
			var errs []string
			_ = json.Unmarshal(l.Errors, &errs)
			s.text = strings.Join(errs, "; ")
			if s.text == "" {
				s.text = "Claude Code failed: " + l.Subtype
			}
		}
		return append(steps, s)
	}
	return nil
}

// maxDetail is the most runes of a tool use's detail.
const maxDetail = 160

// detail is what a tool use works on: a file, a pattern or a command, on one
// line.
func detail(name string, input json.RawMessage, dir string) string {
	var in struct {
		FilePath string `json:"file_path"`
		Pattern  string `json:"pattern"`
		Path     string `json:"path"`
		Command  string `json:"command"`
	}
	_ = json.Unmarshal(input, &in)
	var d string
	switch name {
	case "Read":
		d = rel(dir, in.FilePath)
	case "Grep", "Glob":
		d = in.Pattern
		if in.Path != "" {
			d += " in " + rel(dir, in.Path)
		}
	case "Bash":
		d = in.Command
	}
	d = strings.Join(strings.Fields(d), " ")
	if r := []rune(d); len(r) > maxDetail {
		d = string(r[:maxDetail-1]) + "…"
	}
	return d
}

// rel is path relative to dir, when it is inside it.
func rel(dir, path string) string {
	if r, err := filepath.Rel(dir, path); err == nil && filepath.IsAbs(path) && r != ".." && !strings.HasPrefix(r, "../") {
		return r
	}
	return path
}

// tail writes a run's error output to the core's log, a line at a time, each
// cut to maxLine, and keeps the last line.
type tail struct {
	prefix string
	mu     sync.Mutex
	buf    []byte
	line   string
}

const maxLine = 500

func (t *tail) Write(b []byte) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.buf = append(t.buf, b...)
	for {
		i := bytes.IndexByte(t.buf, '\n')
		if i < 0 {
			break
		}
		t.print(t.buf[:i])
		t.buf = t.buf[i+1:]
	}
	if len(t.buf) > maxLine {
		t.print(t.buf)
		t.buf = t.buf[:0]
	}
	return len(b), nil
}

func (t *tail) print(line []byte) {
	s := strings.TrimSpace(string(line))
	if s == "" {
		return
	}
	if r := []rune(s); len(r) > maxLine {
		s = string(r[:maxLine])
	}
	t.line = s
	log.Printf("%s%s", t.prefix, s)
}

// last is the last line, with what came after it unended.
func (t *tail) last() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	if rest := strings.TrimSpace(string(t.buf)); rest != "" {
		return rest
	}
	return t.line
}

// Package transcript reads what an agent's session said and was told, from
// the transcript that the agent itself keeps of its conversation: a fullscreen
// agent leaves no scrollback in its terminal. It finds a transcript by the
// agent's own session id, below the folders that the agent's environment
// names, so no caller can give it a path.
//
// A transcript can hold private text. The package only reads it: it keeps no
// copy or index, on the disk or in memory, and puts none of its text in an
// error.
package transcript

import (
	"bufio"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/shellenv"
)

// ErrNone means that a session has no transcript: it is no agent's, or nothing
// was said in it yet.
var ErrNone = errors.New("the session has no transcript yet")

// Who says a turn.
type Who string

const (
	You   Who = "you" // what the agent was told
	Agent Who = "agent"
)

// Turn is one thing said in a conversation, with the tools that the agent used
// after it. One of the agent's has no text when it began with a tool.
type Turn struct {
	Who   Who       `json:"who"`
	Text  string    `json:"text"`
	Tools []Tool    `json:"tools,omitempty"`
	At    time.Time `json:"at,omitzero"` // none when the transcript does not say
}

// Tool is one use of a tool.
type Tool struct {
	Name string `json:"name"` // as the agent names it
	// Detail is what it works on, on one line: a command, a file, a pattern.
	Detail string `json:"detail,omitempty"`
}

// readsAtOnce is how many transcripts are read at one time, whatever the
// number of the searches: the sessions of the core need the processors too.
const readsAtOnce = 4

// maxLine is the longest line that is read, in bytes; a longer one is skipped.
const maxLine = 32 << 20

// Store reads the transcripts of the agents that run in one environment.
type Store struct {
	formats map[session.Kind]format
	gate    chan struct{}
}

// format is how one kind of agent keeps its transcripts.
type format interface {
	// files are the files that may be the transcript of the agent's session
	// id, which holds no slash.
	files(id string) []string
	// mayTell says from a line's bytes alone whether it can tell something. The
	// results of the tools are most of a transcript, and to leave them out
	// before the JSON is parsed makes the read five times as fast. A line of
	// another shape than the known one is parsed.
	mayTell(line []byte) bool
	// take adds what a line tells. One that it does not know, or that is
	// broken, tells nothing.
	take(c *conversation, line []byte)
}

// New gives the transcripts of the agents that run with environ.
func New(environ []string) *Store {
	home := shellenv.Get(environ, "HOME")
	piDir := cmp.Or(expand(shellenv.Get(environ, "PI_CODING_AGENT_DIR"), home), filepath.Join(home, ".pi", "agent"))
	return &Store{
		formats: map[session.Kind]format{
			session.KindClaude: claude{projects: filepath.Join(cmp.Or(shellenv.Get(environ, "CLAUDE_CONFIG_DIR"), filepath.Join(home, ".claude")), "projects")},
			session.KindPi:     pi{sessions: filepath.Join(piDir, "sessions"), own: expand(shellenv.Get(environ, "PI_CODING_AGENT_SESSION_DIR"), home)},
		},
		gate: make(chan struct{}, readsAtOnce),
	}
}

// openWritten opens a regular file and tells when it was written last.
func openWritten(path string) (*os.File, time.Time, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, time.Time{}, err
	}
	st, err := file.Stat()
	if err == nil && !st.Mode().IsRegular() {
		err = fmt.Errorf("%s is no regular file", filepath.Base(path))
	}
	if err != nil {
		_ = file.Close()
		return nil, time.Time{}, err
	}
	return file, st.ModTime(), nil
}

// expand is a path whose "~" is the home folder.
func expand(path, home string) string {
	if path == "~" || strings.HasPrefix(path, "~/") {
		return home + path[1:]
	}
	return path
}

// Read gives the turns of the conversation that an agent of a kind keeps under
// its own session id; ErrNone when there is none.
func (s *Store) Read(ctx context.Context, kind session.Kind, id string) ([]Turn, error) {
	c, err := s.read(ctx, kind, id, 0)
	return c.turns, err
}

// End is how a conversation goes on until now.
type End struct {
	Turns []Turn // the last ones, the first of them perhaps without its beginning
	// Recap is what the agent itself wrote last to sum the conversation up for
	// the Operator; "" for none. IsOld says that more was said after it.
	Recap string
	IsOld bool
}

// endBytes is how much of a transcript its End is read from. A tool's result can
// take megabytes, and the last words stand before it.
const endBytes = 4 << 20

// End gives the end of a conversation without the time that a read of all of it
// takes: days of work are a hundred megabytes. ErrNone when there is none.
func (s *Store) End(ctx context.Context, kind session.Kind, id string) (End, error) {
	c, err := s.read(ctx, kind, id, endBytes)
	return End{Turns: c.turns, Recap: c.recap, IsOld: c.recap != "" && len(c.turns) > c.summed}, err
}

// read reads a transcript, or its last bytes when last is not 0. The line that
// this cuts is broken, so it tells nothing.
func (s *Store) read(ctx context.Context, kind session.Kind, id string, last int64) (conversation, error) {
	f, ok := s.formats[kind]
	if !ok || !isID(id) {
		return conversation{}, ErrNone
	}
	path := newest(f.files(id))
	if path == "" {
		return conversation{}, ErrNone
	}
	select {
	case s.gate <- struct{}{}:
		defer func() { <-s.gate }()
	case <-ctx.Done():
		return conversation{}, ctx.Err()
	}
	file, err := os.Open(path)
	if err != nil {
		return conversation{}, err
	}
	defer file.Close()
	if last > 0 {
		if st, err := file.Stat(); err != nil {
			return conversation{}, err
		} else if _, err := file.Seek(max(0, st.Size()-last), io.SeekStart); err != nil {
			return conversation{}, err
		}
	}
	c := conversation{turns: []Turn{}}
	err = eachLine(ctx, file, func(line []byte) {
		if f.mayTell(line) {
			f.take(&c, line)
		}
	})
	return c, err
}

func (s *Store) Has(kind session.Kind, id string) bool {
	f, ok := s.formats[kind]
	return ok && isID(id) && newest(f.files(id)) != ""
}

// isID says whether an agent's session id can name a file: the id comes from
// the agent's report, so one with a slash or a dot could lead elsewhere.
func isID(id string) bool {
	return id != "" && len(id) <= 128 && strings.Trim(id, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_") == ""
}

// newest is the regular file of paths that was written last; "" for none.
func newest(paths []string) string {
	var last string
	var at time.Time
	for _, p := range paths {
		if st, err := os.Stat(p); err == nil && st.Mode().IsRegular() && (last == "" || st.ModTime().After(at)) {
			last, at = p, st.ModTime()
		}
	}
	return last
}

// folders are the folders in dir.
func folders(dir string) []string {
	entries, _ := os.ReadDir(dir) // a folder that is not there has none
	var out []string
	for _, e := range entries {
		if e.IsDir() {
			out = append(out, filepath.Join(dir, e.Name()))
		}
	}
	return out
}

// eachLine calls do with each line of r that is not longer than maxLine; the
// line is valid only during the call.
func eachLine(ctx context.Context, r io.Reader, do func(line []byte)) error {
	in := bufio.NewReaderSize(r, 1<<20)
	var long []byte // the start of a line that does not fit in the buffer
	tooLong := false
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		part, err := in.ReadSlice('\n')
		full := errors.Is(err, bufio.ErrBufferFull)
		if err != nil && !full && !errors.Is(err, io.EOF) {
			return err
		}
		tooLong = tooLong || len(long)+len(part) > maxLine
		switch {
		case tooLong:
		case full:
			long = append(long, part...)
		case len(long) > 0:
			do(append(long, part...))
		case len(part) > 0:
			do(part)
		}
		if full {
			continue
		}
		if err != nil {
			return nil
		}
		long, tooLong = long[:0], false
	}
}

// conversation gathers the turns of a transcript.
type conversation struct {
	turns  []Turn
	recap  string // the last one
	summed int    // how many turns there were then
	dir    string // where the agent runs, to which a tool's path is relative
}

func (c *conversation) say(who Who, text string, at time.Time) {
	if strings.TrimSpace(text) != "" {
		c.turns = append(c.turns, Turn{Who: who, Text: text, At: at})
	}
}

func (c *conversation) use(t Tool, at time.Time) {
	if n := len(c.turns); n == 0 || c.turns[n-1].Who != Agent {
		c.turns = append(c.turns, Turn{Who: Agent, At: at})
	}
	last := &c.turns[len(c.turns)-1]
	last.Tools = append(last.Tools, t)
}

// block is a part of a message, of either agent.
type block struct {
	Type      string          `json:"type"`
	Text      string          `json:"text"`
	Name      string          `json:"name"`
	Input     json.RawMessage `json:"input"`     // of Claude Code's tool_use
	Arguments json.RawMessage `json:"arguments"` // of pi's toolCall
}

// blocks are the parts of a message's content, which may also be one text.
func blocks(content json.RawMessage) []block {
	var text string
	if json.Unmarshal(content, &text) == nil {
		return []block{{Type: "text", Text: text}}
	}
	var parts []json.RawMessage
	_ = json.Unmarshal(content, &parts)
	out := make([]block, 0, len(parts))
	for _, p := range parts {
		var b block
		if json.Unmarshal(p, &b) == nil {
			out = append(out, b)
		}
	}
	return out
}

// answered adds what the agent said and the tools it used.
func (c *conversation) answered(content json.RawMessage, at time.Time) {
	for _, b := range blocks(content) {
		switch b.Type {
		case "text":
			c.say(Agent, b.Text, at)
		case "tool_use":
			c.use(Tool{Name: b.Name, Detail: detail(b.Input, c.dir)}, at)
		case "toolCall":
			c.use(Tool{Name: b.Name, Detail: detail(b.Arguments, c.dir)}, at)
		}
	}
}

// moment is the time of an entry; none for one that cannot be read.
func moment(s string) time.Time {
	at, _ := time.Parse(time.RFC3339, s)
	return at
}

// maxDetail is the most characters of a tool's detail.
const maxDetail = 160

// detail is what a tool works on, from its input: a path is relative to dir
// when it is inside it.
func detail(input json.RawMessage, dir string) string {
	var in struct {
		Command     string `json:"command"`
		File        string `json:"file_path"`
		Notebook    string `json:"notebook_path"`
		Pattern     string `json:"pattern"`
		Path        string `json:"path"`
		URL         string `json:"url"`
		Query       string `json:"query"`
		Description string `json:"description"`
	}
	_ = json.Unmarshal(input, &in)
	d := cmp.Or(in.Command, in.File, in.Notebook, in.Pattern, in.Path, in.URL, in.Query, in.Description)
	if dir != "" {
		d = strings.TrimPrefix(d, strings.TrimSuffix(dir, "/")+"/")
	}
	d = oneLine(d)
	if r := []rune(d); len(r) > maxDetail {
		d = string(r[:maxDetail-1]) + "…"
	}
	return d
}

// oneLine is a text with each run of white space as one space.
func oneLine(s string) string { return strings.Join(strings.Fields(s), " ") }

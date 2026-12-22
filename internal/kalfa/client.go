// Package kalfa reads Tasks, Plans, deferred items and the Agent registry from
// kalfa through its command line. booster does not read kalfa's files.
package kalfa

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/shellenv"
)

// ErrNotInstalled means the PATH has no kalfa.
var ErrNotInstalled = errors.New("kalfa is not installed")

// Client runs kalfa. Its methods may run side by side.
type Client struct {
	Command string        // the program; "kalfa" when empty
	Env     []string      // its environment; nil is the process's own
	Timeout time.Duration // bounds one run; 10 s when zero

	names      learnt // whether it knows only the older names
	folderless learnt // whether it lists no Notes with the places of folders
}

func (c *Client) command() string {
	if c.Command == "" {
		return "kalfa"
	}
	return c.Command
}

const defaultTimeout = 10 * time.Second

// Tasks are the Tasks of the repository around dir, the closed ones too.
func (c *Client) Tasks(ctx context.Context, dir string) ([]Task, error) {
	var doc struct {
		Tasks []Task `json:"tasks"`
	}
	err := c.run(ctx, dir, &doc, "planner", "task", "list")
	return doc.Tasks, err
}

// Closing are the closing parts of the Task id of the repository around dir, as
// its agent wrote them; none of a Task that is open.
func (c *Client) Closing(ctx context.Context, dir, id string) ([]Part, error) {
	var doc struct {
		Task struct {
			Close []Part `json:"close"`
		} `json:"task"`
	}
	err := c.run(ctx, dir, &doc, "planner", "task", "show", "--task", id)
	return doc.Task.Close, err
}

// Plans are the Plans of the repository around dir, the finished ones too, and
// the faults kalfa found on Plan pages it left out.
func (c *Client) Plans(ctx context.Context, dir string) (plans []Plan, problems []string, err error) {
	var doc struct {
		Plans    []Plan   `json:"plans"`
		Problems []string `json:"problems"`
	}
	err = c.run(ctx, dir, &doc, "planner", "plan", "list", "--all")
	return doc.Plans, doc.Problems, err
}

// Deferred are the open deferred items of one layer as dir sees it, and the
// faults kalfa found in items it left out.
func (c *Client) Deferred(ctx context.Context, dir string, layer Layer) (items []Deferred, problems []string, err error) {
	var doc struct {
		Items    []Deferred `json:"items"`
		Problems []string   `json:"problems"`
	}
	err = c.run(ctx, dir, &doc, "defer", "list", "--layer", string(layer))
	return doc.Items, doc.Problems, err
}

// Agents are the Agents of kalfa's registry, which is the same from every
// folder, and the faults kalfa found in it.
func (c *Client) Agents(ctx context.Context, dir string) (agents []Agent, problems []string, err error) {
	var doc struct {
		Agents   []Agent  `json:"agents"`
		Problems []string `json:"problems"`
	}
	err = c.run(ctx, dir, &doc, "agents", "list")
	for i, a := range doc.Agents {
		// nil is a document without the key; an Agent that owns none has an
		// empty list.
		if a.Repositories == nil {
			doc.Agents[i].Repositories = storeOnly(a)
		}
	}
	return doc.Agents, doc.Problems, err
}

// storeOnly are the repositories of an Agent that has only its Store: none
// when it has no Store yet.
func storeOnly(a Agent) []string {
	if a.Store == "" {
		return []string{}
	}
	return []string{a.Store}
}

// Requests are the request threads between the Agents, the finished ones too,
// which are the same from every folder, and the faults kalfa found in thread
// files.
func (c *Client) Requests(ctx context.Context, dir string) (requests []Request, problems []string, err error) {
	var doc struct {
		Requests []Request `json:"requests"`
		Problems []string  `json:"problems"`
	}
	err = c.run(ctx, dir, &doc, "agents", "request", "list", "--all")
	if isOff(err, "agents") {
		return nil, nil, nil
	}
	for i, r := range doc.Requests {
		if r.Waits == WaitsOperator {
			doc.Requests[i].Release = c.Spell("agents request release " + r.ID)
		}
	}
	return doc.Requests, doc.Problems, err
}

// Nudge has kalfa nudge again each Agent that has not taken its request for
// a while, through the session host (booster on the PATH); out is what kalfa
// says it reached.
func (c *Client) Nudge(ctx context.Context, dir string) (out string, err error) {
	stdout, err := c.exec(ctx, dir, nil, "agents", "request", "nudge")
	if isOff(err, "agents") {
		return "", nil
	}
	return strings.TrimSpace(string(stdout)), err
}

// Notes are the places for the notes of the project in each folder, in their
// order, and what the Operator should know of them. Every folder has one, also one
// that is gone or in no repository; nothing needs to be there yet.
func (c *Client) Notes(ctx context.Context, folders ...string) (places []NotesPlace, problems []string, err error) {
	places, problems, err = c.notes(ctx, folders...)
	if err == nil && len(places) != len(folders) {
		err = fmt.Errorf("kalfa notes named %d places for %d folders", len(places), len(folders))
	}
	return places, problems, err
}

// AllNotes are the places that hold notes now, also those of a project with no
// checkout here.
func (c *Client) AllNotes(ctx context.Context) (places []NotesPlace, problems []string, err error) {
	return c.notes(ctx, "--all")
}

// notes runs in no repository: a run in a project that other machines have is
// refused the places of those that stay here.
func (c *Client) notes(ctx context.Context, args ...string) ([]NotesPlace, []string, error) {
	var doc struct {
		Places   []NotesPlace `json:"places"`
		Problems []string     `json:"problems"`
	}
	if err := c.run(ctx, "/", &doc, append([]string{"notes"}, args...)...); err != nil {
		return nil, nil, err
	}
	for _, p := range doc.Places {
		if !filepath.IsAbs(p.Dir) {
			return nil, nil, fmt.Errorf("kalfa notes named %q, which is no whole path", p.Dir)
		}
	}
	return doc.Places, doc.Problems, nil
}

// run runs `kalfa <args> --json` in dir and reads its document into doc.
func (c *Client) run(ctx context.Context, dir string, doc any, args ...string) error {
	stdout, err := c.exec(ctx, dir, nil, append(args, "--json")...)
	if err != nil {
		return err
	}
	return read(stdout, doc, strings.Join(args, " "))
}

// read reads the document that `kalfa <what>` printed into doc.
func read(stdout []byte, doc any, what string) error {
	var head struct {
		Schema int `json:"schema"`
	}
	if err := json.Unmarshal(stdout, &head); err != nil {
		return fmt.Errorf("kalfa %s printed no JSON document: %w", what, err)
	}
	if head.Schema != schemaFirst && head.Schema != schemaStoreOnly {
		return fmt.Errorf("kalfa %s printed schema %d, this booster reads schema %d and %d", what, head.Schema, schemaFirst, schemaStoreOnly)
	}
	if err := json.Unmarshal(stdout, doc); err != nil {
		return fmt.Errorf("kalfa %s: %w", what, err)
	}
	return nil
}

// exitError is a run that ended with another code than 0.
type exitError struct {
	code   int
	stdout []byte
	says   string // why, in one line
	what   string // the command
}

func isOff(err error, module string) bool {
	var ended *exitError
	return errors.As(err, &ended) && strings.Contains(ended.says, "the Module "+module+" is off")
}

func (e *exitError) Error() string { return fmt.Sprintf("kalfa %s: %s", e.what, e.says) }

// runAs runs `kalfa <args>` in dir and returns what it printed.
func (c *Client) runAs(ctx context.Context, dir string, stdin []byte, args ...string) ([]byte, error) {
	return c.runFor(ctx, defaultTimeout, dir, stdin, args...)
}

func (c *Client) runFor(ctx context.Context, limit time.Duration, dir string, stdin []byte, args ...string) ([]byte, error) {
	command, timeout := c.command(), cmp.Or(c.Timeout, limit)
	// With no folder, exec would name the program as the missing file.
	if _, err := os.Stat(dir); err != nil {
		return nil, err
	}
	within := timeout
	if end, ok := ctx.Deadline(); ok { // the caller may wait for less
		within = min(timeout, time.Until(end).Round(time.Second))
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, command, args...)
	cmd.Dir, cmd.Env = dir, shellenv.Current(c.Env)
	if stdin != nil {
		cmd.Stdin = bytes.NewReader(stdin)
	}
	// kalfa runs git; on a timeout the whole group ends.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = time.Second
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	err := cmd.Run()
	// A fault stands in the window, where the folders that were asked for only fill it.
	what := strings.Join(slices.DeleteFunc(slices.Clone(args), func(a string) bool {
		return a == "--json" || filepath.IsAbs(a) || strings.HasPrefix(a, folderOption+"=")
	}), " ")
	switch {
	case errors.Is(err, exec.ErrNotFound):
		return nil, ErrNotInstalled
	case errors.Is(ctx.Err(), context.DeadlineExceeded):
		return nil, fmt.Errorf("kalfa %s did not answer within %s", what, within)
	case err != nil && isUnknown(stderr.String()):
		return nil, fmt.Errorf("kalfa %s: %w", what, errUnknown)
	case err != nil:
		return nil, &exitError{code: cmd.ProcessState.ExitCode(), stdout: stdout.Bytes(), says: reason(err, stderr.String()), what: what}
	}
	return stdout.Bytes(), nil
}

// nodeError is the line in which Node names the error that ended a program.
var nodeError = regexp.MustCompile(`(?m)^([A-Z]\w*)?Error: .*$`)

// itsName is how a line of kalfa begins: with the command that says it.
var itsName = regexp.MustCompile(`^kalfa( [a-z-]+)*: `)

// reason is why a run of `kalfa <command> …` failed, in one line: the first
// line kalfa wrote to stderr (its usage may follow), or Node's error line,
// which comes after a piece of source code.
func reason(err error, stderr string) string {
	if line := nodeError.FindString(stderr); line != "" {
		if strings.HasPrefix(line, "SyntaxError") {
			line += " (the Node on the PATH may be too old for kalfa)"
		}
		return clip(line, 300)
	}
	first, _, _ := strings.Cut(strings.TrimSpace(stderr), "\n")
	if first == "" {
		return err.Error()
	}
	return clip(itsName.ReplaceAllString(first, ""), 300)
}

func clip(s string, max int) string {
	if r := []rune(s); len(r) > max {
		return string(r[:max-1]) + "…"
	}
	return s
}

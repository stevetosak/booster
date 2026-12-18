package kalfa

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// The names of kalfa's commands. Since its ADR 0007 a command is `kalfa <module>
// <command>`; a kalfa from before that knows only the older names. booster says the
// new ones, and the older ones to a kalfa that does not know them.

// older are the names from before, by the new ones.
var older = map[string][]string{
	"planner task":        {"task"},
	"planner plan":        {"plan"},
	"agents list":         {"agent", "list"},
	"agents request":      {"request"},
	"agents worker":       {"worker"},
	"agents orchestrator": {"orchestrator"},
}

// olderName gives a command as a kalfa from before the new names knows it; one that
// had no other name stays.
func olderName(words []string) []string {
	if len(words) >= 2 {
		if name, ok := older[words[0]+" "+words[1]]; ok {
			return slices.Concat(name, words[2:])
		}
	}
	return words
}

// learnt is one thing that booster found out about the kalfa on the PATH. It is asked
// anew when that is another program, since the Operator can install one while the core
// runs.
type learnt struct {
	mu      sync.Mutex
	program program
	known   bool // whether the rest is known
	is      bool
}

// program tells one build of kalfa from another.
type program struct {
	path string
	size int64
	at   time.Time
}

func programOf(command string) program {
	path, err := exec.LookPath(command)
	if err != nil {
		return program{path: command}
	}
	if real, err := filepath.EvalSymlinks(path); err == nil {
		path = real
	}
	info, err := os.Stat(path)
	if err != nil {
		return program{path: path}
	}
	return program{path: path, size: info.Size(), at: info.ModTime()}
}

func (l *learnt) get(p program) (is, known bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.program != p {
		return false, false
	}
	return l.is, l.known
}

func (l *learnt) set(p program, is bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.program, l.is, l.known = p, is, true
}

// errUnknown says that this kalfa has no such command.
var errUnknown = errors.New("this kalfa does not know the command")

// isUnknown reads in what kalfa wrote to stderr that it does not know a command:
// the words of a kalfa with the new names, and before them those of an older one.
func isUnknown(stderr string) bool {
	first, _, _ := strings.Cut(strings.TrimSpace(stderr), "\n")
	return strings.HasPrefix(first, "kalfa") &&
		(strings.Contains(first, "there is no command '") || strings.Contains(first, "there is no Module '") || strings.Contains(first, ": unknown command '"))
}

// exec runs a command, by the name that this kalfa knows it by.
func (c *Client) exec(ctx context.Context, dir string, stdin []byte, args ...string) ([]byte, error) {
	before := olderName(args)
	if slices.Equal(before, args) { // it has one name
		return c.runAs(ctx, dir, stdin, args...)
	}
	p := programOf(c.command())
	if isOld, known := c.names.get(p); known && isOld {
		return c.runAs(ctx, dir, stdin, before...)
	}
	out, err := c.runAs(ctx, dir, stdin, args...)
	switch {
	case !errors.Is(err, errUnknown):
		if err == nil {
			c.names.set(p, false)
		}
		return out, err
	}
	out, err = c.runAs(ctx, dir, stdin, before...)
	if !errors.Is(err, errUnknown) && !errors.Is(err, ErrNotInstalled) {
		c.names.set(p, true)
	}
	return out, err
}

// Spell gives a command, such as "agents worker", as a person or an agent types it
// for the kalfa that is installed here. With none the new name stands.
func (c *Client) Spell(command string) string {
	words := strings.Fields(command)
	p := programOf(c.command())
	isOld, known := c.names.get(p)
	if !known {
		_, err := c.runAs(context.Background(), string(filepath.Separator), nil, "planner", "--help")
		isOld = errors.Is(err, errUnknown)
		if err == nil || isOld {
			c.names.set(p, isOld)
		}
	}
	if isOld {
		words = olderName(words)
	}
	return "kalfa " + strings.Join(words, " ")
}

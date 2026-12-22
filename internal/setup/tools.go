package setup

import (
	"bytes"
	"context"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/shellenv"
)

type Tool struct {
	ID      string `json:"id"`
	Found   bool   `json:"found"`
	Version string `json:"version,omitempty"`
	// Fault says why a program that is there does not run.
	Fault string `json:"fault,omitempty"`
	// OffPath says that the program is in ~/.local/bin, where installers put it,
	// and that the PATH does not have that folder. Get then adds it.
	OffPath bool `json:"offPath,omitempty"`
	// Needed says that no agent session can start without it.
	Needed bool `json:"needed"`
	Get    *Get `json:"get,omitempty"`
}

// Get is how a missing tool comes to this system. booster runs none of it.
type Get struct {
	Command string `json:"command,omitempty"`
	URL     string `json:"url"`
}

const (
	toolGit    = "git"
	toolClaude = "claude"
	toolKalfa  = "kalfa"
	toolRg     = "rg"
	toolGh     = "gh"
	toolPi     = "pi"
)

var toolIDs = []string{toolGit, toolClaude, toolKalfa, toolRg, toolGh, toolPi}

func toolsSuffice(tools []Tool) bool {
	return !slices.ContainsFunc(tools, func(t Tool) bool { return t.Needed && !t.Found })
}

const versionLimit = 5 * time.Second

// Tools looks the programs up on the PATH that the sessions get.
type Tools struct {
	environ []string
	renew   func()
	getOf   func(id string) *Get

	mu       sync.Mutex
	versions map[build]string
}

type build struct {
	path string
	size int64
	at   time.Time
}

// NewTools looks with the environment of the core's children. renew brings that
// PATH up to date with the login shell's.
func NewTools(environ []string, renew func()) *Tools {
	return &Tools{environ: environ, renew: renew, getOf: getHere, versions: map[build]string{}}
}

func (t *Tools) Look(ctx context.Context, renew bool) []Tool {
	tools := t.look(ctx)
	if renew && t.renew != nil && slices.ContainsFunc(tools, func(t Tool) bool { return !t.Found }) {
		before := os.Getenv("PATH")
		t.renew()
		if os.Getenv("PATH") != before {
			tools = t.look(ctx)
		}
	}
	return tools
}

// Harnesses looks up the programs of the agents alone.
func (t *Tools) Harnesses(ctx context.Context, renew bool) []Tool {
	if renew && t.renew != nil {
		t.renew()
	}
	return []Tool{t.tool(ctx, toolClaude), t.tool(ctx, toolPi)}
}

func (t *Tools) look(ctx context.Context) []Tool {
	tools := make([]Tool, len(toolIDs))
	var all sync.WaitGroup
	for i, id := range toolIDs {
		all.Go(func() { tools[i] = t.tool(ctx, id) })
	}
	all.Wait()
	found := func(id string) bool {
		return slices.ContainsFunc(tools, func(t Tool) bool { return t.ID == id && t.Found })
	}
	for i := range tools {
		switch tools[i].ID {
		case toolGit:
			tools[i].Needed = true
		case toolClaude:
			tools[i].Needed = found(toolClaude) || !found(toolPi)
		}
	}
	return tools
}

func (t *Tools) tool(ctx context.Context, id string) Tool {
	missing := Tool{ID: id, Get: t.getOf(id)}
	path, err := exec.LookPath(id)
	if err != nil && t.isOffPath(id) {
		return Tool{ID: id, OffPath: true, Get: &Get{Command: addsLocalBin(runtime.GOOS, shellenv.Get(t.environ, "SHELL")), URL: pages[id]}}
	}
	if err != nil || isAppleStub(path) {
		return missing
	}
	version, err := t.version(ctx, path)
	if err != nil {
		missing.Fault = err.Error()
		return missing
	}
	return Tool{ID: id, Found: true, Version: version}
}

func (t *Tools) isOffPath(id string) bool {
	home := shellenv.Get(t.environ, "HOME")
	if home == "" {
		return false
	}
	_, err := exec.LookPath(filepath.Join(home, ".local", "bin", id))
	return err == nil
}

// isAppleStub tells the git that macOS ships from a real one: without the command
// line tools it only opens a dialog that offers to install them.
func isAppleStub(path string) bool {
	return runtime.GOOS == "darwin" && path == "/usr/bin/git" && exec.Command("/usr/bin/xcode-select", "-p").Run() != nil
}

var versionNumber = regexp.MustCompile(`\d+(\.\d+)+[\w.-]*`)

func (t *Tools) version(ctx context.Context, path string) (string, error) {
	b := buildOf(path)
	t.mu.Lock()
	known, ok := t.versions[b]
	t.mu.Unlock()
	if ok {
		return known, nil
	}
	out, err := t.run(ctx, path)
	if err != nil {
		return "", err
	}
	version := versionNumber.FindString(out)
	t.mu.Lock()
	t.versions[b] = version
	t.mu.Unlock()
	return version, nil
}

func (t *Tools) run(ctx context.Context, path string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, versionLimit)
	defer cancel()
	cmd := exec.CommandContext(ctx, path, "--version")
	cmd.Dir = os.TempDir()
	cmd.Env = shellenv.Current(t.environ)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = time.Second
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		log.Printf("setup: %s --version: %v: %s", path, err, bytes.TrimSpace(stderr.Bytes()))
		return "", &faultError{path: path, slow: ctx.Err() != nil, says: firstLine(stderr.String())}
	}
	return stdout.String() + stderr.String(), nil
}

type faultError struct {
	path string
	slow bool
	says string
}

func (e *faultError) Error() string {
	switch {
	case e.slow:
		return e.path + " did not answer within " + versionLimit.String()
	case e.says != "":
		return e.path + " does not run: " + e.says
	default:
		return e.path + " does not run"
	}
}

const faultLength = 200

func firstLine(s string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(s), "\n")
	if r := []rune(line); len(r) > faultLength {
		return string(r[:faultLength-1]) + "…"
	}
	return line
}

func buildOf(path string) build {
	if real, err := filepath.EvalSymlinks(path); err == nil {
		path = real
	}
	info, err := os.Stat(path)
	if err != nil {
		return build{path: path}
	}
	return build{path: path, size: info.Size(), at: info.ModTime()}
}

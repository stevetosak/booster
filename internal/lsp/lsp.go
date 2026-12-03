// Package lsp starts the code room's language servers and relays their
// messages. The core reads no message: it takes each whole message from a
// server's output and gives it to the page, and frames each message from the
// page for the server's input. A server runs in a checkout, one per
// connection, and ends with it.
package lsp

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/shellenv"
)

// Language is a language whose server the core starts.
type Language struct {
	Name string `json:"name"`
	// LanguageIDs are the editor's languages that the server takes.
	LanguageIDs []string `json:"languageIds"`
	// Install is the command that installs the server.
	Install string `json:"install"`
	// Command is the server's program; the page names the server by it.
	Command string   `json:"server"`
	Args    []string `json:"-"`
	// Markers are files that show that a checkout uses the language.
	Markers []string `json:"-"`
	// GoTool is set for a server that go install puts in GOBIN, which is
	// often not on PATH.
	GoTool bool `json:"-"`
	// Options are the server's initializationOptions, which the page's
	// client sends.
	Options map[string]any `json:"initializationOptions,omitempty"`
}

// Languages is the table of languages.
func Languages() []Language {
	return []Language{
		{
			Name: "go", LanguageIDs: []string{"go"},
			Command: "gopls", GoTool: true,
			Markers: []string{"go.mod", "go.work"},
			Install: "go install golang.org/x/tools/gopls@latest",
			// gopls learns of a change on disk from the client by default,
			// and the page watches only the folders it shows; with this
			// (experimental since v0.22) it watches the module itself.
			// tsserver watches its files by default. Search Everywhere's
			// Symbols are the checkout's own, not those of every dependency.
			Options: map[string]any{"fileWatcher": "fsnotify", "symbolScope": "workspace"},
		},
		{
			Name: "typescript", LanguageIDs: []string{"typescript", "typescriptreact", "javascript", "javascriptreact"},
			Command: "typescript-language-server", Args: []string{"--stdio"},
			Markers: []string{"tsconfig.json", "jsconfig.json", "package.json"},
			Install: "npm install -g typescript-language-server typescript",
		},
	}
}

// ErrUnknown means the table has no such language.
var ErrUnknown = errors.New("no such language")

// ErrNotInstalled means the language's server is not found.
var ErrNotInstalled = errors.New("not installed")

// Status is a language of a checkout and whether its server is found.
type Status struct {
	Language
	Installed bool `json:"installed"`
}

// markerDepth is how deep under a checkout's top the markers are looked for:
// a Project often keeps its page in a folder of its own.
const markerDepth = 2

// skipped are folders that hold no marker of the checkout's own.
var skipped = []string{"node_modules", "vendor", "testdata"}

// detect returns the languages whose markers are in dir or in its folders,
// and whether each server is found in env.
func detect(languages []Language, dir string, env []string) ([]Status, error) {
	found := map[string]bool{}
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if p == dir {
				return err
			}
			return nil // an unreadable folder holds no marker we can use
		}
		if d.IsDir() {
			rel, _ := filepath.Rel(dir, p)
			depth := strings.Count(rel, string(filepath.Separator)) + 1
			if p != dir && (strings.HasPrefix(d.Name(), ".") || slices.Contains(skipped, d.Name()) || depth > markerDepth) {
				return filepath.SkipDir
			}
			return nil
		}
		for _, l := range languages {
			if slices.Contains(l.Markers, d.Name()) {
				found[l.Name] = true
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	var out []Status
	for _, l := range languages {
		if found[l.Name] {
			_, err := l.find(env)
			out = append(out, Status{Language: l, Installed: err == nil})
		}
	}
	return out, nil
}

// find returns the server's program: on env's PATH, or for a Go tool in the
// folder go install puts it in.
func (l Language) find(env []string) (string, error) {
	if p, ok := lookPath(l.Command, shellenv.Get(env, "PATH")); ok {
		return p, nil
	}
	if l.GoTool {
		if bin := goBin(env); bin != "" {
			if p, ok := lookPath(l.Command, bin); ok {
				return p, nil
			}
		}
	}
	return "", fmt.Errorf("%s is %w: %s", l.Command, ErrNotInstalled, l.Install)
}

// lookPath finds an executable file in the folders of path.
func lookPath(name, path string) (string, bool) {
	for _, dir := range filepath.SplitList(path) {
		if dir == "" {
			continue
		}
		p := filepath.Join(dir, name)
		if fi, err := os.Stat(p); err == nil && fi.Mode().IsRegular() && fi.Mode()&0o111 != 0 {
			return p, true
		}
	}
	return "", false
}

// goBin is the folder go install writes to: GOBIN, else GOPATH's first
// folder's bin. go env gives both, from go env -w too.
func goBin(env []string) string {
	gocmd, ok := lookPath("go", shellenv.Get(env, "PATH"))
	if !ok {
		return ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, gocmd, "env", "GOBIN", "GOPATH")
	cmd.Env = env
	out, err := cmd.Output()
	if err != nil {
		return ""
	}
	// One line per variable; an unset GOBIN is an empty line.
	lines := strings.Split(string(out), "\n")
	if len(lines) < 2 {
		return ""
	}
	if gobin := strings.TrimSpace(lines[0]); gobin != "" {
		return gobin
	}
	if paths := filepath.SplitList(strings.TrimSpace(lines[1])); len(paths) > 0 && paths[0] != "" {
		return filepath.Join(paths[0], "bin")
	}
	return ""
}

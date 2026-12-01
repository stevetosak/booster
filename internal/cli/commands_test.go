package cli

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/stevetosak/booster/internal/shellenv"
)

func TestChildEnviron(t *testing.T) {
	sh := filepath.Join(t.TempDir(), "shell")
	if err := os.WriteFile(sh, []byte("#!/bin/sh\nexport PATH=\"/opt/node/bin:$PATH\"\neval \"$4\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	const path = "/usr/bin:/bin"
	t.Setenv("PATH", path)
	desktop := []string{"SHELL=" + sh, "PATH=" + path, "HOME=/home/op"}

	terminal := append(slices.Clone(desktop), "TERM=xterm-256color")
	if got := childEnviron(terminal); !slices.Equal(got, terminal) || os.Getenv("PATH") != path {
		t.Errorf("from a terminal: %q, the core's PATH %q; want both as they were", got, os.Getenv("PATH"))
	}
	broken := []string{"SHELL=/nowhere/zsh", "PATH=" + path}
	if got := childEnviron(broken); !slices.Equal(got, broken) || os.Getenv("PATH") != path {
		t.Errorf("a shell that fails: %q, the core's PATH %q; want both as they were", got, os.Getenv("PATH"))
	}
	got := childEnviron(desktop)
	const want = "/opt/node/bin:" + path
	if shellenv.Get(got, "PATH") != want || os.Getenv("PATH") != want || shellenv.Get(got, "HOME") != "/home/op" {
		t.Errorf("from the desktop: %q, the core's PATH %q; want the login shell's", got, os.Getenv("PATH"))
	}
}

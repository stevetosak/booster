package setup

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func program(t *testing.T, dir, name, script string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte("#!/bin/sh\n"+script+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
}

func lookIn(t *testing.T, renew func()) (tools *Tools, bin string) {
	t.Helper()
	bin = t.TempDir()
	t.Setenv("PATH", bin)
	return NewTools([]string{"PATH=" + bin}, renew), bin
}

func byID(t *testing.T, tools []Tool, id string) Tool {
	t.Helper()
	for _, tool := range tools {
		if tool.ID == id {
			return tool
		}
	}
	t.Fatalf("no %s in %+v", id, tools)
	return Tool{}
}

func TestAMissingToolIsFoundOnceItIsThere(t *testing.T) {
	tools, bin := lookIn(t, nil)
	git := byID(t, tools.Look(context.Background(), false), toolGit)
	if git.Found || !git.Needed || git.Get == nil || git.Get.URL == "" {
		t.Fatalf("git with an empty PATH: %+v", git)
	}
	program(t, bin, "git", "echo 'git version 2.50.1 (Apple Git-155)'")
	if git = byID(t, tools.Look(context.Background(), false), toolGit); !git.Found || git.Version != "2.50.1" || git.Get != nil {
		t.Errorf("git once it is there: %+v", git)
	}
	program(t, bin, "git", "echo 'git version 3.0.0, another build'")
	if git = byID(t, tools.Look(context.Background(), false), toolGit); git.Version != "3.0.0" {
		t.Errorf("git after an update: %+v", git)
	}
}

func TestAToolInAFolderThatOnlyTheLoginShellKnows(t *testing.T) {
	fresh := t.TempDir()
	program(t, fresh, "claude", "echo '2.1.354 (Claude Code)'")
	renews := 0
	tools, bin := lookIn(t, func() {
		renews++
		_ = os.Setenv("PATH", os.Getenv("PATH")+":"+fresh)
	})
	if claude := byID(t, tools.Look(context.Background(), false), toolClaude); claude.Found || renews != 0 {
		t.Fatalf("with no renewal: %+v, %d renewals", claude, renews)
	}
	if claude := byID(t, tools.Look(context.Background(), true), toolClaude); !claude.Found || claude.Version != "2.1.354" {
		t.Errorf("after the renewal: %+v", claude)
	}
	for _, id := range toolIDs {
		program(t, bin, id, "echo 1.0")
	}
	renews = 0
	if tools.Look(context.Background(), true); renews != 0 {
		t.Error("the login shell ran with nothing missing")
	}
}

func TestAProgramThatDoesNotRunIsNotFound(t *testing.T) {
	tools, bin := lookIn(t, nil)
	program(t, bin, "kalfa", "echo 'env: node: No such file or directory' >&2; exit 127")
	kalfa := byID(t, tools.Look(context.Background(), false), toolKalfa)
	if kalfa.Found || !strings.HasSuffix(kalfa.Fault, "does not run: env: node: No such file or directory") || kalfa.Get == nil {
		t.Errorf("%+v", kalfa)
	}
	program(t, bin, "kalfa", "echo built from source")
	if kalfa = byID(t, tools.Look(context.Background(), false), toolKalfa); !kalfa.Found || kalfa.Version != "" {
		t.Errorf("one that names no version: %+v", kalfa)
	}
}

func TestOneAgentIsEnough(t *testing.T) {
	tools, bin := lookIn(t, nil)
	program(t, bin, "git", "echo 2.0")
	if found := tools.Look(context.Background(), false); toolsSuffice(found) {
		t.Errorf("git alone is enough: %+v", found)
	}
	program(t, bin, "pi", "echo 1.0.4")
	found := tools.Look(context.Background(), false)
	if !toolsSuffice(found) || byID(t, found, toolClaude).Needed {
		t.Errorf("git and pi: %+v", found)
	}
}

func TestHowAToolComesToASystem(t *testing.T) {
	only := func(name string) func(string) bool { return func(program string) bool { return program == name } }
	for _, c := range []struct{ system, id, has, want string }{
		{"darwin", toolGit, "brew", "xcode-select --install"},
		{"darwin", toolRg, "brew", "brew install ripgrep"},
		{"darwin", toolRg, "", ""},
		{"darwin", toolRg, "apt", ""},
		{"linux", toolGit, "apt", "sudo apt install git"},
		{"linux", toolRg, "pacman", "sudo pacman -S ripgrep"},
		{"linux", toolRg, "", ""},
		{"darwin", toolGh, "brew", "brew install gh"},
		{"linux", toolGh, "apt", "sudo apt install gh"},
		{"linux", toolGh, "pacman", "sudo pacman -S github-cli"},
	} {
		if got := getOn(c.system, c.id, only(c.has)); got.Command != c.want {
			t.Errorf("%s on %s with %q: %q, want %q", c.id, c.system, c.has, got.Command, c.want)
		}
	}
	for _, id := range toolIDs {
		if getOn("linux", id, only("")).URL == "" {
			t.Errorf("%s has no page", id)
		}
	}
}

func TestAToolThatThePathDoesNotReach(t *testing.T) {
	home := t.TempDir()
	local := filepath.Join(home, ".local", "bin")
	if err := os.MkdirAll(local, 0o755); err != nil {
		t.Fatal(err)
	}
	program(t, local, "claude", "echo 2.1.354")
	t.Setenv("PATH", t.TempDir())
	tools := NewTools([]string{"HOME=" + home, "SHELL=/bin/zsh"}, nil)
	claude := byID(t, tools.Look(context.Background(), false), toolClaude)
	if claude.Found || !claude.OffPath || !claude.Needed || !strings.Contains(claude.Get.Command, ">> ~/.zshrc && ") {
		t.Fatalf("in a folder that is not on the PATH: %+v", claude)
	}
	t.Setenv("PATH", local)
	if claude = byID(t, tools.Look(context.Background(), false), toolClaude); !claude.Found || claude.OffPath {
		t.Errorf("once it is: %+v", claude)
	}
}

func TestTheStartUpFileFollowsTheShell(t *testing.T) {
	for _, c := range []struct{ system, shell, want string }{
		{"darwin", "/bin/zsh", "~/.zshrc"},
		{"darwin", "/bin/bash", "~/.bash_profile"},
		{"linux", "/usr/bin/bash", "~/.bashrc"},
		{"linux", "/usr/bin/fish", "~/.local/bin"},
		{"linux", "/usr/bin/nu", ""},
	} {
		if got := addsLocalBin(c.system, c.shell); !strings.Contains(got, c.want) || c.want == "" && got != "" {
			t.Errorf("%s on %s: %q, want %q in it", c.shell, c.system, got, c.want)
		}
	}
}

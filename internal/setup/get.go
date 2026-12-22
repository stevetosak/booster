package setup

import (
	"os/exec"
	"path/filepath"
	"runtime"
)

var pages = map[string]string{
	toolGit:    "https://git-scm.com/downloads",
	toolClaude: "https://code.claude.com/docs/en/setup",
	toolKalfa:  "https://github.com/stevetosak/kalfa",
	toolRg:     "https://github.com/BurntSushi/ripgrep#installation",
	toolPi:     "https://www.npmjs.com/package/@earendil-works/pi-coding-agent",
}

var everywhere = map[string]string{
	toolClaude: "curl -fsSL https://claude.ai/install.sh | bash",
	toolKalfa:  "git clone https://github.com/stevetosak/kalfa ~/kalfa && cd ~/kalfa && npm ci && npm run build && node dist/kalfa.mjs setup link && node dist/kalfa.mjs setup install",
	toolPi:     "npm install -g @earendil-works/pi-coding-agent",
}

type packager struct{ program, install string }

var linuxPackagers = []packager{
	{"apt", "sudo apt install "},
	{"dnf", "sudo dnf install "},
	{"pacman", "sudo pacman -S "},
	{"zypper", "sudo zypper install "},
}

var macPackagers = []packager{{"brew", "brew install "}}

var packages = map[string]string{toolGit: "git", toolRg: "ripgrep"}

func getHere(id string) *Get {
	return getOn(runtime.GOOS, id, func(program string) bool {
		_, err := exec.LookPath(program)
		return err == nil
	})
}

func getOn(system, id string, has func(program string) bool) *Get {
	get := &Get{Command: everywhere[id], URL: pages[id]}
	if system == "darwin" && id == toolGit {
		get.Command = "xcode-select --install"
		return get
	}
	packagers := linuxPackagers
	if system == "darwin" {
		packagers = macPackagers
	}
	if name, ok := packages[id]; ok {
		for _, p := range packagers {
			if has(p.program) {
				get.Command = p.install + name
				break
			}
		}
	}
	return get
}

// addsLocalBin is the command that puts ~/.local/bin on the PATH of a login shell;
// "" for a shell whose start-up file booster does not know.
func addsLocalBin(system, shell string) string {
	const line = `echo 'export PATH="$HOME/.local/bin:$PATH"' >> `
	switch filepath.Base(shell) {
	case "zsh":
		return line + "~/.zshrc"
	case "bash":
		if system == "darwin" {
			return line + "~/.bash_profile"
		}
		return line + "~/.bashrc"
	case "fish":
		return "fish_add_path ~/.local/bin"
	}
	return ""
}

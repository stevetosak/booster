package project

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/gitcli"
)

// Worktree is one checkout of a Project's repository, as `git worktree list`
// reports it.
type Worktree struct {
	Dir      string `json:"dir"`
	Head     string `json:"head,omitempty"`
	Branch   string `json:"branch,omitempty"` // without refs/heads/; empty when detached
	Detached bool   `json:"detached,omitempty"`
	Bare     bool   `json:"bare,omitempty"`
	Locked   bool   `json:"locked,omitempty"`
	Prunable bool   `json:"prunable,omitempty"` // its folder is gone
	Key      string `json:"key,omitempty"`      // the kalfa project key; none for a bare or prunable entry
}

// Worktrees lists the checkouts of the repository around dir, the main
// checkout first, each with its kalfa project key.
func Worktrees(dir string) ([]Worktree, error) {
	list, err := listWorktrees(dir)
	if err != nil {
		return nil, err
	}
	for i := range list {
		if !list[i].Bare && !list[i].Prunable {
			list[i].Key = Key(list[i].Dir)
		}
	}
	return list, nil
}

// MainCheckout returns the main checkout of the repository around dir. It
// refuses a folder outside a repository and a repository with no main
// checkout (a bare one).
func MainCheckout(dir string) (string, error) {
	w, err := MainWorktree(dir)
	return w.Dir, err
}

// MainWorktree is the main checkout of the repository around dir, with its
// branch and HEAD, and without its kalfa key. It refuses what MainCheckout
// refuses.
func MainWorktree(dir string) (Worktree, error) {
	if repoRoot(dir) == "" {
		return Worktree{}, fmt.Errorf("%w: %s", ErrNotRepo, dir)
	}
	list, err := listWorktrees(dir)
	if err != nil {
		return Worktree{}, err
	}
	if list[0].Bare {
		return Worktree{}, fmt.Errorf("%w: %s", ErrBare, list[0].Dir)
	}
	return list[0], nil
}

// mainLines are where a repository's finished work may be, the best first: what
// GitHub has is ahead of a main checkout that nobody pulled.
var mainLines = []string{"origin/HEAD", "origin/main", "origin/master", "main", "master", "HEAD"}

// MainLine names the revision with the finished work of the repository around
// dir; "" when it has no commit.
func MainLine(dir string) string {
	for _, rev := range mainLines {
		if _, err := git(dir, "rev-parse", "--verify", "--quiet", rev+"^{commit}"); err == nil {
			return rev
		}
	}
	return ""
}

// repoRoot returns the nearest folder at or above dir that holds a .git
// entry (a folder, or a file in a linked worktree), as kalfa's repoRootOf
// finds a project's root; "" when there is none.
func repoRoot(dir string) string {
	for at := filepath.Clean(dir); ; at = filepath.Dir(at) {
		if _, err := os.Stat(filepath.Join(at, ".git")); err == nil {
			return at
		}
		if filepath.Dir(at) == at {
			return ""
		}
	}
}

func listWorktrees(dir string) ([]Worktree, error) {
	out, err := git(dir, "worktree", "list", "--porcelain")
	if err != nil {
		return nil, err
	}
	list := parseWorktrees(out)
	if len(list) == 0 {
		return nil, fmt.Errorf("git worktree list in %s printed no worktree", dir)
	}
	return list, nil
}

// parseWorktrees reads the output of `git worktree list --porcelain`: one
// block of "field value" lines per worktree, each opened by its worktree
// line. Without -z (git 2.36+) a path holding a newline cannot be read.
func parseWorktrees(out string) []Worktree {
	var list []Worktree
	for _, line := range strings.Split(out, "\n") {
		field, value, _ := strings.Cut(line, " ")
		if field == "worktree" {
			list = append(list, Worktree{Dir: value})
			continue
		}
		if len(list) == 0 {
			continue
		}
		w := &list[len(list)-1]
		switch field {
		case "HEAD":
			w.Head = value
		case "branch":
			w.Branch = strings.TrimPrefix(value, "refs/heads/")
		case "detached":
			w.Detached = true
		case "bare":
			w.Bare = true
		case "locked":
			w.Locked = true
		case "prunable":
			w.Prunable = true
		}
	}
	return list
}

const checkoutWithin = 2 * time.Minute

func HasBranch(dir, branch string) bool {
	_, err := git(dir, "show-ref", "--verify", "--quiet", "refs/heads/"+branch)
	return err == nil
}

func AddWorktree(main, dir, branch string) error {
	if !filepath.IsAbs(dir) || !HasBranch(main, branch) {
		return fmt.Errorf("%s has no branch %s for %s", main, branch, dir)
	}
	if _, err := os.Lstat(dir); !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("something stands at %s", dir)
	}
	_, err := gitcli.RunWithin(checkoutWithin, main, nil, "worktree", "add", "--force", "--", dir, branch)
	if err != nil {
		_, _ = git(main, "worktree", "remove", "--force", "--", dir)
	}
	return err
}

// git runs git in dir and returns its stdout.
func git(dir string, args ...string) (string, error) {
	out, err := gitcli.Run(dir, nil, args...)
	return string(out), err
}

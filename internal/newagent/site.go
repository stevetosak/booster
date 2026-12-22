package newagent

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/gitcli"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/shellenv"
)

type site struct {
	wish      Wish
	kalfa     *kalfa.Client
	projects  *project.Registry
	makeAgent func(ctx context.Context, project, name string) (kalfa.AgentChange, error)
	open      func(ctx context.Context, agent string, size session.Size, prompt string) (session.Info, error)
	env       []string

	dir     string
	way     project.Way
	project string
	name    string
	refused *Refusal

	owned  bool
	lives  bool
	change kalfa.AgentChange

	isSetUp     bool
	isCommitted bool
	isFresh     bool
	changes     []kalfa.RepositoryChange
	files       []string
	left        []string
	branch      string
}

const setupFile = "kalfa.yaml"

func (m *Maker) look(ctx context.Context, w Wish) (*site, error) {
	add, err := m.opts.Projects.PlanAdd(w.Dir)
	if err != nil {
		return nil, err
	}
	s := &site{wish: w, kalfa: m.opts.Kalfa, projects: m.opts.Projects, makeAgent: m.opts.MakeAgent, open: m.opts.Open, env: m.opts.Env, dir: add.Dir, way: add.Way, project: add.Name, name: w.Name}
	if add.Refused != "" {
		s.refuse(add.Refused)
		return s, nil
	}
	s.isSetUp = isThere(filepath.Join(s.dir, setupFile))
	s.isFresh = isFresh(s.dir)

	at := s.dir
	if !s.isRepository() {
		stand, remove, err := standIn(s.dir)
		defer remove()
		if err != nil {
			return nil, err
		}
		at = stand
	}
	if err := s.ask(ctx, at); err != nil {
		return nil, err
	}
	s.lives = s.owned && m.opts.Lives(s.name)
	if s.refused != nil && s.refused.Field == FieldFolder {
		return s, nil
	}
	return s, s.lookAtCommit()
}

func (s *site) refuse(says string) { s.refused = &Refusal{Field: FieldFolder, Says: says} }

func (s *site) isRepository() bool { return s.way == project.WayAdd || s.way == project.WayOpen }

func (s *site) ask(ctx context.Context, at string) error {
	var both sync.WaitGroup
	var errs [2]error
	both.Go(func() { s.change, errs[0] = s.kalfa.AddAgent(ctx, at, s.wish.Name, true) })
	if !s.isSetUp {
		both.Go(func() { s.changes, errs[1] = s.kalfa.SetUpRepository(ctx, at, true) })
	}
	both.Wait()
	if err := errors.Join(errs[:]...); err != nil {
		return err
	}
	refused := s.change.Refused
	switch {
	case refused == nil:
		s.name = s.change.Agent.Name
	case refused.Reason == "owned":
		return s.findOwner(ctx)
	case refused.Reason == "no-key":
		s.refuse(refused.Message)
	default:
		s.refused = &Refusal{Field: FieldName, Reason: refused.Reason, Says: refused.Message}
	}
	return nil
}

func (s *site) findOwner(ctx context.Context) error {
	key := project.Key(s.dir)
	agents, _, err := s.kalfa.Agents(ctx, "/")
	if err != nil {
		return err
	}
	i := slices.IndexFunc(agents, func(a kalfa.Agent) bool { return a.Store == key || slices.Contains(a.Repositories, key) })
	switch {
	case i < 0:
		return errors.New(s.change.Refused.Message)
	case !s.isRepository():
		s.refuse(fmt.Sprintf("The Agent %s has a repository with this folder name already. Choose another folder name.", agents[i].Name))
	default:
		s.owned, s.name = true, agents[i].Name
	}
	return nil
}

func (s *site) lookAtCommit() error {
	if s.isRepository() {
		_, err := gitcli.Run(s.dir, nil, "cat-file", "-e", "HEAD:"+setupFile)
		s.isCommitted = s.isSetUp && err == nil
	}
	if s.isCommitted || s.owned && !s.isSetUp {
		return nil
	}
	if s.isRepository() {
		branch, err := gitcli.Run(s.dir, nil, "symbolic-ref", "--short", "--quiet", "HEAD")
		if err != nil {
			s.refuse("The repository is on no branch now, so a commit there would get lost. Check out a branch first.")
			return nil
		}
		if _, err := gitcli.Run(s.dir, nil, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"); err == nil {
			s.branch = strings.TrimSpace(string(branch))
		}
	}
	if s.isSetUp {
		s.files = []string{setupFile}
		for file, line := range setupLines {
			switch {
			case s.hasOnly(file, line):
				s.files = append(s.files, file)
			case s.hasLine(file, line) && s.hasChanges(file):
				s.left = append(s.left, file)
			}
		}
		slices.Sort(s.files[1:])
		slices.Sort(s.left)
		return nil
	}
	for _, c := range s.changes {
		if s.hasChanges(c.File) {
			s.left = append(s.left, c.File)
		} else {
			s.files = append(s.files, c.File)
		}
	}
	return nil
}

var setupLines = map[string]string{".gitignore": ".kalfa/", "CLAUDE.md": "@AGENTS.md"}

func (s *site) hasOnly(file, line string) bool {
	now, err := os.ReadFile(filepath.Join(s.dir, file))
	if err != nil {
		return false
	}
	before, err := gitcli.Run(s.dir, nil, "cat-file", "blob", "HEAD:"+file)
	if err != nil {
		before = nil
	}
	added, ok := bytes.CutPrefix(now, before)
	if !ok {
		added, ok = bytes.CutSuffix(now, before)
	}
	return ok && string(bytes.TrimSpace(added)) == line
}

func (s *site) hasLine(file, line string) bool {
	text, _ := os.ReadFile(filepath.Join(s.dir, file))
	return slices.Contains(strings.Split(string(text), "\n"), line)
}

func (s *site) hasChanges(file string) bool {
	if !s.isRepository() {
		return isThere(filepath.Join(s.dir, file))
	}
	says, err := gitcli.Run(s.dir, nil, "status", "--porcelain", "--ignored", "--untracked-files=all", "--", file)
	return err != nil || len(says) > 0
}

const commitTimeout = 2 * time.Minute

func (s *site) git(ctx context.Context, args ...string) error {
	ctx, cancel := context.WithTimeout(ctx, commitTimeout)
	defer cancel()
	environ := shellenv.Current(s.env)
	if environ == nil {
		environ = os.Environ()
	}
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = s.dir
	cmd.Env = append(gitcli.WithoutRepoEnv(environ), "GIT_TERMINAL_PROMPT=0")
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = time.Second
	said, err := cmd.CombinedOutput()
	switch {
	case errors.Is(ctx.Err(), context.DeadlineExceeded):
		return fmt.Errorf("git %s did not end within %s", args[0], commitTimeout)
	case err != nil:
		return fmt.Errorf("git %s stopped: %w\n%s", args[0], err, bytes.TrimSpace(said))
	}
	return nil
}

func isThere(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}

var setupEntries = []string{".git", ".gitignore", ".kalfa", ".DS_Store", setupFile}

func isFresh(dir string) bool {
	entries, err := os.ReadDir(dir)
	return errors.Is(err, os.ErrNotExist) ||
		err == nil && !slices.ContainsFunc(entries, func(e os.DirEntry) bool { return !slices.Contains(setupEntries, e.Name()) })
}

func standIn(dir string) (at string, remove func(), err error) {
	root, err := os.MkdirTemp("", "booster-new-agent-")
	if err != nil {
		return "", func() {}, err
	}
	remove = func() { _ = os.RemoveAll(root) }
	at = filepath.Join(root, filepath.Base(dir))
	if err := project.MakeRepository(at); err != nil {
		return "", remove, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", remove, err
	}
	for _, e := range entries {
		if err := stand(filepath.Join(dir, e.Name()), filepath.Join(at, e.Name())); err != nil {
			return "", remove, err
		}
	}
	return at, remove, nil
}

func stand(from, to string) error {
	if filepath.Base(from) != ".gitignore" {
		return os.Symlink(from, to)
	}
	text, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	return os.WriteFile(to, text, 0o600)
}

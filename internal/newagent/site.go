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
	"github.com/stevetosak/booster/internal/github"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/shellenv"
)

type site struct {
	wish      Wish
	kalfa     *kalfa.Client
	projects  *project.Registry
	github    *github.Client
	offers    *offers.Offers
	makeAgent func(ctx context.Context, project, name string) (kalfa.AgentChange, error)
	open      func(ctx context.Context, agent string, size session.Size, prompt string) (session.Info, error)
	env       []string
	progress  func(line string)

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
	head        head

	clone     *clone
	hub       *hub
	hasOrigin bool
	key       string
}

const setupFile = "kalfa.yaml"

func (m *Maker) look(ctx context.Context, w Wish, fresh bool) (*site, error) {
	s := &site{
		wish: w, kalfa: m.opts.Kalfa, projects: m.opts.Projects, github: m.opts.GitHub, offers: m.opts.Offers,
		makeAgent: m.opts.MakeAgent, open: m.opts.Open, env: m.opts.Env, progress: func(string) {}, dir: w.Dir, name: w.Name,
	}
	if w.From != "" {
		if err := s.lookAtClone(ctx, fresh); err != nil || s.refused != nil {
			return s, err
		}
	}
	if s.clone == nil {
		if err := s.lookAtFolder(ctx, fresh); err != nil || s.isRefused(FieldFolder) {
			return s, err
		}
	}
	if err := s.ask(ctx); err != nil {
		return nil, err
	}
	s.lives = s.owned && m.opts.Lives(s.name)
	if s.owned && s.clone == nil {
		s.hub = nil
	}
	if s.isRefused(FieldFolder) {
		return s, nil
	}
	s.lookAtCommit()
	if s.head.isDetached && (s.needsCommit() || s.pushes()) {
		s.refuse("The repository is on no branch now, so a commit there would get lost. Check out a branch first.")
		return s, nil
	}
	return s, s.lookAtPush(ctx)
}

func (s *site) lookAtFolder(ctx context.Context, fresh bool) error {
	add, err := s.projects.PlanAdd(s.dir)
	if err != nil {
		return err
	}
	s.dir, s.way, s.project = add.Dir, add.Way, add.Name
	if add.Refused != "" {
		s.refuse(add.Refused)
		return nil
	}
	s.isSetUp = isThere(filepath.Join(s.dir, setupFile))
	s.isFresh = isFresh(s.dir)
	s.key = project.Key(s.dir)
	if s.isRepository() {
		s.hasOrigin = project.HasOrigin(s.dir)
		s.head = headOf(s.dir)
	}
	return s.lookAtHub(ctx, fresh)
}

func (s *site) refuse(says string) { s.refuseAt(FieldFolder, says) }

func (s *site) refuseAt(field Field, says string) { s.refused = &Refusal{Field: field, Says: says} }

func (s *site) refuseUnasked(says string) {
	s.refused = &Refusal{Field: FieldRepository, Reason: reasonNoAnswer, Says: says}
}

func (s *site) isRefused(field Field) bool { return s.refused != nil && s.refused.Field == field }

func (s *site) isRepository() bool { return s.way == project.WayAdd || s.way == project.WayOpen }

func (s *site) ask(ctx context.Context) error {
	at, origin := s.dir, s.plannedOrigin()
	if !s.isRepository() || origin != "" {
		stand, remove, err := s.standIn(origin)
		defer remove()
		if err != nil {
			return err
		}
		at = stand
	}
	setUpAt := at
	if s.isRepository() {
		setUpAt = s.dir
	}
	var both sync.WaitGroup
	var errs [2]error
	both.Go(func() { s.change, errs[0] = s.kalfa.AddAgent(ctx, at, s.wish.Name, true) })
	if !s.isSetUp {
		both.Go(func() { s.changes, errs[1] = s.kalfa.SetUpRepository(ctx, setUpAt, true) })
	}
	both.Wait()
	if err := errors.Join(errs[:]...); err != nil {
		return err
	}
	refused := s.change.Refused
	switch {
	case refused == nil:
		s.name = s.change.Agent.Name
		if origin != "" && s.change.Agent.Store != s.key {
			s.refuse(rewritten(origin, s.change.Agent.Store, s.key))
		}
	case s.refused != nil:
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
	owner, err := s.ownerOf(ctx, s.key)
	switch {
	case err != nil:
		return err
	case owner == "":
		return errors.New(s.change.Refused.Message)
	case s.clone == nil && s.makesOrigin():
		s.refuseAt(FieldRepository, fmt.Sprintf("The Agent %s has %s already. Choose another name on GitHub.", owner, s.hub.fullName()))
	case s.clone == nil && !s.isRepository():
		s.refuse(fmt.Sprintf("The Agent %s has a repository with this folder name already. Choose another folder name.", owner))
	default:
		s.owned, s.name = true, owner
	}
	return nil
}

func (s *site) ownerOf(ctx context.Context, key string) (string, error) {
	agents, _, err := s.kalfa.Agents(ctx, "/")
	if err != nil {
		return "", err
	}
	i := slices.IndexFunc(agents, func(a kalfa.Agent) bool { return a.Store == key || slices.Contains(a.Repositories, key) })
	if i < 0 {
		return "", nil
	}
	return agents[i].Name, nil
}

func (s *site) needsCommit() bool { return !s.isCommitted && (!s.owned || s.isSetUp) }

func (s *site) lookAtCommit() {
	if s.clone != nil {
		s.isCommitted = s.isSetUp
	} else if s.isRepository() {
		_, err := gitcli.Run(s.dir, nil, "cat-file", "-e", "HEAD:"+setupFile)
		s.isCommitted = s.isSetUp && err == nil
	}
	if !s.needsCommit() {
		return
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
		return
	}
	for _, c := range s.changes {
		if s.hasChanges(c.File) {
			s.left = append(s.left, c.File)
		} else {
			s.files = append(s.files, c.File)
		}
	}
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
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = s.dir
	cmd.Env = append(gitcli.WithoutRepoEnv(s.environ()), "GIT_TERMINAL_PROMPT=0")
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

func (s *site) environ() []string {
	if environ := shellenv.Current(s.env); environ != nil {
		return environ
	}
	return os.Environ()
}

func isThere(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}

var setupEntries = []string{".git", ".gitignore", ".kalfa", ".DS_Store", setupFile}

func isFresh(dir string) bool {
	entries, err := os.ReadDir(dir)
	return errors.Is(err, os.ErrNotExist) || err == nil && !slices.ContainsFunc(entries, func(e os.DirEntry) bool { return isWork(e.Name()) })
}

func isWork(entry string) bool { return !slices.Contains(setupEntries, entry) }

func (s *site) standIn(origin string) (at string, remove func(), err error) {
	root, err := os.MkdirTemp("", "booster-new-agent-")
	if err != nil {
		return "", func() {}, err
	}
	remove = func() { _ = os.RemoveAll(root) }
	at = filepath.Join(root, filepath.Base(s.dir))
	if err := project.MakeRepository(at); err != nil {
		return "", remove, err
	}
	if origin != "" {
		if _, err := gitcli.Run(at, nil, "remote", "add", "origin", origin); err != nil {
			return "", remove, err
		}
	}
	if s.clone != nil {
		return at, remove, s.clone.stand(at)
	}
	entries, err := os.ReadDir(s.dir)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", remove, err
	}
	for _, e := range entries {
		if e.Name() == ".git" {
			continue
		}
		if err := stand(filepath.Join(s.dir, e.Name()), filepath.Join(at, e.Name())); err != nil {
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

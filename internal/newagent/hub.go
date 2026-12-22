package newagent

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/gitcli"
	"github.com/stevetosak/booster/internal/github"
	"github.com/stevetosak/booster/internal/project"
)

type hub struct {
	owner, name string
	address     string
	on, can     bool
	says        string
	isFixed     bool
	isOrigin    bool
	isThere     bool
	suspects    []string
	commits     int
	staysHere   []string
}

func (h *hub) fullName() string { return h.owner + "/" + h.name }

func (h *hub) shown() *GitHub {
	if h == nil {
		return nil
	}
	return &GitHub{On: h.on, Can: h.can, Fixed: h.isFixed, Owner: h.owner, Name: h.name, Says: h.says}
}

func (s *site) pushes() bool { return s.hub != nil && s.hub.on }

func (s *site) makesOrigin() bool { return s.pushes() && !s.hub.isOrigin }

func (s *site) isRemote() bool { return s.clone != nil || s.hasOrigin || s.makesOrigin() }

func (s *site) plannedOrigin() string {
	switch {
	case s.clone != nil:
		return s.clone.plan.Address
	case s.makesOrigin():
		return s.hub.address
	}
	return ""
}

func (s *site) remote(ctx context.Context, at string) (project.Remote, error) {
	remote, ok, err := s.offers.RemoteOf(github.Host)
	if err != nil || ok {
		return remote, err
	}
	return project.DefaultRemote(s.github.Reach(ctx, at)), nil
}

func (s *site) lookAtHub(ctx context.Context, fresh bool) error {
	if s.hasOrigin {
		return s.lookAtOrigin(ctx, fresh)
	}
	if s.isRepository() {
		if owner, err := s.ownerOf(ctx, s.key); err != nil || owner != "" {
			return err
		}
	}
	h := &hub{name: s.wish.Repository, can: true}
	if h.name == "" {
		h.name = github.NameFor(filepath.Base(s.dir))
	}
	s.hub = h
	s.decide()
	if !h.on {
		return nil
	}
	if err := github.CheckName(h.name); err != nil {
		s.refuseAt(FieldRepository, err.Error())
		return nil
	}
	at := nearest(s.dir)
	login, there, err := s.github.Viewer(ctx, at, h.name, fresh)
	switch {
	case ctx.Err() != nil:
		return ctx.Err()
	case err != nil:
		s.goWithout(err)
		return nil
	case there != nil && !(there.IsPrivate && there.IsEmpty):
		h.owner = login
		s.refuseAt(FieldRepository, fmt.Sprintf("%s is on GitHub already. Choose another name there, or take that repository with From GitHub.", there.FullName()))
		return nil
	}
	h.owner, h.isThere = login, there != nil
	remote, err := s.remote(ctx, at)
	if err != nil {
		return err
	}
	s.key = github.Key(login, h.name)
	repository, _ := project.ParseKey(s.key)
	h.address = repository.Address(remote)
	return nil
}

func (s *site) lookAtOrigin(ctx context.Context, fresh bool) error {
	repository, ok := project.ParseKey(s.key)
	if !ok || repository.Host != github.Host {
		return nil
	}
	if refs, err := gitcli.Run(s.dir, nil, "for-each-ref", "--count=1", "refs/remotes/origin"); err != nil || len(refs) > 0 {
		return nil
	}
	there, err := s.github.Repository(ctx, s.dir, repository.Owner, repository.Name, fresh)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	switch {
	case err != nil && (s.wish.GitHub == SwitchOn || !errors.Is(err, github.ErrNotFound)):
		s.hub = &hub{owner: repository.Owner, name: repository.Name, on: s.wish.GitHub != SwitchOff, can: true, isFixed: true, isOrigin: true}
		if s.hub.on {
			s.goWithout(err)
		}
	case err == nil && there.IsPrivate && there.IsEmpty:
		s.hub = &hub{owner: there.Owner, name: there.Name, can: true, isFixed: true, isOrigin: true}
		s.decide()
	}
	return nil
}

func (s *site) goWithout(err error) {
	says := howToGet(err, s.hub.name)
	if s.wish.GitHub == SwitchOn {
		s.refuseUnasked("GitHub cannot be asked now: " + says + "\nLook again, or turn the switch off to go on without GitHub.")
		return
	}
	s.hub.on, s.hub.can, s.hub.says = false, false, "No GitHub now: "+says
}

func (s *site) decide() {
	var fault string
	if s.head.isBorn {
		var err error
		if s.hub.suspects, err = suspectsIn(s.dir); err != nil {
			fault = "Off at first: the history of the repository could not be looked through for files that can hold a secret."
		}
	}
	if len(s.hub.suspects) > 0 {
		fault = "Off at first: by their names, these files in its history can hold a secret: " + few(s.hub.suspects) + "."
	}
	s.hub.on = s.wish.GitHub == SwitchOn || s.wish.GitHub == SwitchDefault && fault == ""
	if !s.hub.on {
		s.hub.says = fault
	}
}

func planRemote(s *site) *Step {
	switch {
	case s.clone != nil:
		return nil
	case s.hasOrigin && (!s.pushes() || s.refused != nil) && !strings.HasPrefix(s.key, "local/"):
		return &Step{Says: "Its remote is " + s.key, Done: true}
	case !s.pushes():
		return nil
	case s.hub.isOrigin:
		return &Step{Says: "The private repository " + s.hub.fullName() + " is on GitHub, and empty", Done: true}
	case s.hub.isThere:
		return &Step{Says: "Takes the private repository " + s.hub.fullName() + ", which is on GitHub already and empty", Notes: []string{"It becomes the remote origin, " + s.hub.address}}
	}
	shown := &Step{Says: "Makes the private repository " + s.hub.fullName() + " on GitHub"}
	if s.hub.address != "" {
		shown.Notes = []string{"With gh and its login for this folder, " + s.hub.owner + ". It becomes the remote origin, " + s.hub.address}
	}
	return shown
}

func makeRemote(ctx context.Context, s *site, _ *Outcome) error {
	login, there, err := s.github.Viewer(ctx, s.dir, s.hub.name, true)
	switch {
	case err != nil:
		return errors.New(howToGet(err, s.hub.name))
	case login != s.hub.owner:
		return fmt.Errorf("the login of gh in this folder is %s, and the window showed %s, so nothing was made on GitHub", login, s.hub.owner)
	case there != nil && !(there.IsPrivate && there.IsEmpty):
		return fmt.Errorf("%s came to GitHub in the meantime and is not touched", there.FullName())
	case there == nil:
		if err := s.github.Create(ctx, s.dir, s.hub.owner, s.hub.name); err != nil {
			return errors.New(howToGet(err, s.hub.name))
		}
	}
	if err := s.git(ctx, "remote", "add", "origin", s.hub.address); err != nil {
		return err
	}
	if key := project.Key(s.dir); key != s.key {
		return errors.Join(errors.New(rewritten(s.hub.address, key, s.key)), s.git(ctx, "remote", "remove", "origin"))
	}
	return nil
}

func rewritten(address, is, wanted string) string {
	return fmt.Sprintf("git rewrites the address %s (url.<base>.insteadOf in its configuration), so the repository would be %s and not %s", address, is, wanted)
}

func (s *site) lookAtPush(_ context.Context) error {
	if !s.pushes() {
		return nil
	}
	if !s.isRepository() {
		if s.clone == nil && !s.isFresh {
			s.hub.staysHere = []string{"the other files of the folder, which are not committed"}
		}
		return nil
	}
	var err error
	if s.head.isBorn {
		if s.hub.commits, err = commitsOf(s.dir); err != nil {
			return err
		}
	}
	branches, err := branchesOf(s.dir)
	if err != nil {
		return err
	}
	branches = slices.DeleteFunc(branches, func(b string) bool { return b == s.head.branch })
	if len(branches) > 0 {
		s.hub.staysHere = append(s.hub.staysHere, "the "+plural(len(branches), "branch ", "branches ")+few(branches))
	}
	changed, err := changedIn(s.dir)
	if err != nil {
		return err
	}
	changed = slices.DeleteFunc(changed, func(f string) bool { return slices.Contains(s.files, f) })
	if n := len(changed); n > 0 {
		s.hub.staysHere = append(s.hub.staysHere, fmt.Sprintf("%d %s with changes that are not committed", n, plural(n, "file", "files")))
	}
	return nil
}

func planPush(s *site) *Step {
	if !s.pushes() {
		return nil
	}
	shown := &Step{Says: "Pushes the commit of the setup to it, and nothing else"}
	if s.hub.commits > 0 {
		shown.Says = fmt.Sprintf("Pushes the branch %s to it: its %s", s.head.branch, plural(s.hub.commits, "one commit", fmt.Sprintf("%d commits", s.hub.commits)))
		if s.needsCommit() {
			shown.Says += " and that of the setup"
		}
	}
	if len(s.hub.staysHere) > 0 {
		shown.Notes = []string{"Stays here: " + listed(s.hub.staysHere)}
	}
	if len(s.hub.suspects) > 0 {
		shown.Warning = "Look at these first, by their names they can hold a secret: " + few(s.hub.suspects)
	}
	return shown
}

func push(ctx context.Context, s *site, _ *Outcome) error {
	now := headOf(s.dir)
	if now.isDetached || !now.isBorn || s.head.isBorn && now.branch != s.head.branch {
		return errors.New("the repository is on another branch than the window showed, so nothing was pushed")
	}
	ref := "refs/heads/" + now.branch
	said, err := gitcli.Talk(ctx, s.dir, s.environ(), s.progress, "push", "--progress", "--no-follow-tags", "--recurse-submodules=no", "--set-upstream", "origin", ref+":"+ref)
	switch {
	case err == nil:
		return nil
	case len(said) > 0:
		return errors.New(strings.Join(said, "\n"))
	}
	return fmt.Errorf("git push: %w", err)
}

func plural(n int, one, more string) string {
	if n == 1 {
		return one
	}
	return more
}

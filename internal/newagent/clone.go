package newagent

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"

	"github.com/stevetosak/booster/internal/github"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/project"
)

type clone struct {
	repository github.Repository
	plan       offers.Plan
}

func (s *site) lookAtClone(ctx context.Context, fresh bool) error {
	owner, name, err := github.Parse(s.wish.From)
	if err != nil {
		s.refuseAt(FieldRepository, err.Error())
		return nil
	}
	home, err := s.offers.Home()
	if err != nil {
		return err
	}
	remote, err := s.remote(ctx, nearest(home))
	if err != nil {
		return err
	}
	plan, err := s.offers.Plan(github.Key(owner, name), s.wish.Dir, remote.Reach)
	if err != nil {
		return err
	}
	if s.takeCheckout(plan) {
		return nil
	}
	repository, err := s.github.Repository(ctx, nearest(plan.Dir), owner, name, fresh)
	if err != nil {
		s.dir = plan.Dir
		if says := howToGet(err, owner+"/"+name); errors.Is(err, github.ErrNotFound) {
			s.refuseAt(FieldRepository, says)
		} else {
			s.refuseUnasked(says)
		}
		return nil
	}
	if key := repository.Key(); key != plan.Key {
		if plan, err = s.offers.Plan(key, s.wish.Dir, remote.Reach); err != nil {
			return err
		}
		if s.takeCheckout(plan) {
			return nil
		}
	}
	s.dir, s.project, s.key = plan.Dir, plan.Name, plan.Key
	if plan.Refused != "" {
		s.refuse(plan.Refused)
		return nil
	}
	s.clone, s.way = &clone{repository, plan}, project.WayMake
	s.isSetUp = slices.Contains(repository.Entries, setupFile)
	s.isFresh = !slices.ContainsFunc(repository.Entries, isWork)
	s.head = head{branch: repository.Branch, isBorn: !repository.IsEmpty}
	if repository.IsEmpty && repository.IsPrivate {
		s.hub = &hub{owner: repository.Owner, name: repository.Name, can: true, isFixed: true, isOrigin: true, on: s.wish.GitHub != SwitchOff}
	}
	return nil
}

func (s *site) takeCheckout(plan offers.Plan) bool {
	if plan.Way != offers.WayAdd || project.Key(plan.Dir) != plan.Key {
		return false
	}
	s.dir = plan.Dir
	return true
}

func (c *clone) stand(at string) error {
	for _, name := range c.repository.Entries {
		if err := os.WriteFile(filepath.Join(at, name), []byte(c.repository.Texts[name]), 0o600); err != nil {
			return err
		}
	}
	return nil
}

func planClone(s *site) *Step {
	if s.clone == nil {
		return nil
	}
	r := s.clone.repository
	kind := "public"
	if r.IsPrivate {
		kind = "private"
	}
	if r.IsEmpty {
		kind += " and empty"
	}
	return &Step{
		Says:  fmt.Sprintf("Clones %s, a %s repository on GitHub, to %s", r.FullName(), kind, s.dir),
		Notes: []string{fmt.Sprintf("From %s, which becomes the remote origin", s.clone.plan.Address)},
	}
}

func makeClone(ctx context.Context, s *site, _ *Outcome) error {
	return s.offers.Clone(ctx, s.clone.plan, s.progress)
}

func nearest(dir string) string {
	for {
		if info, err := os.Stat(dir); err == nil && info.IsDir() || filepath.Dir(dir) == dir {
			return dir
		}
		dir = filepath.Dir(dir)
	}
}

func howToGet(err error, what string) string {
	switch {
	case errors.Is(err, github.ErrMissing):
		return github.ErrMissing.Error() + ". Install it (the setup of booster has the command), then log in with: gh auth login"
	case errors.Is(err, github.ErrLoggedOut):
		return github.ErrLoggedOut.Error() + ". Log in there with: gh auth login"
	case errors.Is(err, github.ErrNotFound):
		return "GitHub shows no repository " + what + " to the login of this folder. Look at the name, or at the rights of the login."
	}
	return err.Error()
}

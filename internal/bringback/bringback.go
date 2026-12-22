package bringback

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/past"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

var ErrNoWay = errors.New("this session cannot come back")

type Sources struct {
	Past            func(id string) (past.Session, bool)
	Sessions        func() []session.Info
	Projects        func() (project.Overview, error)
	HasConversation func(kind session.Kind, id string) bool
	Start           func(session.Info) (session.Info, error)
}

type Way struct {
	Open    bool   `json:"open"`
	Why     string `json:"why,omitempty"`
	Branch  string `json:"branch,omitempty"`
	Session string `json:"session,omitempty"`

	main string
}

type Returns struct {
	src Sources
	mu  sync.Mutex
}

func New(src Sources) *Returns { return &Returns{src: src} }

func (r *Returns) Way(id string) (Way, error) {
	one, err := r.find(id)
	if err != nil {
		return Way{}, err
	}
	return r.wayOf(one), nil
}

func (r *Returns) Bring(id string, size session.Size) (session.Info, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if s, ok := r.live(func(s session.Info) bool { return s.ID == id }); ok {
		return r.src.Start(s)
	}
	one, err := r.find(id)
	if err != nil {
		return session.Info{}, err
	}
	way := r.wayOf(one)
	if !way.Open {
		return session.Info{}, fmt.Errorf("%w: %s", ErrNoWay, way.Why)
	}
	if way.Branch != "" {
		if err := project.AddWorktree(way.main, one.Dir, way.Branch); err != nil {
			return session.Info{}, fmt.Errorf("%w: its checkout could not be made again: %w", ErrNoWay, err)
		}
	}
	info := one.Info()
	info.Size = size
	return r.src.Start(info)
}

func (r *Returns) find(id string) (past.Session, error) {
	one, ok := r.src.Past(id)
	if !ok || one.Kind == session.KindShell {
		return past.Session{}, fmt.Errorf("%w: %q", session.ErrNoSession, id)
	}
	return one, nil
}

func (r *Returns) live(is func(session.Info) bool) (session.Info, bool) {
	all := r.src.Sessions()
	if i := slices.IndexFunc(all, is); i >= 0 {
		return all[i], true
	}
	return session.Info{}, false
}

func (r *Returns) wayOf(one past.Session) Way {
	if s, ok := r.live(func(s session.Info) bool { return s.ID == one.ID }); ok {
		return Way{Why: "it runs already", Session: s.ID}
	}
	if one.Agent == "" {
		return Way{Why: "booster does not know which conversation is its own; it ended before booster kept that"}
	}
	if s, ok := r.live(func(s session.Info) bool { return s.Agent == one.Agent }); ok {
		return Way{Why: fmt.Sprintf("its conversation goes on in the session “%s”", s.Label()), Session: s.ID}
	}
	if one.KalfaRole == kalfa.RoleMain {
		if s, ok := r.live(func(s session.Info) bool {
			return s.KalfaRole == kalfa.RoleMain && s.KalfaAgent == one.KalfaAgent
		}); ok {
			return Way{Why: fmt.Sprintf("%s has another main session now, and an Agent has one; close that one first", one.KalfaAgent), Session: s.ID}
		}
	}
	if !r.src.HasConversation(one.Kind, one.Agent) {
		return Way{Why: "its conversation is gone: the transcript that it would go on from was deleted"}
	}
	switch st, err := os.Stat(one.Dir); {
	case err == nil && st.IsDir():
		return Way{Open: true}
	case err == nil || !errors.Is(err, os.ErrNotExist):
		return Way{Why: fmt.Sprintf("its folder %s cannot be read", one.Dir)}
	}
	return r.wayByBranch(one)
}

func (r *Returns) wayByBranch(one past.Session) Way {
	gone := Way{Why: "its folder is gone, so it has no place to work in"}
	if one.Project == "" || one.Branch == "" {
		return gone
	}
	if st, err := os.Stat(filepath.Dir(one.Dir)); err != nil || !st.IsDir() {
		return gone
	}
	all, err := r.src.Projects()
	if err != nil {
		return Way{Why: fmt.Sprintf("its checkout is gone, and the Projects cannot be read: %v", err)}
	}
	i := slices.IndexFunc(all.Projects, func(p project.Detail) bool { return p.Name == one.Project })
	if i < 0 || len(all.Projects[i].Worktrees) == 0 {
		return Way{Why: fmt.Sprintf("its checkout is gone, and booster has no Project %s any more", one.Project)}
	}
	trees := all.Projects[i].Worktrees
	if j := slices.IndexFunc(trees, func(w project.Worktree) bool { return w.Branch == one.Branch && !w.Prunable }); j >= 0 {
		return Way{Why: fmt.Sprintf("its checkout is gone, and its branch %s is checked out in %s now", one.Branch, trees[j].Dir)}
	}
	if !project.HasBranch(trees[0].Dir, one.Branch) {
		return Way{Why: fmt.Sprintf("its checkout and its branch %s are gone, so it has no place to work in", one.Branch)}
	}
	return Way{Open: true, Branch: one.Branch, main: trees[0].Dir}
}

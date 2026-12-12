package core

import (
	"errors"
	"fmt"
	"log"
	"path/filepath"

	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// errNoShell refuses the one session of a checkout for a program that is no
// shell: a checkout may have any number of agents.
var errNoShell = errors.New("only a shell is one per checkout")

// createRequest is what a client asks for when it starts a session. With
// PerCheckout it asks for the shell of the checkout that Dir is in (of Dir
// itself in no Project): the one that runs there, else a new one in Dir.
type createRequest struct {
	session.Spec
	PerCheckout bool `json:"perCheckout,omitempty"`
}

// shellOf gives the shell of a folder's checkout, started when none runs. A
// checkout with more shells, as `booster new` starts them, gives the first one
// started. The lock makes two requests at once give the same shell.
func (s *Server) shellOf(spec session.Spec) (session.Info, error) {
	if spec.Kind != session.KindShell {
		return session.Info{}, fmt.Errorf("%w: %q", errNoShell, spec.Kind)
	}
	s.shells.Lock()
	defer s.shells.Unlock()
	o, err := s.projects.Overview()
	if err != nil { // a folder is still a place of its own
		log.Printf("the checkout of a shell: %v", err)
	}
	place := checkoutAround(spec.Dir, o.Projects)
	for _, info := range s.backend.List() {
		if info.Kind == session.KindShell && checkoutAround(info.Dir, o.Projects) == place {
			return info, nil
		}
	}
	return s.backend.Create(spec)
}

// checkoutAround is the root of the checkout that a folder is in, or the
// folder itself, by its real path, when it is in no Project.
func checkoutAround(dir string, projects []project.Detail) string {
	if i, j := project.Locate(dir, projects); i >= 0 {
		return projects[i].Worktrees[j].Dir
	}
	if real, err := filepath.EvalSymlinks(dir); err == nil {
		return real
	}
	return dir
}

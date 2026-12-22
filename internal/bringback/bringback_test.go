package bringback

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/past"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

type yard struct {
	repo    string
	live    []session.Info
	past    past.Session
	deleted bool
	started []session.Info
}

func newYard(t *testing.T) (*yard, *Returns) {
	t.Helper()
	gittest.Isolate(t)
	repo := gittest.Repo(t, filepath.Join(gittest.Dir(t), "harbour"))
	y := &yard{repo: repo}
	y.past = past.Session{ID: "w", Kind: session.KindClaude, Dir: filepath.Join(filepath.Dir(repo), "cart"), Agent: "conversation", KalfaAgent: "harbour", KalfaRole: kalfa.RoleWorker, StartedBy: "m", Place: past.Place{Project: "harbour", Branch: "feat/cart", Task: "feat-cart"}}
	gittest.Run(t, repo, "worktree", "add", "-q", "-b", "feat/cart", y.past.Dir)
	return y, New(Sources{
		Past:     func(id string) (past.Session, bool) { return y.past, id == y.past.ID },
		Sessions: func() []session.Info { return y.live },
		Projects: func() (project.Overview, error) {
			trees, err := project.Worktrees(repo)
			return project.Overview{Projects: []project.Detail{{Project: project.Project{Name: "harbour", Dir: repo}, Worktrees: trees}}}, err
		},
		HasConversation: func(session.Kind, string) bool { return !y.deleted },
		Start: func(s session.Info) (session.Info, error) {
			y.started = append(y.started, s)
			return s, nil
		},
	})
}

func TestASessionComesBackAsItWas(t *testing.T) {
	y, r := newYard(t)
	size := session.Size{Cols: 90, Rows: 30}
	if _, err := r.Bring("w", size); err != nil {
		t.Fatal(err)
	}
	got := y.started[0]
	if got.ID != "w" || got.Agent != "conversation" || got.Dir != y.past.Dir || got.KalfaAgent != "harbour" || got.KalfaRole != kalfa.RoleWorker || got.StartedBy != "m" || got.Size != size {
		t.Errorf("it came back as %+v", got)
	}
	if _, err := r.Bring("none", size); !errors.Is(err, session.ErrNoSession) {
		t.Errorf("one that nobody knows: %v", err)
	}
}

func TestItsCheckoutIsMadeAgainFromItsBranch(t *testing.T) {
	for name, gone := range map[string]func(*testing.T, *yard){
		"removed by git":      func(t *testing.T, y *yard) { gittest.Run(t, y.repo, "worktree", "remove", y.past.Dir) },
		"deleted as a folder": func(t *testing.T, y *yard) { _ = os.RemoveAll(y.past.Dir) },
	} {
		t.Run(name, func(t *testing.T) {
			y, r := newYard(t)
			gone(t, y)
			if way, err := r.Way("w"); err != nil || !way.Open || way.Branch != "feat/cart" {
				t.Fatalf("the way: %+v, %v", way, err)
			}
			if _, err := os.Stat(y.past.Dir); err == nil {
				t.Fatal("a look made the checkout")
			}
			if _, err := r.Bring("w", session.Size{}); err != nil {
				t.Fatal(err)
			}
			trees, err := project.Worktrees(y.repo)
			if err != nil || len(trees) != 2 || trees[1].Branch != "feat/cart" || trees[1].Prunable {
				t.Errorf("the checkouts: %+v, %v", trees, err)
			}
		})
	}
}

func TestASessionThatCannotComeBackSaysWhy(t *testing.T) {
	remove := func(t *testing.T, y *yard) { gittest.Run(t, y.repo, "worktree", "remove", y.past.Dir) }
	for name, c := range map[string]struct {
		is      func(*testing.T, *yard)
		why     string
		session string
	}{
		"it runs":                     {func(_ *testing.T, y *yard) { y.live = []session.Info{{ID: "w"}} }, "it runs already", "w"},
		"its conversation is unknown": {func(_ *testing.T, y *yard) { y.past.Agent = "" }, "does not know which conversation", ""},
		"its conversation goes on": {func(_ *testing.T, y *yard) {
			y.live = []session.Info{{ID: "x", Name: "Paint", Agent: "conversation"}}
		}, "goes on in the session “Paint”", "x"},
		"its transcript is gone": {func(_ *testing.T, y *yard) { y.deleted = true }, "transcript that it would go on from was deleted", ""},
		"another main session": {func(_ *testing.T, y *yard) {
			y.past.KalfaRole = kalfa.RoleMain
			y.live = []session.Info{{ID: "x", Agent: "other", KalfaAgent: "harbour", KalfaRole: kalfa.RoleMain}}
		}, "harbour has another main session now", "x"},
		"its branch is gone too": {func(t *testing.T, y *yard) {
			remove(t, y)
			gittest.Run(t, y.repo, "branch", "-D", "feat/cart")
		}, "its checkout and its branch feat/cart are gone", ""},
		"its branch is elsewhere": {func(t *testing.T, y *yard) {
			remove(t, y)
			gittest.Run(t, y.repo, "worktree", "add", "-q", y.past.Dir+"-2", "feat/cart")
		}, "its branch feat/cart is checked out in ", ""},
		"its folder was no checkout": {func(t *testing.T, y *yard) {
			remove(t, y)
			y.past.Place = past.Place{}
		}, "its folder is gone", ""},
		"it was in a folder of the checkout": {func(t *testing.T, y *yard) {
			remove(t, y)
			y.past.Dir = filepath.Join(y.past.Dir, "docs")
		}, "its folder is gone", ""},
		"its Project is gone": {func(t *testing.T, y *yard) {
			remove(t, y)
			y.past.Project = "pier"
		}, "no Project pier any more", ""},
	} {
		t.Run(name, func(t *testing.T) {
			y, r := newYard(t)
			c.is(t, y)
			way, err := r.Way("w")
			if err != nil || way.Open || !strings.Contains(way.Why, c.why) || way.Session != c.session {
				t.Errorf("the way: %+v, %v", way, err)
			}
			if name == "it runs" {
				return
			}
			if _, err := r.Bring("w", session.Size{}); !errors.Is(err, ErrNoWay) || len(y.started) != 0 {
				t.Errorf("it started: %v, %v", y.started, err)
			}
		})
	}
}

package project

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLocate(t *testing.T) {
	projects := []Detail{
		{Project: Project{Name: "app"}, Worktrees: []Worktree{{Dir: "/p/app"}, {Dir: "/p/app/nested"}}},
		{Project: Project{Name: "other"}, Worktrees: []Worktree{{Dir: "/p/app-2"}}},
		{Project: Project{Name: "broken"}},
		{Project: Project{Name: "inside"}, Worktrees: []Worktree{{Dir: "/q/outer/inner"}}},
		{Project: Project{Name: "around"}, Worktrees: []Worktree{{Dir: "/q/outer"}}},
	}
	for dir, want := range map[string][2]int{
		"/p/app":            {0, 0},
		"/p/app/src":        {0, 0},
		"/p/app/nested/src": {0, 1},
		"/p/app-2":          {1, 0},
		"/p/app-22":         {-1, -1},
		"/p":                {-1, -1},
		"/q/outer/inner/x":  {3, 0},
		"/q/outer":          {4, 0},
		"/":                 {-1, -1},
	} {
		if i, j := Locate(dir, projects); [2]int{i, j} != want {
			t.Errorf("Locate(%s) = %d, %d, want %v", dir, i, j, want)
		}
	}
}

func TestLocateFollowsALink(t *testing.T) {
	real, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(real, link); err != nil {
		t.Fatal(err)
	}
	if i, j := Locate(link, []Detail{{Worktrees: []Worktree{{Dir: real}}}}); i != 0 || j != 0 {
		t.Errorf("Locate through a link: %d, %d", i, j)
	}
}

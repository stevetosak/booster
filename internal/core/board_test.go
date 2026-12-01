package core

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
)

// TestBoardOverSocket drives the Board API as the CLI does, with a stand-in
// for kalfa that counts its runs.
func TestBoardOverSocket(t *testing.T) {
	gittest.Isolate(t)
	app := gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	p, _, _ := startCore(t)
	c := NewClient(p)
	if _, err := c.AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	view := func(refresh bool, wantRuns string) {
		t.Helper()
		v, err := c.Board(context.Background(), refresh)
		if err != nil || len(v.Projects) != 1 || len(v.Projects[0].Tasks) != 1 {
			t.Fatalf("Board: %+v, %v", v, err)
		}
		if task := v.Projects[0].Tasks[0]; task.ID != "build" || task.Worktree != app {
			t.Errorf("Task: %+v", task)
		}
		runs, err := os.ReadFile(filepath.Join(p.Dir, "kalfa-runs"))
		if err != nil || string(runs) != wantRuns {
			t.Errorf("kalfa runs %q, %v, want %q", runs, err, wantRuns)
		}
	}
	view(false, "....")
	view(false, "....")
	view(true, "........")
}

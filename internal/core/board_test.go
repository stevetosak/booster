package core

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/stevetosak/booster/internal/board"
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
		if a := v.Agents; len(a.Agents) != 1 || a.Agents[0].Name != "kalfa" || len(a.Errors) != 0 {
			t.Errorf("Agents: %+v", a)
		}
		runs, err := os.ReadFile(filepath.Join(p.Dir, "kalfa-runs"))
		if err != nil || string(runs) != wantRuns {
			t.Errorf("kalfa runs %q, %v, want %q", runs, err, wantRuns)
		}
	}
	// Three runs for the Project, one for the personal layer, two for the
	// Agents and their threads; a test core does not nudge.
	view(false, "......")
	view(false, "......")
	view(true, "............")

	// The Agents tree comes from the same reads.
	var tree board.Tree
	if err := c.do(http.MethodGet, "/api/agents", nil, &tree); err != nil || len(tree.Agents) != 1 || tree.Agents[0].Name != "kalfa" || len(tree.Folders) != 0 {
		t.Errorf("the Agents tree: %+v, %v", tree, err)
	}
	view(false, "............")
	if err := c.do(http.MethodGet, "/api/agents?refresh=1", nil, &tree); err != nil {
		t.Error(err)
	}
	view(false, "..................")
}

package realpath

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
)

// TestOfTakesTheCaseOnTheDisk: git names a checkout so, whatever was typed.
func TestOfTakesTheCaseOnTheDisk(t *testing.T) {
	gittest.Isolate(t)
	dir := gittest.Repo(t, filepath.Join(gittest.Dir(t), "Projects", "App"))
	typed := filepath.Join(filepath.Dir(filepath.Dir(dir)), "projects", "app")
	if _, err := os.Stat(typed); err != nil {
		t.Skip("this disk tells the cases apart")
	}
	if got, err := Of(typed); err != nil || got != dir {
		t.Errorf("Of(%s) = %s, %v, want %s", typed, got, err, dir)
	}
	if git := strings.TrimSpace(gittest.Run(t, typed, "rev-parse", "--show-toplevel")); git != dir {
		t.Errorf("git names %s, and Of names %s", git, dir)
	}
}

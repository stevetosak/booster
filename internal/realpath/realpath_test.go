package realpath

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
)

func TestOf(t *testing.T) {
	base := gittest.Dir(t)
	dir := filepath.Join(base, "Projects", "app")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(base, "link")
	if err := os.Symlink(filepath.Join(base, "Projects"), link); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{dir, filepath.Join(link, "app"), filepath.Join(dir, "..", "app")} {
		if got, err := Of(path); err != nil || got != dir {
			t.Errorf("Of(%s) = %s, %v, want %s", path, got, err, dir)
		}
	}
	gone := filepath.Join(base, "gone")
	if got, err := Of(gone); err == nil {
		t.Errorf("a path that is not there: %s, want an error", got)
	}
	if got := Or(gone); got != gone {
		t.Errorf("Or(%s) = %s, want the path itself", gone, got)
	}
}

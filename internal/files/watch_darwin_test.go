package files

import (
	"fmt"
	"slices"
	"testing"
	"time"
)

// TestWatchSpendsNoMoreThanItsBudget: a folder too large to watch takes no open
// files, and the others are followed as before.
func TestWatchSpendsNoMoreThanItsBudget(t *testing.T) {
	files := map[string]string{"src/a.go": ""}
	for i := range 50 {
		files[fmt.Sprintf("large/%d.js", i)] = ""
	}
	c := checkout(t, files)
	w := newWatch(t)
	if w.budget < 1000 {
		t.Errorf("the watch may have %d files open", w.budget)
	}
	w.budget = 20
	w.Set(c, []string{"large", "src"})
	write(t, c, "large/1.js", "x")
	write(t, c, "src/a.go", "x")
	if got, ok := changes(w, 2*time.Second); !ok || !slices.Equal(got.Paths, []string{"src/a.go"}) {
		t.Errorf("changes: %+v %v, want only src/a.go", got, ok)
	}
	w.budget = 60 // the folder let go gives its files back
	w.Set(c, []string{"large"})
	write(t, c, "large/1.js", "y")
	if got, ok := changes(w, 2*time.Second); !ok || !slices.Equal(got.Paths, []string{"large/1.js"}) {
		t.Errorf("changes: %+v %v, want only large/1.js", got, ok)
	}
}

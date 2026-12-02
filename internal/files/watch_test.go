package files

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func newWatch(t *testing.T) *Watch {
	t.Helper()
	w, err := NewWatch()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(w.Close)
	return w
}

// changes waits for a report; none within the time gives false.
func changes(w *Watch, within time.Duration) (Changes, bool) {
	select {
	case <-w.Ready():
		return w.Take(), true
	case <-time.After(within):
		return Changes{}, false
	}
}

func write(t *testing.T, c Checkout, name, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(string(c), name), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestWatchReportsTheChangesOfItsFoldersAtOnce(t *testing.T) {
	c := checkout(t, map[string]string{"README.md": "", "src/a.go": "", ".github/ci.yml": "", "other/x.go": ""})
	w := newWatch(t)
	w.Set(c, []string{"", "src", ".github"})

	// An agent's step: several files in a burst, and one folder it does not watch.
	write(t, c, "src/a.go", "package a\n")
	write(t, c, "src/b.go", "package a\n")
	write(t, c, ".github/ci.yml", "on: push\n")
	write(t, c, "other/x.go", "package other\n")
	if err := os.Remove(filepath.Join(string(c), "README.md")); err != nil {
		t.Fatal(err)
	}
	got, ok := changes(w, 2*time.Second)
	want := []string{".github/ci.yml", "README.md", "src/a.go", "src/b.go"}
	if !ok || got.Dir != string(c) || got.All || !slices.Equal(got.Paths, want) {
		t.Fatalf("changes: %+v %v, want %v", got, ok, want)
	}
	if more, ok := changes(w, 3*settle); ok {
		t.Errorf("a second report for the same burst: %+v", more)
	}
}

func TestSetLetsGoOfTheFoldersItNoLongerNames(t *testing.T) {
	c := checkout(t, map[string]string{"src/a.go": "", "top.go": ""})
	w := newWatch(t)
	w.Set(c, []string{"src"})
	w.Set(c, []string{""})
	write(t, c, "src/a.go", "x")
	if got, ok := changes(w, 3*settle); ok {
		t.Fatalf("a folder let go still reports: %+v", got)
	}
	write(t, c, "top.go", "x")
	if got, ok := changes(w, 2*time.Second); !ok || !slices.Equal(got.Paths, []string{"top.go"}) {
		t.Fatalf("the new folder: %+v %v", got, ok)
	}
}

func TestWatchStaysInTheCheckout(t *testing.T) {
	c := checkout(t, map[string]string{"a.go": ""})
	outside := filepath.Join(filepath.Dir(string(c)), "elsewhere")
	if err := os.Mkdir(outside, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(string(c), "out")); err != nil {
		t.Fatal(err)
	}
	w := newWatch(t)
	w.Set(c, []string{"..", "out", "/tmp", "a.go"})
	if err := os.WriteFile(filepath.Join(outside, "x"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got, ok := changes(w, 3*settle); ok {
		t.Fatalf("a folder outside reports: %+v", got)
	}
}

func TestANewCheckoutDropsTheOldChanges(t *testing.T) {
	one := checkout(t, map[string]string{"a.go": ""})
	two := checkout(t, map[string]string{"b.go": ""})
	w := newWatch(t)
	w.Set(one, []string{""})
	write(t, one, "a.go", "x")
	time.Sleep(settle / 3) // the event is in, its report not yet
	w.Set(two, []string{""})
	write(t, two, "b.go", "x")
	got, ok := changes(w, 2*time.Second)
	if !ok || got.Dir != string(two) || !slices.Equal(got.Paths, []string{"b.go"}) {
		t.Fatalf("changes: %+v %v", got, ok)
	}
}

package watch

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestFolders: a file that comes, changes and goes is told of, also in a folder that
// was made or moved after the watch began; other files are not.
func TestFolders(t *testing.T) {
	root := t.TempDir()
	changed := make(chan struct{}, 100)
	f, err := NewFolders(func(name string) bool { return !strings.HasPrefix(name, ".") }, func() { changed <- struct{}{} })
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	one, two := filepath.Join(root, "one"), filepath.Join(root, "home", "two", "notes")
	set := func() { f.Set([]string{one, two}) }
	told := func(what string, want bool) {
		t.Helper()
		wait := 5 * time.Second
		if !want {
			wait = 4 * Settle
		}
		select {
		case <-changed:
			if !want {
				t.Errorf("%s is told of", what)
			}
		case <-time.After(wait):
			if want {
				t.Errorf("%s is not told of", what)
			}
		}
		for { // what comes late of the same change
			select {
			case <-changed:
				continue
			case <-time.After(3 * Settle):
			}
			break
		}
		set()
	}
	do := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	do(os.Mkdir(one, 0o700))
	set()
	path := filepath.Join(one, "a.json")
	do(os.WriteFile(path, []byte("1"), 0o600))
	told("a new file", true)
	do(os.WriteFile(path, []byte("2"), 0o600))
	told("a change", true)
	do(os.WriteFile(filepath.Join(one, ".a.json-1"), []byte("2"), 0o600))
	told("a file that is not whole yet", false)
	do(os.Rename(filepath.Join(one, ".a.json-1"), path))
	told("a whole one in its place", true)
	do(os.Remove(path))
	told("a removal", true)
	do(os.WriteFile(filepath.Join(root, "else"), nil, 0o600))
	told("a file beside the folders", false)

	for _, dir := range []string{filepath.Join(root, "home"), filepath.Join(root, "home", "two"), two} {
		do(os.Mkdir(dir, 0o700))
		told("the folder "+dir, true)
	}
	do(os.WriteFile(filepath.Join(two, "b.json"), nil, 0o600))
	told("a file in a folder that came later", true)
	do(os.RemoveAll(two))
	told("a folder that goes", true)
	do(os.Mkdir(two, 0o700))
	told("and comes again", true)

	f.Close()
	f.Set([]string{one}) // nothing after the end
}

package watch

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestASaveOfAMatchingFileCallsOnceAndOthersDoNot(t *testing.T) {
	dir := t.TempDir()
	calls := make(chan struct{}, 10)
	f, err := New(dir, func(name string) bool { return name == "a.json" }, func() { calls <- struct{}{} })
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	if err := os.WriteFile(filepath.Join(dir, "b.json"), []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	select {
	case <-calls:
		t.Fatal("a file that does not match called")
	case <-time.After(3 * Settle):
	}

	// A save as an editor does it: a new file, then a rename over the old one.
	tmp := filepath.Join(dir, ".a.json.tmp")
	for _, text := range []string{"{}", `{"x":1}`} {
		if err := os.WriteFile(tmp, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(tmp, filepath.Join(dir, "a.json")); err != nil {
			t.Fatal(err)
		}
	}
	select {
	case <-calls:
	case <-time.After(2 * time.Second):
		t.Fatal("no call after a save")
	}
	select {
	case <-calls:
		t.Fatal("a second call for one burst")
	case <-time.After(3 * Settle):
	}
}

func TestNoCallAfterClose(t *testing.T) {
	dir := t.TempDir()
	calls := make(chan struct{}, 1)
	f, err := New(dir, func(string) bool { return true }, func() { calls <- struct{}{} })
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "a"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	time.Sleep(Settle / 3)
	f.Close()
	select {
	case <-calls:
		t.Fatal("a call after Close")
	case <-time.After(3 * Settle):
	}
}

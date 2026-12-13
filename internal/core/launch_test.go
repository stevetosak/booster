package core

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// fakeCore is a booster binary whose `core` writes its argument and $X to out.
func fakeCore(t *testing.T, out string) string {
	t.Helper()
	self := filepath.Join(t.TempDir(), "booster")
	script := "#!/bin/sh\nprintf '%s %s' \"$1\" \"$X\" > " + out + "\n"
	if err := os.WriteFile(self, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return self
}

func TestStartForks(t *testing.T) {
	dir := t.TempDir()
	out := filepath.Join(dir, "out")
	logf, err := os.Create(filepath.Join(dir, "core.log"))
	if err != nil {
		t.Fatal(err)
	}
	defer logf.Close()
	l := Launch{Self: fakeCore(t, out), Env: []string{"X=1"}}
	if err := l.start(logf); err != nil {
		t.Fatal(err)
	}
	if got := waitFile(t, out); got != "core 1" {
		t.Errorf("the fork ran with %q, want %q", got, "core 1")
	}
	if logged, _ := os.ReadFile(logf.Name()); len(logged) > 0 {
		t.Errorf("core.log: %q, want nothing", logged)
	}
}

func waitFile(t *testing.T, path string) string {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if b, err := os.ReadFile(path); err == nil && len(b) > 0 {
			return string(b)
		}
	}
	t.Fatalf("%s was not written", path)
	return ""
}

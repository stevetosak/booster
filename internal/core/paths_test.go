package core

import (
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

// TestACoreWaitsForTheOneThatStops: the old core holds the lock and takes no
// calls any more.
func TestACoreWaitsForTheOneThatStops(t *testing.T) {
	p := PathsIn(coreDir(t))
	old, err := p.takeLock()
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		time.Sleep(4 * lockPoll)
		_ = old.Close()
	}()
	start := time.Now()
	lock, err := p.takeLock()
	if err != nil {
		t.Fatalf("after %s: %v", time.Since(start), err)
	}
	_ = lock.Close()
}

// TestTheSocketsLengthIsTheSystems: a path of maxSocket bytes is bound, and a
// longer one is refused with a reason.
func TestTheSocketsLengthIsTheSystems(t *testing.T) {
	base := coreDir(t)
	dir := func(socket int) string { // the folder whose socket's path has that length
		return filepath.Join(base, strings.Repeat("x", socket-len(base)-len("//core.sock")))
	}
	p := PathsIn(dir(maxSocket))
	if err := p.ensureDir(); err != nil {
		t.Fatal(err)
	}
	fd, err := syscall.Socket(syscall.AF_UNIX, syscall.SOCK_STREAM, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.Close(fd)
	if err := syscall.Bind(fd, &syscall.SockaddrUnix{Name: p.Socket}); err != nil {
		t.Errorf("bind a path of %d bytes: %v", len(p.Socket), err)
	}
	long := PathsIn(dir(maxSocket + 1))
	if err := long.ensureDir(); err == nil || !strings.Contains(err.Error(), "XDG_RUNTIME_DIR") {
		t.Errorf("a path of %d bytes: %v, want an error that says what helps", len(long.Socket), err)
	}
	if _, err := os.Stat(long.Dir); err == nil {
		t.Error("the folder was made for a socket that cannot be")
	}
}

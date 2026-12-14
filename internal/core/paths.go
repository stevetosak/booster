// Package core is booster's core: one process that outlives the window, owns
// the session host and serves one HTTP/WebSocket API on two listeners, a Unix
// socket for local tools and loopback TCP with a token for the window's page.
package core

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
)

// Paths are the core's files in its instance's runtime folder (mode 0700).
type Paths struct {
	Dir    string
	Socket string // the Unix listener (mode 0600)
	Info   string // Info as JSON (mode 0600)
	Lock   string // held while a core runs
	Log    string // the detached core's stdout and stderr, and how it was started
	Sort   string // the empty folder where the sort of Inbox runs
	Names  string // the empty folder where the names of the work are asked for
}

// Info tells the window how to reach the core's TCP listener.
type Info struct {
	Addr  string `json:"addr"`
	Token string `json:"token"`
	PID   int    `json:"pid"`
}

// PathsIn lays the core's files out in dir.
func PathsIn(dir string) Paths {
	return Paths{
		Dir:    dir,
		Socket: filepath.Join(dir, "core.sock"),
		Info:   filepath.Join(dir, "core.json"),
		Lock:   filepath.Join(dir, "core.lock"),
		Log:    filepath.Join(dir, "core.log"),
		Sort:   filepath.Join(dir, "sort"),
		Names:  filepath.Join(dir, "names"),
	}
}

// maxSocket is how long a Unix socket's path may be: 107 bytes on Linux, 103
// on macOS. The system says only "invalid argument" of a longer one.
const maxSocket = len(syscall.RawSockaddrUnix{}.Path) - 1

// ensureDir makes the runtime folder, and checks that it can hold the socket.
func (p Paths) ensureDir() error {
	if n := len(p.Socket); n > maxSocket {
		return fmt.Errorf("the path of the core's socket has %d bytes and the system takes %d: %s; a shorter XDG_RUNTIME_DIR or instance name helps", n, maxSocket, p.Socket)
	}
	if err := os.MkdirAll(p.Dir, 0o700); err != nil {
		return err
	}
	return os.Chmod(p.Dir, 0o700)
}

const (
	// lockWait is how long a core that starts waits for one that stops, which
	// takes no calls any more and holds the lock until the calls it has end
	// (Server.Stop gives them 2 s).
	lockWait = 5 * time.Second
	lockPoll = 50 * time.Millisecond
)

// takeLock takes the lock that makes a core the only one of its instance. It
// waits while the lock's holder does not answer, and returns ErrRunning for
// one that does. So the core that a window starts after booster stop takes
// over from the old one, also where no service manager tells the window that
// the old one still runs.
func (p Paths) takeLock() (*os.File, error) {
	lock, err := os.OpenFile(p.Lock, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	for deadline := time.Now().Add(lockWait); ; time.Sleep(lockPoll) {
		err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
		if err == nil {
			return lock, nil
		}
		if !errors.Is(err, syscall.EWOULDBLOCK) {
			_ = lock.Close()
			return nil, fmt.Errorf("the core's lock %s: %w", p.Lock, err)
		}
		if NewClient(p).Ping() == nil || time.Now().After(deadline) {
			_ = lock.Close()
			return nil, ErrRunning
		}
	}
}

// ReadInfo reads the running core's Info.
func ReadInfo(p Paths) (Info, error) {
	var info Info
	ok, err := jsonfile.Read(p.Info, &info)
	if err == nil && !ok {
		err = fmt.Errorf("no core info at %s", p.Info)
	}
	return info, err
}

func writeInfo(p Paths, info Info) error { return jsonfile.Write(p.Info, info) }

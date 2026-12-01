package ptyhost

import (
	"fmt"
	"runtime"
	"sync"
	"testing"

	"github.com/creack/pty"
	"golang.org/x/sys/unix"
)

// TestPTYWhileTheStackMoves: a PTY's terminal is its own, also when the
// garbage collector shrinks the goroutine's stack meanwhile. creack/pty 1.1.24
// loses what the kernel answers then, and opens /dev/pts/0, which is another
// terminal of the user.
func TestPTYWhileTheStackMoves(t *testing.T) {
	stop := make(chan struct{})
	var collector sync.WaitGroup
	collector.Go(func() {
		for {
			select {
			case <-stop:
				return
			default:
				runtime.GC()
			}
		}
	})
	defer collector.Wait()
	defer close(stop)

	var openers sync.WaitGroup
	for range 4 {
		openers.Go(func() {
			for range 1000 {
				fill(200) // the stack is now much larger than what is in use
				if err := openOwn(); err != nil {
					t.Error(err)
					return
				}
			}
		})
	}
	openers.Wait()
}

// fill makes the goroutine's stack hold depth large frames.
//
//go:noinline
func fill(depth int) byte {
	var frame [256]byte
	frame[depth%len(frame)] = 1
	if depth > 0 {
		frame[0] += fill(depth - 1)
	}
	return frame[0]
}

// openOwn opens a PTY and checks that its two ends belong together.
func openOwn() error {
	master, terminal, err := pty.Open()
	if err != nil {
		return err
	}
	defer master.Close()
	defer terminal.Close()
	n, err := unix.IoctlGetUint32(int(master.Fd()), unix.TIOCGPTN)
	if err != nil {
		return err
	}
	if want := fmt.Sprintf("/dev/pts/%d", n); terminal.Name() != want {
		return fmt.Errorf("the terminal of %s is %s", want, terminal.Name())
	}
	return nil
}

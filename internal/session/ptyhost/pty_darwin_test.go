package ptyhost

import (
	"errors"
	"fmt"
	"os"
	"syscall"

	"golang.org/x/sys/unix"
)

// eredriveopen is EREDRIVEOPEN of xnu's sys/errno.h, which no header for
// programs has.
const eredriveopen = -6

// lostRace reports that the open of a PTY met another open of the same free
// number. The kernel repeats such an open by itself, and gives its own error to
// the program when that did not help for long, as under the load of this test.
func lostRace(err error) bool {
	var errno syscall.Errno
	return errors.As(err, &errno) && int(errno) == eredriveopen
}

// terminalOf is the path of a PTY master's terminal: the two ends have the same
// minor device number, which the terminal's name has as three digits.
func terminalOf(master *os.File) (string, error) {
	info, err := master.Stat()
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("/dev/ttys%03d", unix.Minor(uint64(info.Sys().(*syscall.Stat_t).Rdev))), nil
}

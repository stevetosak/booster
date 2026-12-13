package ptyhost

import (
	"fmt"
	"os"
	"syscall"

	"golang.org/x/sys/unix"
)

// terminalOf is the path of a PTY master's terminal: the two ends have the same
// minor device number, which the terminal's name has as three digits.
func terminalOf(master *os.File) (string, error) {
	info, err := master.Stat()
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("/dev/ttys%03d", unix.Minor(uint64(info.Sys().(*syscall.Stat_t).Rdev))), nil
}

package ptyhost

import (
	"fmt"
	"os"

	"golang.org/x/sys/unix"
)

// terminalOf is the path of a PTY master's terminal, asked of the kernel.
func terminalOf(master *os.File) (string, error) {
	n, err := unix.IoctlGetUint32(int(master.Fd()), unix.TIOCGPTN)
	return fmt.Sprintf("/dev/pts/%d", n), err
}

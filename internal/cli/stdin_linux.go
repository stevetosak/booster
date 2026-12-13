package cli

import (
	"os"

	"golang.org/x/sys/unix"
)

// namelessFile is an empty file in memory.
func namelessFile() (*os.File, error) {
	fd, err := unix.MemfdCreate("statusline", unix.MFD_CLOEXEC)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(fd), "statusline"), nil
}

func dupStdin(fd int) error { return unix.Dup3(fd, 0, 0) } // Linux on arm64 has no dup2

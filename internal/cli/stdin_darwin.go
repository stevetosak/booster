package cli

import (
	"os"

	"golang.org/x/sys/unix"
)

// namelessFile is an empty file that is gone from its folder at once: macOS has
// no files in memory.
func namelessFile() (*os.File, error) {
	f, err := os.CreateTemp("", "booster-statusline-")
	if err != nil {
		return nil, err
	}
	if err := os.Remove(f.Name()); err != nil {
		_ = f.Close()
		return nil, err
	}
	return f, nil
}

func dupStdin(fd int) error { return unix.Dup2(fd, 0) }

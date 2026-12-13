package realpath

import (
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/unix"
)

// Of is the real path of a file or folder that exists. The file system of macOS
// finds ~/projects for ~/Projects, and filepath.EvalSymlinks keeps the case
// that was typed, so the kernel is asked for the path of the open file.
func Of(path string) (string, error) {
	fd, err := unix.Open(path, unix.O_EVTONLY|unix.O_CLOEXEC, 0)
	if err != nil {
		return filepath.EvalSymlinks(path) // a folder that may not be read still has a path
	}
	defer unix.Close(fd)
	var buf [unix.PathMax]byte
	if _, _, errno := unix.Syscall(unix.SYS_FCNTL, uintptr(fd), unix.F_GETPATH, uintptr(unsafe.Pointer(&buf[0]))); errno != 0 {
		return filepath.EvalSymlinks(path)
	}
	return unix.ByteSliceToString(buf[:]), nil
}

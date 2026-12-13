package ptyhost

import (
	"bytes"
	"encoding/binary"

	"golang.org/x/sys/unix"
)

// The states of sys/proc.h that a job of a shell can be in for long.
const (
	statStopped = 4 // SSTOP
	statZombie  = 5 // SZOMB
)

// processes are the processes that the system shows.
func processes() ([]process, error) {
	infos, err := unix.SysctlKinfoProcSlice("kern.proc.all")
	if err != nil {
		return nil, err
	}
	all := make([]process, 0, len(infos))
	for _, info := range infos {
		p := process{
			pid:        int(info.Proc.P_pid),
			parent:     int(info.Eproc.Ppid),
			group:      int(info.Eproc.Pgid),
			foreground: int(info.Eproc.Tpgid),
			state:      'S',
			name:       unix.ByteSliceToString(info.Proc.P_comm[:]),
		}
		switch info.Proc.P_stat {
		case statStopped:
			p.state = 'T'
		case statZombie:
			p.state = 'Z'
		}
		// The list names the session only by an address in the kernel. One that
		// ended meanwhile has none.
		p.session, _ = unix.Getsid(p.pid)
		all = append(all, p)
	}
	return all, nil
}

// argsOf are the arguments of a process, each with a NUL after it; "" when the
// system does not show them, as for a program that runs as another user.
func argsOf(pid int) string {
	raw, err := unix.SysctlRaw("kern.procargs2", pid)
	if err != nil {
		return ""
	}
	return parseArgs(raw)
}

// parseArgs takes the arguments out of kern.procargs2: their count, the
// program's path with one NUL or more after it, the arguments and then the
// environment, which is not for the list of commands.
func parseArgs(raw []byte) string {
	const countSize = 4
	if len(raw) < countSize {
		return ""
	}
	count := int(binary.NativeEndian.Uint32(raw))
	rest := raw[countSize:]
	path := bytes.IndexByte(rest, 0)
	if path < 0 {
		return ""
	}
	rest = bytes.TrimLeft(rest[path:], "\x00")
	end := 0
	for range count {
		n := bytes.IndexByte(rest[end:], 0)
		if n < 0 {
			return string(rest)
		}
		end += n + 1
	}
	return string(rest[:end])
}

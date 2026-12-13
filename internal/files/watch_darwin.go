package files

import (
	"math"
	"os"

	"golang.org/x/sys/unix"
)

// watchCost is how many files the watch of a folder keeps open: kqueue has no
// events by name, so each entry is opened, and the folder itself.
func watchCost(dir string) int {
	entries, _ := os.ReadDir(dir)
	return len(entries) + 1
}

// watchBudget leaves most of the files that the core may have open to its
// terminals, sockets and programs: a window's folders get a quarter.
func watchBudget() int {
	var limit unix.Rlimit
	if err := unix.Getrlimit(unix.RLIMIT_NOFILE, &limit); err != nil || limit.Cur > math.MaxInt32 {
		return math.MaxInt32
	}
	return int(limit.Cur / 4)
}

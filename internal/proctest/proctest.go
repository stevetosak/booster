// Package proctest tells tests whether a process they started indirectly still
// runs, on every system that has ps.
package proctest

import (
	"os/exec"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Running reports whether the process pid runs: it exists and is no zombie,
// which has ended and only waits to be collected.
func Running(t testing.TB, pid int) bool {
	t.Helper()
	out, err := exec.Command("ps", "-o", "stat=", "-p", strconv.Itoa(pid)).Output()
	if _, none := err.(*exec.ExitError); none {
		return false // ps knows no such process
	}
	if err != nil {
		t.Fatalf("ps: %v", err)
	}
	stat := strings.TrimSpace(string(out))
	return stat != "" && !strings.HasPrefix(stat, "Z")
}

// Gone reports whether the process pid ends within the time.
func Gone(t testing.TB, pid int, within time.Duration) bool {
	t.Helper()
	for deadline := time.Now().Add(within); Running(t, pid); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			return false
		}
	}
	return true
}

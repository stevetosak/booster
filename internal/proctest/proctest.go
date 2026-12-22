// Package proctest tells tests whether a process they started indirectly still
// runs and at which priority, on every system that has ps.
package proctest

import (
	"os/exec"
	"runtime"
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

// Lowered is the priority of what a process of priority nice starts step lower:
// Linux ends at 19, macOS at 20.
func Lowered(nice, step int) int {
	if runtime.GOOS == "darwin" {
		return min(nice+step, 20)
	}
	return min(nice+step, 19)
}

// Nice is the priority of the process pid, as nice(1) counts it: 0 is the
// normal one, and a higher number yields to it.
func Nice(t testing.TB, pid int) int {
	t.Helper()
	out, err := exec.Command("ps", "-o", "nice=", "-p", strconv.Itoa(pid)).Output()
	if err != nil {
		t.Fatalf("ps: %v", err)
	}
	nice, err := strconv.Atoi(strings.TrimSpace(string(out)))
	if err != nil {
		t.Fatalf("ps: %v", err)
	}
	return nice
}

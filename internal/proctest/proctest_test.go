package proctest

import (
	"os"
	"os/exec"
	"testing"
	"time"
)

func TestRunning(t *testing.T) {
	if !Running(t, os.Getpid()) {
		t.Error("the test itself does not run")
	}
	cmd := exec.Command("sleep", "60")
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	pid := cmd.Process.Pid
	if !Running(t, pid) || Gone(t, pid, 50*time.Millisecond) {
		t.Error("a program that runs is taken as ended")
	}
	_ = cmd.Process.Kill()
	if !Gone(t, pid, 2*time.Second) { // a zombie until Wait
		t.Error("a program that was killed is taken as running")
	}
	_ = cmd.Wait()
	if Running(t, pid) {
		t.Error("a program that was collected is taken as running")
	}
}

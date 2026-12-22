package priority_test

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/stevetosak/booster/internal/priority"
	"github.com/stevetosak/booster/internal/proctest"
)

// TestLower: the program and what it starts have the lower priority, and the
// program keeps its process id and gets its arguments as they were.
func TestLower(t *testing.T) {
	cmd := exec.Command("sh", "-c", `echo $$ $# "$2"; ps -o nice= -p $$; sh -c 'ps -o nice= -p $$; :'`, "name", "-n", "two  words")
	priority.Lower(cmd)
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	var pid, args, program, child int
	var first, second string
	if _, err := fmt.Sscan(string(out), &pid, &args, &first, &second, &program, &child); err != nil {
		t.Fatalf("output %q: %v", out, err)
	}
	if pid != cmd.Process.Pid || args != 2 || first != "two" || second != "words" {
		t.Errorf("output %q of the process %d", out, cmd.Process.Pid)
	}
	if want := proctest.Lowered(proctest.Nice(t, os.Getpid()), priority.Step); program != want || child != want {
		t.Errorf("nice %d, its child's %d, want %d", program, child, want)
	}
}

// TestLowerKeepsTheError: a program that does not exist fails at the start, and
// not later from within nice.
func TestLowerKeepsTheError(t *testing.T) {
	for _, program := range []string{"no-such-program", filepath.Join(t.TempDir(), "gone")} {
		cmd := exec.Command(program)
		priority.Lower(cmd)
		if err := cmd.Start(); !errors.Is(err, exec.ErrNotFound) && !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s: Start: %v", program, err)
			_ = cmd.Wait()
		}
	}
}

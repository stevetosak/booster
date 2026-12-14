// Package priority lets what booster starts for an agent yield the CPU: the
// desktop, booster's own window and core and the Operator's shells come first
// when the CPU is full, and nothing is lost when it is not.
package priority

import (
	"log"
	"os/exec"
	"strconv"
)

// Step is how much nicer than the core an agent's program is. At 10 a full CPU
// gives a program of the desktop nine times the time of an agent's, and an
// agent still answers beside a build of the Operator's; the README has the
// measurements.
const Step = 10

// Lower makes cmd, not started yet, run at the lower priority, with all that it
// will start. nice(1) sets it before the program runs, so nothing that the
// program starts can come before it, and then becomes the program: the process
// id and its group stay those of cmd. A program that does not exist fails at
// cmd.Start as without it.
func Lower(cmd *exec.Cmd) {
	if _, err := exec.LookPath(cmd.Path); err != nil {
		return // cmd.Start says why
	}
	nice, err := exec.LookPath("nice")
	if err != nil {
		log.Printf("%s runs at the normal priority: %v", cmd.Path, err)
		return
	}
	cmd.Args = append([]string{nice, "-n", strconv.Itoa(Step), cmd.Path}, cmd.Args[1:]...)
	cmd.Path = nice
}

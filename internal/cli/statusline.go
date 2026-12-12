package cli

import (
	"context"
	"fmt"
	"io"
	"os"
	"time"

	"golang.org/x/sys/unix"

	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/webviewgpu"
)

// tapTimeout bounds the report of a status line's input: the Operator's own
// line waits for it.
const tapTimeout = 300 * time.Millisecond

// runStatusLine passes the input of an agent's status line command on to the
// core and then becomes the Operator's own command, with the same input,
// environment and output. So their line shows as without booster, and what
// Claude Code does to the command (it ends one that a newer update overtakes)
// reaches theirs.
func runStatusLine(_ env, args []string) error {
	if len(args) != 1 || args[0] != "claude" {
		return usageError("usage: booster statusline claude")
	}
	input, err := io.ReadAll(os.Stdin)
	if err != nil {
		return err
	}
	status, err := agents.ReadClaudeStatus(input)
	if err == nil { // else the Operator's command still gets what came
		reportStatus(status, os.Getenv(agents.EnvSocket), os.Getenv(agents.EnvSession))
	}
	environ := webviewgpu.OriginalEnviron()
	command := agents.ClaudeStatusLine(status.Workspace.Project, environ)
	if command == "" {
		return nil
	}
	if err := setStdin(input); err != nil {
		return fmt.Errorf("the status line's input: %w", err)
	}
	// As Claude Code itself runs it.
	return unix.Exec("/bin/sh", []string{"/bin/sh", "-c", command}, environ)
}

func reportStatus(status agents.ClaudeStatus, socket, id string) {
	r, ok := status.Work()
	if !ok || socket == "" || id == "" { // not one of booster's sessions
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), tapTimeout)
	defer cancel()
	_ = core.NewClient(core.Paths{Socket: socket}).ReportWork(ctx, id, r)
}

// setStdin makes input this process's stdin, for the program it becomes: in a
// file in memory, since no goroutine is left then to fill a pipe.
func setStdin(input []byte) error {
	fd, err := unix.MemfdCreate("statusline", unix.MFD_CLOEXEC)
	if err != nil {
		return err
	}
	f := os.NewFile(uintptr(fd), "statusline")
	defer f.Close()
	if _, err := f.Write(input); err != nil {
		return err
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	return unix.Dup3(fd, 0, 0) // the copy stays open over the exec
}

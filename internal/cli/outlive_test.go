package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"

	"github.com/creack/pty"

	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/instance"
	"github.com/stevetosak/booster/internal/proctest"
	"github.com/stevetosak/booster/internal/session"
)

// startCoreAndWait is a program that starts a core as the window does, says its
// pid and waits to be ended. The core is this test's own binary, as booster.
func startCoreAndWait() {
	environ := slices.DeleteFunc(os.Environ(), func(kv string) bool { return strings.HasPrefix(kv, "TEST_RUN_STARTER=") })
	info, err := core.Ensure(env{inst: instance.Instance{Name: instance.Dev}}.paths(), core.Launch{Self: os.Args[0], Env: append(environ, "TEST_RUN_BOOSTER=1")})
	if err != nil {
		fmt.Println("failed:", err)
		os.Exit(1)
	}
	fmt.Println("core", info.PID)
	select {}
}

// starter runs startCoreAndWait on a terminal of its own and returns the
// core's pid, and what ends the starter as hard as a system does: its whole
// process group is killed and its terminal hangs up.
func starter(t *testing.T, environ []string) (pid int, end func()) {
	t.Helper()
	cmd := exec.Command(os.Args[0])
	cmd.Env = append(slices.Clone(environ), "TEST_RUN_STARTER=1")
	terminal, err := pty.Start(cmd)
	if err != nil {
		t.Fatal(err)
	}
	ended := false
	end = func() {
		if !ended {
			ended = true
			_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
			_ = cmd.Wait()
			_ = terminal.Close()
		}
	}
	t.Cleanup(end)
	if _, err := fmt.Fscanf(terminal, "core %d", &pid); err != nil {
		t.Fatalf("the starter says no core: %v", err)
	}
	return pid, end
}

// TestTheCoreOutlivesItsStarter: the core and what runs in its sessions live on
// when the program that started it ends, and after booster stop the next one
// starts a core again, at once.
func TestTheCoreOutlivesItsStarter(t *testing.T) {
	bash, err := exec.LookPath("bash")
	if err != nil {
		t.Fatal(err)
	}
	dir, err := os.MkdirTemp("", "core") // short: a Unix socket's path has a limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	environ := []string{"HOME=" + dir, "PATH=" + os.Getenv("PATH"), "SHELL=" + bash, "TERM=xterm", "XDG_RUNTIME_DIR=" + dir, "GORACE=atexit_sleep_ms=0"}
	paths := core.PathsIn(filepath.Join(dir, "booster-dev"))
	client := core.NewClient(paths)
	t.Cleanup(func() {
		_ = client.Shutdown()
		if t.Failed() {
			said, _ := os.ReadFile(paths.Log)
			t.Logf("the core said:\n%s", said)
		}
	})

	first, end := starter(t, environ)
	shell, err := client.Create(session.Spec{Kind: session.KindShell, Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := client.Prompt(shell.ID, session.Prompt{Text: "sleep 301", Submit: true}); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the shell runs its command", func() bool { return runs(t, paths, shell.ID, "sleep 301") })

	end()
	if info, err := core.ReadInfo(paths); err != nil || info.PID != first || client.Ping() != nil || !proctest.Running(t, first) {
		t.Fatalf("the core %d ended with its starter: %+v, %v", first, info, err)
	}
	if !runs(t, paths, shell.ID, "sleep 301") {
		t.Error("the shell's command ended with the core's starter")
	}

	if err := client.Shutdown(); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the core takes no calls any more", func() bool { return client.Ping() != nil })
	second, end := starter(t, environ) // while the old core may still hold its lock
	if second == first {
		t.Errorf("the second starter took the core %d, which stops", first)
	}
	end()
	if list, err := client.List(); err != nil || len(list) != 1 || list[0].ID != shell.ID {
		t.Errorf("the next core has the sessions %+v, %v, want the shell again", list, err)
	}
}

// runs reports whether the command runs in the session's shell, in the
// foreground.
func runs(t *testing.T, paths core.Paths, id, command string) bool {
	t.Helper()
	overSocket := &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return new(net.Dialer).DialContext(ctx, "unix", paths.Socket)
	}}}
	defer overSocket.CloseIdleConnections()
	resp, err := overSocket.Get("http://core/api/sessions/" + id + "/commands")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var got struct{ Commands []session.Command }
	if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
		t.Fatal(err)
	}
	return slices.Equal(got.Commands, []session.Command{{Line: command, State: session.CommandForeground}})
}

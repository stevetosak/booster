package ptyhost

import (
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/session"
)

// newTestShell starts a bash with a prompt, "ready>", which controls its jobs
// as the Operator's shell does, and reads and writes none of the user's files.
func newTestShell(t *testing.T) (*Host, session.Info) {
	t.Helper()
	h := New(Options{
		Programs: map[session.Kind]Program{session.KindShell: {Argv: []string{"bash", "--norc", "--noprofile", "-i"}, Env: []string{"HOME=" + t.TempDir(), "PS1=ready> "}}},
		Env:      os.Environ(),
	})
	t.Cleanup(h.Shutdown)
	info, err := h.Create(session.Spec{Kind: session.KindShell, Dir: t.TempDir(), Size: session.Size{Cols: 80, Rows: 10}})
	if err != nil {
		t.Fatal(err)
	}
	waitSnapshot(t, h, info.ID, "ready>").Detach()
	return h, info
}

func write(t *testing.T, h *Host, id, input string) {
	t.Helper()
	if err := h.Write(id, []byte(input)); err != nil {
		t.Fatal(err)
	}
}

// waitCommands waits until the shell runs these commands.
func waitCommands(t *testing.T, h *Host, id string, want ...session.Command) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		got, err := h.Commands(id)
		if err != nil {
			t.Fatal(err)
		}
		if slices.Equal(got, want) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("the shell runs %+v, want %+v", got, want)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestCommandsOfAShell(t *testing.T) {
	h, info := newTestShell(t)
	if got, err := h.Commands(info.ID); err != nil || len(got) > 0 {
		t.Fatalf("a shell at its prompt runs %+v, %v", got, err)
	}
	front := func(line string) session.Command {
		return session.Command{Line: line, State: session.CommandForeground}
	}

	write(t, h, info.ID, "sleep 301\r")
	waitCommands(t, h, info.ID, front("sleep 301"))
	write(t, h, info.ID, "\x03")
	waitCommands(t, h, info.ID)

	// The first one of a pipe ends at once, and the rest runs on.
	write(t, h, info.ID, "true | sleep 302\r")
	waitCommands(t, h, info.ID, front("sleep 302"))
	write(t, h, info.ID, "\x1a")
	stopped := session.Command{Line: "sleep 302", State: session.CommandStopped}
	waitCommands(t, h, info.ID, stopped)

	write(t, h, info.ID, "sleep 303 &\r")
	background := session.Command{Line: "sleep 303", State: session.CommandBackground}
	waitCommands(t, h, info.ID, stopped, background)
	write(t, h, info.ID, "sleep 304\r")
	waitCommands(t, h, info.ID, front("sleep 304"), stopped, background)
	write(t, h, info.ID, "\x03")
	waitCommands(t, h, info.ID, stopped, background)
	write(t, h, info.ID, "kill %1 %2\r")
	waitCommands(t, h, info.ID)

	if err := h.Close(info.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := h.Commands(info.ID); !errors.Is(err, session.ErrNoSession) {
		t.Errorf("the commands of a shell that ended: %v, want ErrNoSession", err)
	}
}

func TestJobsOf(t *testing.T) {
	const shell = 100
	at := func(foreground int) process {
		return process{pid: shell, parent: 1, group: shell, session: shell, foreground: foreground, state: 'S', name: "zsh"}
	}
	child := func(pid, group int, state rune) process {
		return process{pid: pid, parent: shell, group: group, session: shell, state: state}
	}
	other := process{pid: 50, parent: 1, group: 50, session: 50, state: 'S'}
	deep := process{pid: 130, parent: 120, group: 130, session: shell, state: 'S'}
	left := process{pid: 140, parent: shell, group: 140, session: 140, state: 'S'}
	for _, c := range []struct {
		name string
		all  []process
		want []job
	}{
		{"at its prompt", []process{other, at(shell)}, nil},
		{"a part of the shell itself", []process{at(shell), child(110, shell, 'S')}, nil},
		{"a job that ended", []process{at(shell), child(110, 110, 'Z')}, nil},
		{"a child with a session of its own", []process{at(shell), left}, nil},
		{"what a command started", []process{at(shell), deep}, nil},
		{"a pipe's first command", []process{child(111, 110, 'S'), at(110), child(110, 110, 'S')}, []job{{child(110, 110, 'S'), session.CommandForeground}}},
		{"a pipe whose first command ended", []process{at(110), child(110, 110, 'Z'), child(111, 110, 'S')}, []job{{child(111, 110, 'S'), session.CommandForeground}}},
		{"a command that the system does not show", []process{at(110)}, []job{{process{}, session.CommandForeground}}},
		{"jobs by their pid, after the foreground", []process{at(130), child(120, 120, 'T'), child(110, 110, 'R'), child(130, 130, 'S')},
			[]job{{child(130, 130, 'S'), session.CommandForeground}, {child(110, 110, 'R'), session.CommandBackground}, {child(120, 120, 'T'), session.CommandStopped}}},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got, err := jobsOf(shell, c.all); err != nil || !slices.Equal(got, c.want) {
				t.Errorf("got %+v, %v, want %+v", got, err, c.want)
			}
		})
	}
	for name, all := range map[string][]process{"not shown": {other}, "with no terminal": {at(-1)}} {
		if got, err := jobsOf(shell, all); err == nil {
			t.Errorf("a shell %s runs %+v, want an error", name, got)
		}
	}
}

func TestParseStat(t *testing.T) {
	got, err := parseStat("4242 (a (b) c) T 100 4240 100 34817 4250 4194304 120 0\n")
	if want := (process{pid: 4242, parent: 100, group: 4240, session: 100, foreground: 4250, state: 'T', name: "a (b) c"}); err != nil || got != want {
		t.Errorf("got %+v, %v, want %+v", got, err, want)
	}
	for _, stat := range []string{"", "4242 (cut", "4242 (cut) S 1"} {
		if got, err := parseStat(stat); err == nil {
			t.Errorf("%q gives %+v, want an error", stat, got)
		}
	}
}

func TestCommandLine(t *testing.T) {
	h, info := newTestShell(t)
	write(t, h, info.ID, "bash -c $'sleep 305\\n:' x '' 'two  words' "+strings.Repeat("y", 300)+"\r")
	deadline := time.Now().Add(5 * time.Second)
	for {
		got, err := h.Commands(info.ID)
		if err != nil {
			t.Fatal(err)
		}
		if len(got) == 1 && strings.HasPrefix(got[0].Line, "bash -c sleep 305 : x two words yyy") && strings.HasSuffix(got[0].Line, "y…") && len([]rune(got[0].Line)) == maxLine {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("the shell runs %+v", got)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

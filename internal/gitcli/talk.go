package gitcli

import (
	"bytes"
	"context"
	"errors"
	"os/exec"
	"regexp"
	"strings"
	"syscall"
	"time"
)

// Talk runs a git command that reaches a remote or writes, and gives what git
// said on stderr beside its progress, whose lines go to progress. It has no
// terminal, so git and ssh cannot ask in one that nobody sees: what would be
// asked is then an error with a reason.
func Talk(ctx context.Context, dir string, environ []string, progress func(string), args ...string) (said []string, err error) {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	cmd.Env = append(WithoutRepoEnv(environ), "GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=", "SSH_ASKPASS_REQUIRE=never")
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	// The whole group ends, git's own ssh too.
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = time.Second
	says := &saying{line: progress}
	cmd.Stderr = says
	err = cmd.Run()
	// An ssh that stays for the next connection (ControlPersist) can hold the pipe.
	if errors.Is(err, exec.ErrWaitDelay) && cmd.ProcessState.Success() {
		err = nil
	}
	_, _ = says.Write([]byte("\n"))
	return says.messages, err
}

// saying reads what git says on stderr: its progress, whose lines git writes
// over one another, and its messages.
type saying struct {
	line     func(string) // gets each line of the progress
	part     []byte       // a line that did not end yet
	over     bool         // the last line was written over, so the next one is of the progress too
	messages []string
}

// maxLine and maxMessages bound what a host can have the core keep.
const (
	maxLine     = 300
	maxMessages = 8
)

func (s *saying) Write(b []byte) (int, error) {
	for rest := b; len(rest) > 0; {
		i := bytes.IndexAny(rest, "\r\n")
		if i < 0 {
			s.keep(rest)
			break
		}
		s.keep(rest[:i])
		s.end(rest[i] == '\r')
		rest = rest[i+1:]
	}
	return len(b), nil
}

func (s *saying) keep(b []byte) {
	if room := maxLine - len(s.part); room > 0 {
		s.part = append(s.part, b[:min(room, len(b))]...)
	}
}

// percent is in each line of git's progress that counts to an end.
var percent = regexp.MustCompile(`\b\d{1,3}% \(\d+/\d+\)`)

// end takes the line that stands in part; over says that the next one is
// written over it.
func (s *saying) end(over bool) {
	text := clean(string(s.part))
	s.part = s.part[:0]
	progress := over || s.over || percent.MatchString(text)
	s.over = over
	switch {
	case text == "":
	case progress:
		s.line(text)
	default:
		if s.messages = append(s.messages, text); len(s.messages) > maxMessages {
			s.messages = s.messages[1:]
		}
	}
}

// escapes are a terminal's, which a host can send.
var escapes = regexp.MustCompile(`\x1b\[[0-9;]*[A-Za-z]`)

// clean is a line with nothing in it that only a terminal reads.
func clean(line string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < ' ' || r == 0x7f {
			return -1
		}
		return r
	}, escapes.ReplaceAllString(strings.ToValidUTF8(line, ""), "")))
}

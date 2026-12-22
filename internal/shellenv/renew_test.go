package shellenv

import (
	"os"
	"testing"
)

func renewFrom(t *testing.T, environ []string, path string) {
	t.Helper()
	t.Setenv("PATH", path)
	t.Cleanup(func() { renewed.Store(nil) })
	if err := Renew(environ, Timeout); err != nil {
		t.Fatal(err)
	}
}

const addsAFolder = "export PATH=\"/opt/new/bin:$PATH\"\neval \"$4\"\n"

func TestRenewTakesTheLoginShellsPath(t *testing.T) {
	environ := base(shell(t, addsAFolder))
	renewFrom(t, environ, "/usr/bin:/bin")
	const want = "/opt/new/bin:/usr/bin:/bin"
	if got := os.Getenv("PATH"); got != want {
		t.Errorf("the core's PATH: %s, want %s", got, want)
	}
	now := Current(environ)
	if Get(now, "PATH") != want || Get(now, "KEPT") != "as it was" || len(now) != len(environ) {
		t.Errorf("the children's environment: %q", now)
	}
	if Get(environ, "PATH") != "/usr/bin:/bin" {
		t.Error("the environment that was given changed")
	}
	if Current(nil) != nil {
		t.Error("nil means the environment of the process")
	}
}

func TestRenewKeepsThePathOfATerminal(t *testing.T) {
	renewFrom(t, append(base(shell(t, addsAFolder)), "TERM=xterm"), "/mine:/bin:/usr/bin")
	if got, want := os.Getenv("PATH"), "/mine:/bin:/usr/bin:/opt/new/bin"; got != want {
		t.Errorf("the PATH: %s, want %s", got, want)
	}
}

func TestRenewWithNothingNewOrAShellThatFailsChangesNothing(t *testing.T) {
	environ := base(shell(t, "eval \"$4\"\n"))
	renewFrom(t, environ, "/usr/bin:/bin")
	if err := Renew(base(shell(t, "exit 1\n")), Timeout); err == nil {
		t.Error("a shell that prints nothing: no error")
	}
	if got := os.Getenv("PATH"); got != "/usr/bin:/bin" {
		t.Errorf("the PATH: %s", got)
	}
	if renewed.Load() != nil {
		t.Error("the children get another PATH")
	}
}

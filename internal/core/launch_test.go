package core

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestUnitArgs(t *testing.T) {
	l := Launch{
		Self: "/opt/booster",
		Unit: "booster-dev-core",
		Env: []string{
			"PATH=/bin", "A=x\ny", "B=a=b", "C=", "_U9=1", // systemd takes these as they are
			"BASH_FUNC_f%%=() { true; }", "a.b=1", "1X=1", "BAD=\xff", "NOEQ", // it would refuse the unit for each
		},
	}
	args, skipped := l.unitArgs("/run/user/1000/booster-dev/core.log")
	want := []string{
		"--user", "--collect", "--quiet", "--same-dir",
		"--unit=booster-dev-core",
		"--description=booster core",
		"--property=StandardOutput=append:/run/user/1000/booster-dev/core.log",
		"--property=StandardError=append:/run/user/1000/booster-dev/core.log",
		"--setenv=PATH=/bin", "--setenv=A=x\ny", "--setenv=B=a=b", "--setenv=C=", "--setenv=_U9=1",
		"--", "/opt/booster", "core",
	}
	if !slices.Equal(args, want) {
		t.Errorf("args:\n%q\nwant\n%q", args, want)
	}
	if want := []string{"BASH_FUNC_f%%", "a.b", "1X", "BAD", "NOEQ"}; !slices.Equal(skipped, want) {
		t.Errorf("skipped %q, want %q", skipped, want)
	}
}

// fakeCore is a booster binary whose `core` writes its argument and $X to out.
func fakeCore(t *testing.T, out string) string {
	t.Helper()
	self := filepath.Join(t.TempDir(), "booster")
	script := "#!/bin/sh\nprintf '%s %s' \"$1\" \"$X\" > " + out + "\n"
	if err := os.WriteFile(self, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return self
}

func TestStartForks(t *testing.T) {
	for _, c := range []struct {
		name, unit, logged string
	}{
		{"no unit asked", "", ""},
		{"no systemd-run", "booster-test-core", "the core runs as a fork, not as the unit booster-test-core"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Setenv("PATH", t.TempDir()) // no systemd-run on it
			dir := t.TempDir()
			out := filepath.Join(dir, "out")
			logf, err := os.Create(filepath.Join(dir, "core.log"))
			if err != nil {
				t.Fatal(err)
			}
			defer logf.Close()

			l := Launch{Self: fakeCore(t, out), Env: []string{"X=1"}, Unit: c.unit}
			if err := l.start(logf); err != nil {
				t.Fatal(err)
			}
			if got := waitFile(t, out); got != "core 1" {
				t.Errorf("the fork ran with %q, want %q", got, "core 1")
			}
			logged, _ := os.ReadFile(logf.Name())
			if c.logged == "" && len(logged) > 0 || !strings.Contains(string(logged), c.logged) {
				t.Errorf("core.log: %q, want %q", logged, c.logged)
			}
		})
	}
}

func waitFile(t *testing.T, path string) string {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if b, err := os.ReadFile(path); err == nil && len(b) > 0 {
			return string(b)
		}
	}
	t.Fatalf("%s was not written", path)
	return ""
}

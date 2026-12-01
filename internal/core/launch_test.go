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

// fakeSystemctl puts a systemctl on PATH that reports the unit's states in
// turn, one per call, then inactive; it fails for any other unit. It returns
// the number of calls so far.
func fakeSystemctl(t *testing.T, unit string, states ...string) (calls func() int) {
	t.Helper()
	bin := t.TempDir()
	queue := filepath.Join(bin, "states")
	count := filepath.Join(bin, "calls")
	if err := os.WriteFile(queue, []byte(strings.Join(states, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	script := `#!/bin/sh
echo >> ` + count + `
[ "$*" = "--user show --property=ActiveState --value ` + unit + `.service" ] || exit 1
state=$(head -n 1 ` + queue + `)
sed -i 1d ` + queue + `
echo "${state:-inactive}"
`
	if err := os.WriteFile(filepath.Join(bin, "systemctl"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+":/usr/bin:/bin")
	return func() int {
		b, _ := os.ReadFile(count)
		return strings.Count(string(b), "\n")
	}
}

func TestSettleWaitsForTheUnitToEnd(t *testing.T) {
	calls := fakeSystemctl(t, "booster-test-core", "active", "deactivating", "deactivating")
	l := Launch{Unit: "booster-test-core"}
	ok, err := l.settle(func() bool { return false }, time.Now().Add(5*time.Second))
	if ok || err != nil {
		t.Fatalf("settle: %v, %v; want no core and no error", ok, err)
	}
	if got := calls(); got != 4 {
		t.Errorf("systemctl ran %d times, want 4: until the unit was inactive", got)
	}
}

func TestSettleTakesTheCoreThatStarts(t *testing.T) {
	fakeSystemctl(t, "booster-test-core", "activating", "active", "active", "active")
	l := Launch{Unit: "booster-test-core"}
	asked := 0
	ok, err := l.settle(func() bool { asked++; return asked == 2 }, time.Now().Add(5*time.Second))
	if !ok || err != nil {
		t.Fatalf("settle: %v, %v; want the core that answered", ok, err)
	}
}

func TestSettleGivesUpOnAUnitThatDoesNotAnswer(t *testing.T) {
	fakeSystemctl(t, "booster-test-core", slices.Repeat([]string{"active"}, 1000)...)
	l := Launch{Unit: "booster-test-core"}
	ok, err := l.settle(func() bool { return false }, time.Now().Add(200*time.Millisecond))
	if ok || err == nil || !strings.Contains(err.Error(), "booster-test-core") {
		t.Fatalf("settle: %v, %v; want an error that names the unit", ok, err)
	}
}

func TestSettleWithoutAUnit(t *testing.T) {
	for _, c := range []struct {
		name, unit string
	}{
		{"no unit asked", ""},
		{"systemctl fails", "booster-other-core"}, // the fake knows only booster-test-core
	} {
		t.Run(c.name, func(t *testing.T) {
			calls := fakeSystemctl(t, "booster-test-core", "active")
			l := Launch{Unit: c.unit}
			for _, answers := range []bool{false, true} {
				ok, err := l.settle(func() bool { return answers }, time.Now())
				if ok != answers || err != nil {
					t.Errorf("settle with a core that answers %v: %v, %v", answers, ok, err)
				}
			}
			if c.unit == "" && calls() != 0 {
				t.Errorf("systemctl ran %d times without a unit", calls())
			}
		})
	}
}

// TestEnsureTakesTheCoreOfAUnitThatStarts: a core that starts holds its unit
// before it answers; a second core started beside it would be a fork.
func TestEnsureTakesTheCoreOfAUnitThatStarts(t *testing.T) {
	fakeSystemctl(t, "booster-test-core", slices.Repeat([]string{"activating"}, 1000)...)
	dir := coreDir(t)
	out := filepath.Join(t.TempDir(), "out")
	l := Launch{Self: fakeCore(t, out), Unit: "booster-test-core"}
	type result struct {
		info Info
		err  error
	}
	done := make(chan result, 1)
	go func() {
		info, err := Ensure(PathsIn(dir), l)
		done <- result{info, err}
	}()
	time.Sleep(300 * time.Millisecond)
	startCoreAt(t, dir, func(any, string) {})
	r := <-done
	info, err := r.info, r.err
	if err != nil {
		t.Fatal(err)
	}
	if info.PID != os.Getpid() {
		t.Errorf("Ensure took core %d, want the test's core %d", info.PID, os.Getpid())
	}
	if _, err := os.Stat(out); err == nil {
		t.Error("Ensure started a second core beside the unit that starts")
	}
}

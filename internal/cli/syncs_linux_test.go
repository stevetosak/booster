package cli

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/bustest"
)

// sleepingCore is a core whose machine is told to sleep by a stand-in for logind.
func sleepingCore(t *testing.T, most time.Duration) (*syncingCore, *bustest.Logind) {
	t.Helper()
	c := newSyncingCore(t)
	bus := bustest.Start(t)
	c.environ = append(c.environ, "DBUS_SYSTEM_BUS_ADDRESS="+bus.Address)
	return c, bus.Logind(t, most)
}

func (c *syncingCore) stands(stand string) {
	c.t.Helper()
	eventually(c.t, "the stand is "+stand, func() bool { return c.view().Stand == stand })
}

// lastRun is the last run that the core asked kalfa for.
func (c *syncingCore) lastRun() string {
	ran := c.syncs()
	return ran[len(ran)-1]
}

// TestASleepWaitsForASync: a run that takes unfinished code too, before each sleep.
func TestASleepWaitsForASync(t *testing.T) {
	t.Parallel()
	c, logind := sleepingCore(t, 5*time.Second)
	c.start("-syncs")
	c.stands("on")
	eventually(t, "the run at the start", func() bool { return len(c.syncs()) == 2 })
	c.first("sleep 0.5")
	for n := range 2 {
		eventually(t, "the sleep is held", func() bool { return logind.Held(bustest.Sleep) == 1 })
		if waited := logind.Sleep(); waited < 500*time.Millisecond || waited > 4*time.Second {
			t.Errorf("the sleep waited %v for a run of 0.5 s", waited)
		}
		if got, want := c.lastRun(), "sync run --json --limit 4 --code"; got != want || len(c.syncs()) != 3+n {
			t.Errorf("kalfa ran %q, want %q as the last of %d", c.syncs(), want, 3+n)
		}
		logind.Wake()
	}
	eventually(t, "the lid is held", func() bool { return logind.Held(bustest.Sleep) == 1 && logind.Held(bustest.Lid) == 1 })
	had := len(c.syncs())
	if waited := logind.CloseLid(10 * time.Second); waited < 500*time.Millisecond || waited > 8*time.Second {
		t.Errorf("the lid waited %v for a run of 0.5 s", waited)
	}
	if got, want := c.lastRun(), "sync run --json --limit 20 --code"; got != want || len(c.syncs()) != had+1 {
		t.Errorf("kalfa ran %q, want %q once more", c.syncs(), want)
	}
}

// TestNoFaultOfKalfaHoldsTheSleep: one that worked at the core's start.
func TestNoFaultOfKalfaHoldsTheSleep(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		first string
		held  bool // the next sleep too
	}{
		"it hangs":       {"exec sleep 30", true},
		"it is old now":  {`echo "kalfa: unknown command 'sync'" >&2; exit 2`, false},
		"it fails":       {`echo "kalfa: the disk is full" >&2; exit 1`, true},
		"it is gone now": {"", false},
		"it is off now":  {`echo '{"schema":2,"syncs":false}'; exit`, false},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			core, logind := sleepingCore(t, 3*time.Second)
			core.start("-syncs")
			eventually(t, "the sleep is held", func() bool { return logind.Held(bustest.Sleep) == 1 && len(core.syncs()) == 2 })
			core.first(c.first)
			if c.first == "" {
				if err := os.Remove(filepath.Join(core.dir, "bin", "kalfa")); err != nil {
					t.Fatal(err)
				}
			}
			if waited := logind.Sleep(); waited >= 3*time.Second || logind.Held(bustest.Sleep) != 0 {
				t.Errorf("the sleep waited %v, want less than logind's 3 s", waited)
			}
			logind.Wake()
			if c.held {
				eventually(t, "the next sleep is held", func() bool { return logind.Held(bustest.Sleep) == 1 })
				return
			}
			time.Sleep(200 * time.Millisecond)
			if logind.Held(bustest.Sleep) != 0 {
				t.Error("the next sleep is held")
			}
		})
	}
}

// TestNoSyncHoldsNoSleep: a core with nothing to send takes no inhibitor.
func TestNoSyncHoldsNoSleep(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct{ says, stand, args string }{
		"a machine that does not sync": {`{"schema":2,"syncs":false}`, "off", "-syncs"},
		"an old kalfa":                 {"", "old", "-syncs"},
		"another instance":             {"", "off", ""},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			core, logind := sleepingCore(t, 5*time.Second)
			if c.says != "" {
				core.says(c.says)
			}
			if c.stand == "old" {
				script(t, filepath.Join(core.dir, "bin", "kalfa"), `echo "kalfa: unknown command '$1'" >&2; exit 2`+"\n")
			}
			core.start(strings.Fields(c.args)...)
			core.stands(c.stand)
			if waited := logind.Sleep(); waited > time.Second {
				t.Errorf("the sleep waited %v", waited)
			}
			logind.Wake()
			if got := logind.Taken(); len(got) != 0 {
				t.Errorf("the inhibitors: %q", got)
			}
		})
	}
}

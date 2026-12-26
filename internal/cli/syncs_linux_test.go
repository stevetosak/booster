package cli

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/godbus/dbus/v5"

	"github.com/stevetosak/booster/internal/bustest"
	"github.com/stevetosak/booster/internal/gittest"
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

// notices is a stand-in for the desktop, which writes down what it shows.
type notices struct{ said chan string }

func (n *notices) Notify(_ string, _ uint32, _, title, body string, _ []string, _ map[string]dbus.Variant, _ int32) (uint32, *dbus.Error) {
	n.said <- title + ": " + body
	return 7, nil
}

func (n *notices) CloseNotification(id uint32) *dbus.Error {
	n.said <- fmt.Sprintf("close %d", id)
	return nil
}

func (n *notices) want(t *testing.T, what, want string) {
	t.Helper()
	select {
	case got := <-n.said:
		if got != want {
			t.Fatalf("%s: the desktop got %q, want %q", what, got, want)
		}
	case <-time.After(10 * time.Second):
		t.Fatalf("%s: the desktop did not get %q", what, want)
	}
}

// TestAnOldKalfaIsToldOnceAndUpdated: three runs that the same block stops make one
// notification, a restart of the core makes none, and the click that updates kalfa has the
// machine in step with no other word.
func TestAnOldKalfaIsToldOnceAndUpdated(t *testing.T) {
	t.Parallel()
	c := newSyncingCore(t)
	bus := bustest.Start(t)
	desktop := &notices{said: make(chan string, 8)}
	bus.Serve(t, "org.freedesktop.Notifications", "/org/freedesktop/Notifications", map[string]any{"org.freedesktop.Notifications": desktop})
	c.environ = append(c.environ, "DBUS_SESSION_BUS_ADDRESS="+bus.Address, "GIT_CONFIG_GLOBAL=/dev/null", "GIT_CONFIG_NOSYSTEM=1")

	// kalfa runs from a checkout, whose build here is what says that the machine is in step.
	remote, checkout := gittest.Repo(t, filepath.Join(c.dir, "remote")), filepath.Join(c.dir, "kalfa")
	c.write("remote/.gitignore", "dist/\n")
	gittest.Run(t, remote, "add", ".")
	gittest.Run(t, remote, "commit", "-q", "-m", "kalfa")
	gittest.Run(t, c.dir, "clone", "-q", remote, checkout)
	if err := os.Mkdir(filepath.Join(checkout, "dist"), 0o755); err != nil {
		t.Fatal(err)
	}
	program := filepath.Join(checkout, "dist", "kalfa.mjs")
	if err := errors.Join(os.Rename(filepath.Join(c.dir, "bin", "kalfa"), program), os.Symlink(program, filepath.Join(c.dir, "bin", "kalfa"))); err != nil {
		t.Fatal(err)
	}
	c.write("new", `{"schema":2,"syncs":true,"state":"in-step","waiting":0}`)
	script(t, filepath.Join(c.dir, "bin", "npm"), `[ "$1" = ci ] || cp "`+c.dir+`/new" "`+c.dir+`/says"`+"\n")
	c.says(`{"schema":2,"syncs":true,"state":"blocked","waiting":1,"block":{"kind":"old-kalfa","reason":"the home has the form 9","since":"2026-12-26T20:00:00.000Z"}}`)

	const told = "The memory sync stands still: kalfa on this machine is too old. One click in booster updates it."
	client := c.run("-syncs")
	desktop.want(t, "the first run", told)
	window, _, err := websocket.Dial(t.Context(), "ws://"+c.info.Addr+"/api/events?token="+c.info.Token, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = window.CloseNow() }()
	for range 2 {
		had := len(c.syncs())
		if err := window.Write(t.Context(), websocket.MessageText, []byte(`{"type":"active"}`)); err != nil {
			t.Fatal(err)
		}
		eventually(t, "one more run", func() bool { return len(c.syncs()) > had })
	}
	if err := client.Shutdown(); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the core ends", func() bool { return client.Ping() != nil })
	had := len(c.syncs())
	c.run("-syncs")
	eventually(t, "the run of the next core", func() bool { return len(c.syncs()) > had+1 })
	select {
	case got := <-desktop.said:
		t.Fatalf("the desktop was told again: %q", got)
	case <-time.After(4 * time.Second): // more than a window has to show it
	}

	resp, err := http.Post("http://"+c.info.Addr+"/api/kalfa/update?token="+c.info.Token, "application/json", nil)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("the click: %v, %v", resp, err)
	}
	_ = resp.Body.Close()
	eventually(t, "the sync after the update", func() bool { v := c.view(); return v.Sync != nil && v.Sync.State == "in-step" })
}

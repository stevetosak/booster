package cli

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/instance"
	"github.com/stevetosak/booster/internal/realpath"
)

// syncingCore is a core with a stand-in for kalfa, whose one Project goes to the
// Operator's other machines.
type syncingCore struct {
	t       *testing.T
	dir     string
	environ []string
	info    core.Info
}

func newSyncingCore(t *testing.T) *syncingCore {
	t.Helper()
	dir, err := os.MkdirTemp("", "core") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	c := &syncingCore{t: t, dir: dir}
	c.says(`{"schema":2,"syncs":true,"state":"in-step","waiting":0,"old-kalfa-on":[]}`)
	if err := os.Mkdir(filepath.Join(dir, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	script(t, filepath.Join(dir, "bin", "kalfa"), `echo "$*" >> "`+dir+`/ran"
case "$1 $2" in
"sync run") if [ -e "`+dir+`/first" ]; then . "`+dir+`/first"; fi; exec cat "`+dir+`/says" ;;
"sync "*) exec cat "`+dir+`/says" ;;
"agents continue") # an old kalfa has no list
	if [ "$3" != --json ]; then . "`+dir+`/click"; exit; fi
	if [ -e "`+dir+`/works" ]; then exec cat "`+dir+`/works"; fi
	echo "kalfa agents: there is no command 'continue'" >&2; exit 2 ;;
"notes --all") echo '{"schema":1,"problems":[],"places":[]}' ;;
"notes "*) # the first folder is of no Project
	printf '{"schema":1,"problems":[],"places":[{"dir":"`+dir+`/local"}'
	shift 2
	for at; do [ "$at" = --json ] || printf ',{"key":"github.com/pier/app","dir":"`+dir+`/shared/notes","shared":true}'; done
	echo ']}' ;;
*) echo "kalfa: unknown command '$1'" >&2; exit 2 ;;
esac
`)
	c.environ = []string{"HOME=" + dir, "PATH=" + filepath.Join(dir, "bin") + ":/usr/bin:/bin", "SHELL=/bin/sh", "TERM=dumb", "XDG_RUNTIME_DIR=" + dir, "XDG_DATA_HOME=" + filepath.Join(dir, "data"),
		"DBUS_SESSION_BUS_ADDRESS=unix:path=/nowhere", "DBUS_SYSTEM_BUS_ADDRESS=unix:path=/nowhere", instance.EnvName + "=try", "TEST_RUN_BOOSTER=1", "GORACE=atexit_sleep_ms=0"}
	return c
}

// says has kalfa answer with a document from now on.
func (c *syncingCore) says(doc string) { c.t.Helper(); c.write("says", doc) }

// first has each run of kalfa's sync do a line of sh before it answers.
func (c *syncingCore) first(line string) { c.t.Helper(); c.write("first", line) }

func (c *syncingCore) write(name, doc string) {
	c.t.Helper()
	path := filepath.Join(c.dir, name)
	if err := os.WriteFile(path+".new", []byte(doc), 0o600); err != nil {
		c.t.Fatal(err)
	}
	if err := os.Rename(path+".new", path); err != nil {
		c.t.Fatal(err)
	}
}

// syncs are the commands of the sync that the core ran, but for the names of the machines.
func (c *syncingCore) syncs() []string {
	b, _ := os.ReadFile(filepath.Join(c.dir, "ran"))
	return slices.DeleteFunc(strings.Split(string(b), "\n"), func(line string) bool {
		return !strings.HasPrefix(line, "sync ") || strings.HasPrefix(line, "sync machines")
	})
}

func (c *syncingCore) start(args ...string) {
	c.t.Helper()
	if _, err := c.run(args...).CreateProject(filepath.Join(realpath.Or(c.dir), "app"), ""); err != nil {
		c.t.Fatal(err)
	}
}

// run starts a core as start does, with no Project.
func (c *syncingCore) run(args ...string) *core.Client {
	c.t.Helper()
	paths, client := runningCore(c.t, c.dir, "try", c.environ, args...)
	var err error
	if c.info, err = core.ReadInfo(paths); err != nil {
		c.t.Fatal(err)
	}
	return client
}

func (c *syncingCore) writesACard() {
	c.t.Helper()
	resp, err := http.Post("http://"+c.info.Addr+"/api/cards?token="+c.info.Token, "application/json", strings.NewReader(`{"project":"app","text":"why?"}`))
	if err != nil || resp.StatusCode != http.StatusOK {
		c.t.Fatalf("a card: %v, %v", resp, err)
	}
	_ = resp.Body.Close()
}

func (c *syncingCore) view() (v struct {
	Stand string
	Sync  *struct{ State string }
}) {
	c.t.Helper()
	resp, err := http.Get("http://" + c.info.Addr + "/api/sync?token=" + c.info.Token)
	if err != nil {
		c.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if err := json.NewDecoder(resp.Body).Decode(&v); err != nil {
		c.t.Fatal(err)
	}
	return v
}

// TestACoreSyncsByItself: at its start, after a card, and when the Operator comes to a
// window, which hears how the machine stands. No system bus is there, so no sleep waits.
func TestACoreSyncsByItself(t *testing.T) {
	t.Parallel()
	c := newSyncingCore(t)
	c.start("-syncs", "-kalfa-places")
	want := []string{"sync state --json", "sync run --json --limit 20 --code"}
	ran := func(what string) {
		t.Helper()
		eventually(t, what, func() bool { return len(c.syncs()) >= len(want) })
		if got := c.syncs(); !slices.Equal(got, want) {
			t.Fatalf("%s: kalfa ran %q, want %q", what, got, want)
		}
	}
	ran("the start")
	eventually(t, "the machine is in step", func() bool { v := c.view(); return v.Stand == "on" && v.Sync.State == "in-step" })

	c.says(`{"schema":2,"syncs":true,"state":"blocked","waiting":1,"block":{"kind":"old-kalfa","reason":"the home has the form 9","way-out":"update kalfa","since":"2026-12-26T20:00:00.000Z","files":[]},"old-kalfa-on":["desk"]}`)
	c.writesACard()
	want = append(want, want[1])
	ran("a card")

	window, _, err := websocket.Dial(t.Context(), "ws://"+c.info.Addr+"/api/events?token="+c.info.Token, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = window.CloseNow() }()
	hears := func(what, says string) {
		t.Helper()
		for {
			_, b, err := window.Read(t.Context())
			if err != nil {
				t.Fatalf("%s: %v", what, err)
			}
			if strings.HasPrefix(string(b), `{"type":"sync"`) && strings.TrimSpace(string(b)) == says {
				return
			}
		}
	}
	const blocked = `{"type":"sync","stand":"on","sync":{"state":"blocked","busy":%t,"waiting":1,"oldKalfaOn":["desk"],"codeHeld":[]},"block":{"kind":"old-kalfa","reason":"the home has the form 9","wayOut":"update kalfa","since":"2026-12-26T20:00:00Z","files":[],"shown":false},"machines":[]}`
	hears("the block", fmt.Sprintf(blocked, false))
	if err := window.Write(t.Context(), websocket.MessageText, []byte(`{"type":"active"}`)); err != nil {
		t.Fatal(err)
	}
	hears("a run that goes on", fmt.Sprintf(blocked, true))
	hears("its end", fmt.Sprintf(blocked, false))
	want = append(want, want[1])
	ran("the focus")
}

// away is how the core's API says that the work of the other machines stands.
type away struct {
	Stand  string
	Works  []struct{ ID string }
	Clicks []struct {
		Work    struct{ ID string }
		Came    *struct{ Session struct{ ID string } }
		Refused *struct{ Reason, Message string }
	}
}

func (c *syncingCore) away() (v away) {
	c.t.Helper()
	resp, err := http.Get("http://" + c.info.Addr + "/api/elsewhere?refresh=1&token=" + c.info.Token)
	if err != nil {
		c.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if err := json.NewDecoder(resp.Body).Decode(&v); err != nil {
		c.t.Fatal(err)
	}
	return v
}

// goesOn clicks on the work of the other machine.
func (c *syncingCore) goesOn() {
	c.t.Helper()
	resp, err := http.Post("http://"+c.info.Addr+"/api/elsewhere/continue?token="+c.info.Token, "application/json", strings.NewReader(`{"project":"github.com/pier/app","task":"feat-tides"}`))
	if err != nil || resp.StatusCode != http.StatusOK {
		c.t.Fatalf("a click: %v, %v", resp, err)
	}
	_ = resp.Body.Close()
}

// TestTheWorkOfAnotherMachineGoesOnHere: the list comes with the sync, a click that is
// refused leaves the work there, and the same click again brings it.
func TestTheWorkOfAnotherMachineGoesOnHere(t *testing.T) {
	t.Parallel()
	c := newSyncingCore(t)
	c.start("-syncs")
	eventually(t, "a kalfa with no list", func() bool { return c.away().Stand == "old" })

	c.write("works", `{"schema":2,"syncs":true,"machine":"desk","tasks":[{"id":"feat-tides","project":"github.com/pier/app","role":"worker","goal":"g","from":{"machine":"macbook"}}],"problems":[]}`)
	eventually(t, "the list", func() bool { v := c.away(); return v.Stand == "on" && len(v.Works) == 1 })

	c.write("click", `echo '{"schema":2,"action":"continue","refused":{"reason":"offline","message":"the remote did not answer"}}'; exit 1`)
	c.goesOn()
	eventually(t, "the refusal", func() bool { v := c.away(); return len(v.Clicks) == 1 && v.Clicks[0].Refused != nil })
	if v := c.away(); v.Clicks[0].Refused.Reason != "offline" || v.Clicks[0].Work.ID != "feat-tides" || len(v.Works) != 1 {
		t.Errorf("after a refusal: %+v", v)
	}

	c.write("click", `echo "$*" > "`+c.dir+`/clicked"; echo '{"schema":2,"syncs":true,"machine":"desk","tasks":[],"problems":[]}' > "`+c.dir+`/works"
echo '{"schema":2,"action":"continue","from":"macbook","how":"started","session":{"host":"booster","id":"cccc3333"},"notes":[]}'`)
	c.goesOn()
	eventually(t, "the work is here", func() bool { v := c.away(); return len(v.Clicks) == 1 && v.Clicks[0].Came != nil && len(v.Works) == 0 })
	if b, _ := os.ReadFile(filepath.Join(c.dir, "clicked")); strings.TrimSpace(string(b)) != "agents continue feat-tides --project github.com/pier/app --json" {
		t.Errorf("kalfa ran %q", b)
	}
}

// TestAnotherInstanceStartsNoSync: only the main one does, or one that is told to and has
// a data folder of its own. So no build that is tried out reaches the Operator's memory.
func TestAnotherInstanceStartsNoSync(t *testing.T) {
	t.Parallel()
	c := newSyncingCore(t)
	c.start("-kalfa-places")
	c.writesACard()
	eventually(t, "the card lies in the shared home", func() bool {
		files, _ := filepath.Glob(filepath.Join(c.dir, "shared", "notes", "*.json"))
		return len(files) == 1
	})
	if v := c.view(); v.Stand != "off" || v.Sync != nil {
		t.Errorf("it says %+v, want off", v)
	}
	if got := c.syncs(); len(got) != 0 {
		t.Errorf("kalfa ran %q", got)
	}

	cmd := exec.Command(os.Args[0], "core", "-syncs")
	cmd.Env = append(c.environ, "XDG_DATA_HOME="+filepath.Join(c.dir, ".local", "share"), instance.EnvName+"=other")
	if out, err := cmd.CombinedOutput(); err == nil || !strings.Contains(string(out), "no data folder of its own") {
		t.Errorf("with the Operator's own data folder: %v, %s", err, out)
	}
}

// TestATrialHoldsNoSleep of the real machine: it does with a system bus of its own alone.
func TestATrialHoldsNoSleep(t *testing.T) {
	for _, c := range []struct {
		inst, bus string
		want      bool
	}{
		{instance.Main, "", true},
		{"try", "", false},
		{instance.Dev, "", false},
		{"try", "unix:path=/nowhere", true},
	} {
		t.Setenv("DBUS_SYSTEM_BUS_ADDRESS", c.bus)
		if got := holdsSleep(instance.Instance{Name: c.inst}); got != c.want {
			t.Errorf("%s with the bus %q: %v, want %v", c.inst, c.bus, got, c.want)
		}
	}
}

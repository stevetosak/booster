package desktop

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"

	"github.com/stevetosak/booster/internal/attention"
)

// busConfig is of a bus that starts no service by itself.
const busConfig = `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:tmpdir=/tmp</listen>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>`

// privateBus starts a bus of its own, so that no test reaches the desktop.
func privateBus(t *testing.T) (dial func() (*dbus.Conn, error)) {
	t.Helper()
	config := filepath.Join(t.TempDir(), "bus.conf")
	if err := os.WriteFile(config, []byte(busConfig), 0o600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("dbus-daemon", "--config-file="+config, "--nofork", "--nopidfile", "--print-address")
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = cmd.Process.Kill(); _ = cmd.Wait() })
	address, err := bufio.NewReader(out).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	return func() (*dbus.Conn, error) { return dbus.Connect(strings.TrimSpace(address)) }
}

// server is a desktop's notification service. It logs each call as a line.
type server struct {
	bus   *dbus.Conn
	calls chan string
	next  uint32
}

func startServer(t *testing.T, dial func() (*dbus.Conn, error)) *server {
	t.Helper()
	bus, err := dial()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = bus.Close() })
	s := &server{bus: bus, calls: make(chan string, 16), next: 40}
	if err := bus.Export(s, path, service); err != nil {
		t.Fatal(err)
	}
	if r, err := bus.RequestName(service, dbus.NameFlagDoNotQueue); err != nil || r != dbus.RequestNameReplyPrimaryOwner {
		t.Fatalf("the service's name: %v, %v", r, err)
	}
	return s
}

func (s *server) Notify(app string, replaces uint32, icon, title, body string, actions []string, hints map[string]dbus.Variant, expire int32) (uint32, *dbus.Error) {
	id := replaces
	if id == 0 {
		s.next++
		id = s.next
	}
	resident := ""
	if hints["resident"].Value() == true {
		resident = " resident"
	}
	s.calls <- fmt.Sprintf("show %d over %d: %s | %s %q entry %v sound %v quiet %v%s", id, replaces, title, body, actions,
		hints["desktop-entry"].Value(), hints["sound-name"].Value(), hints["suppress-sound"].Value(), resident)
	return id, nil
}

func (s *server) CloseNotification(id uint32) *dbus.Error {
	s.calls <- fmt.Sprintf("close %d", id)
	return nil
}

func (s *server) emit(t *testing.T, member string, args ...any) {
	t.Helper()
	if err := s.bus.Emit(path, service+"."+member, args...); err != nil {
		t.Fatal(err)
	}
}

func (s *server) expect(t *testing.T, want string) {
	t.Helper()
	select {
	case got := <-s.calls:
		if got != want {
			t.Fatalf("the desktop got\n%s\nwant\n%s", got, want)
		}
	case <-time.After(5 * time.Second):
		t.Fatalf("the desktop did not get %q", want)
	}
}

func start(t *testing.T, dial func() (*dbus.Conn, error)) (*Notifications, chan attention.Subject) {
	t.Helper()
	opened := make(chan attention.Subject, 4)
	n := newOn("booster-test", func(about attention.Subject) { opened <- about }, dial)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); n.Run(ctx) }()
	t.Cleanup(func() { cancel(); <-done })
	return n, opened
}

func expectOpen(t *testing.T, opened <-chan attention.Subject, want attention.Subject) {
	t.Helper()
	select {
	case got := <-opened:
		if got != want {
			t.Fatalf("opened %+v, want %+v", got, want)
		}
	case <-time.After(5 * time.Second):
		t.Fatalf("%+v was not opened", want)
	}
}

const (
	waits = `["default" "Open"] entry booster-test sound message-new-instant quiet <nil>`
	ended = `["default" "Open"] entry booster-test sound <nil> quiet true`
)

func TestNotifications(t *testing.T) {
	dial := privateBus(t)
	s := startServer(t, dial)
	n, opened := start(t, dial)

	n.Show(attention.Notice{About: attention.Subject{Session: "a"}, Title: "app · x <y>", Body: "waits: a < b & c", Urgent: true})
	s.expect(t, "show 41 over 0: app · x <y> | waits: a &lt; b &amp; c "+waits)
	n.Show(attention.Notice{About: attention.Subject{Session: "b"}, Title: "b", Body: "ended"})
	s.expect(t, "show 42 over 0: b | ended "+ended)
	n.Show(attention.Notice{About: attention.Subject{Session: "a"}, Title: "a", Body: "ended"})
	s.expect(t, "show 41 over 41: a | ended "+ended)

	s.emit(t, "ActionInvoked", uint32(7), "default") // another program's
	s.emit(t, "ActionInvoked", uint32(42), "other")
	s.emit(t, "ActionInvoked", uint32(42), "default")
	expectOpen(t, opened, attention.Subject{Session: "b"})

	n.Withdraw(attention.Subject{Session: "a"})
	s.expect(t, "close 41")
	n.Withdraw(attention.Subject{Session: "a"}) // gone already
	n.Withdraw(attention.Subject{Session: "none"})

	s.emit(t, "NotificationClosed", uint32(42), uint32(2))
	s.emit(t, "ActionInvoked", uint32(42), "default") // of a closed one
	// A later notice is a new one, not one in the place of the closed one.
	time.Sleep(100 * time.Millisecond)
	n.Show(attention.Notice{About: attention.Subject{Session: "b"}, Title: "b", Body: "again"})
	s.expect(t, "show 43 over 0: b | again "+ended)
	// One of no session opens nothing and takes no other's place.
	for _, want := range []string{"show 44 over 0: c", "show 45 over 0: c"} {
		n.Show(attention.Notice{Title: "c", Body: "lost", Urgent: true})
		s.expect(t, want+` | lost [] entry booster-test sound message-new-instant quiet <nil>`)
	}
	s.emit(t, "ActionInvoked", uint32(44), "default")
	if len(opened) > 0 {
		t.Errorf("opened %+v", <-opened)
	}
}

// TestResults: the notice of a result stays beside the others of its session,
// and the desktop keeps it until it is withdrawn.
func TestResults(t *testing.T) {
	dial := privateBus(t)
	s := startServer(t, dial)
	n, opened := start(t, dial)
	main, other := attention.Subject{Agent: "shop"}, attention.Subject{Session: "a", Agent: "shop"}

	n.Show(attention.Notice{About: attention.Subject{Session: "a"}, Title: "a", Body: "waits", Urgent: true})
	s.expect(t, "show 41 over 0: a | waits "+waits)
	n.Show(attention.Notice{About: other, Title: "a", Body: "A result waits: <b>fix</b> & more"})
	s.expect(t, "show 42 over 0: a | A result waits: &lt;b&gt;fix&lt;/b&gt; &amp; more "+ended+" resident")
	n.Show(attention.Notice{About: main, Title: "shop", Body: "A result waits: x"})
	s.expect(t, "show 43 over 0: shop | A result waits: x "+ended+" resident")
	n.Show(attention.Notice{About: other, Title: "a", Body: "2 results wait"})
	s.expect(t, "show 42 over 42: a | 2 results wait "+ended+" resident")

	s.emit(t, "ActionInvoked", uint32(43), "default")
	expectOpen(t, opened, main)
	s.emit(t, "ActionInvoked", uint32(42), "default")
	expectOpen(t, opened, other)
	n.Withdraw(attention.Subject{Session: "a"})
	s.expect(t, "close 41")
	n.Withdraw(other)
	s.expect(t, "close 42")
	n.Withdraw(main)
	s.expect(t, "close 43")
}

// TestWithoutABus: notices are lost, and nothing else is.
func TestWithoutABus(t *testing.T) {
	tried := make(chan struct{}, 4)
	n, _ := start(t, func() (*dbus.Conn, error) { tried <- struct{}{}; return nil, fmt.Errorf("no bus") })
	for range 2 { // it tries again for each
		n.Show(attention.Notice{About: attention.Subject{Session: "a"}})
		select {
		case <-tried:
		case <-time.After(5 * time.Second):
			t.Fatal("the bus was not tried")
		}
	}
	n.Withdraw(attention.Subject{Session: "a"})
}

// TestAfterTheBusBroke: the next notice connects again.
func TestAfterTheBusBroke(t *testing.T) {
	dial := privateBus(t)
	s := startServer(t, dial)
	var last *dbus.Conn
	dialed := make(chan struct{}, 4)
	n, _ := start(t, func() (*dbus.Conn, error) {
		c, err := dial()
		last = c
		dialed <- struct{}{}
		return c, err
	})
	n.Show(attention.Notice{About: attention.Subject{Session: "a"}, Title: "a", Body: "1"})
	s.expect(t, "show 41 over 0: a | 1 "+ended)
	<-dialed
	_ = last.Close()
	time.Sleep(100 * time.Millisecond)
	n.Show(attention.Notice{About: attention.Subject{Session: "a"}, Title: "a", Body: "2"})
	s.expect(t, "show 42 over 0: a | 2 "+ended)
}

// TestABusThatDoesNotAnswer: the watcher is not held up.
func TestABusThatDoesNotAnswer(t *testing.T) {
	n := newOn("x", func(attention.Subject) {}, nil) // Run does not run
	done := make(chan struct{})
	go func() {
		defer close(done)
		for range 2 * queueSize {
			n.Show(attention.Notice{About: attention.Subject{Session: "a"}})
		}
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Show blocks")
	}
}

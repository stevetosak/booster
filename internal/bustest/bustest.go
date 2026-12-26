// Package bustest gives tests a D-Bus bus of their own, so that none reaches the
// desktop or the system, and a stand-in for logind on it.
package bustest

import (
	"bufio"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/godbus/dbus/v5"
)

// config is of a bus that starts no service by itself.
const config = `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:tmpdir=/tmp</listen>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>`

// Bus is a bus that runs until the test ends, or until Stop.
type Bus struct {
	Address string
	Stop    func()
}

// Start starts a Bus.
func Start(t testing.TB) *Bus {
	t.Helper()
	file := filepath.Join(t.TempDir(), "bus.conf")
	if err := os.WriteFile(file, []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("dbus-daemon", "--config-file="+file, "--nofork", "--nopidfile", "--print-address")
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	stop := func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }
	t.Cleanup(stop)
	address, err := bufio.NewReader(out).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	return &Bus{Address: strings.TrimSpace(address), Stop: stop}
}

// Dial makes a connection to the bus.
func (b *Bus) Dial(opts ...dbus.ConnOption) (*dbus.Conn, error) {
	return dbus.Connect(b.Address, opts...)
}

// Serve gives the bus a service with one object.
func (b *Bus) Serve(t testing.TB, name string, path dbus.ObjectPath, methods map[string]any) *dbus.Conn {
	t.Helper()
	bus, err := b.Dial()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = bus.Close() })
	for iface, has := range methods {
		if err := bus.Export(has, path, iface); err != nil {
			t.Fatal(err)
		}
	}
	if r, err := bus.RequestName(name, dbus.NameFlagDoNotQueue); err != nil || r != dbus.RequestNameReplyPrimaryOwner {
		t.Fatalf("the name %s: %v, %v", name, r, err)
	}
	return bus
}

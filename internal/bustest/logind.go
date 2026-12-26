package bustest

import (
	"io"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"
)

const (
	loginService = "org.freedesktop.login1"
	loginPath    = dbus.ObjectPath("/org/freedesktop/login1")
	loginManager = loginService + ".Manager"
)

// Logind is a stand-in for systemd's login service: its delay inhibitors for a sleep,
// and the signal before and after one. No machine sleeps.
type Logind struct {
	t    testing.TB
	bus  *dbus.Conn
	most time.Duration
	over chan struct{} // the test has ended

	mu        sync.Mutex
	preparing bool
	refuses   bool
	held      int
	taken     []string
}

// Logind starts the stand-in, which has a sleep wait for most at the most.
func (b *Bus) Logind(t testing.TB, most time.Duration) *Logind {
	t.Helper()
	l := &Logind{t: t, most: most, over: make(chan struct{})}
	t.Cleanup(func() { close(l.over) })
	l.mu.Lock() // no call is answered before the connection is known
	defer l.mu.Unlock()
	l.bus = b.Serve(t, loginService, loginPath, map[string]any{loginManager: login{l}, "org.freedesktop.DBus.Properties": login{l}})
	return l
}

// Refuse has the stand-in give no inhibitor from now on, as without the permission.
func (l *Logind) Refuse(refuse bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.refuses = refuse
}

// Held is how many inhibitors are held now.
func (l *Logind) Held() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.held
}

// Taken are the inhibitors that were given so far, each as what it is for, whose it is
// and its mode.
func (l *Logind) Taken() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return append([]string{}, l.taken...)
}

// Sleep tells of a sleep, and gives how long it waited for the inhibitors.
func (l *Logind) Sleep() time.Duration {
	l.t.Helper()
	began := time.Now()
	l.prepare(true)
	for l.Held() > 0 && time.Since(began) < l.most {
		time.Sleep(time.Millisecond)
	}
	return time.Since(began)
}

// Wake tells that the sleep is over.
func (l *Logind) Wake() {
	l.t.Helper()
	l.prepare(false)
}

func (l *Logind) prepare(sleep bool) {
	l.t.Helper()
	l.mu.Lock()
	l.preparing = sleep
	l.mu.Unlock()
	if err := l.bus.Emit(loginPath, loginManager+".PrepareForSleep", sleep); err != nil {
		l.t.Fatal(err)
	}
}

// login has the methods that the bus calls.
type login struct{ l *Logind }

func (m login) Get(iface, name string) (dbus.Variant, *dbus.Error) {
	if iface != loginManager || name != "InhibitDelayMaxUSec" {
		return dbus.Variant{}, dbus.NewError("org.freedesktop.DBus.Error.UnknownProperty", nil)
	}
	return dbus.MakeVariant(uint64(m.l.most / time.Microsecond)), nil
}

// Inhibit gives one end of a pipe, whose other end tells when it was closed. It sends the
// answer by itself, since its own copy of that end has to be closed after that.
func (m login) Inhibit(call dbus.Message, what, who, why, mode string) (dbus.UnixFD, *dbus.Error) {
	l := m.l
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.refuses {
		return 0, dbus.NewError("org.freedesktop.DBus.Error.AccessDenied", []any{"Permission denied"})
	}
	if l.preparing {
		return 0, dbus.NewError(loginService+".OperationInProgress", []any{"The operation inhibition has been requested for is already running"})
	}
	ours, theirs, err := os.Pipe()
	if err != nil {
		return 0, dbus.MakeFailedError(err)
	}
	fd := dbus.UnixFD(theirs.Fd())
	l.bus.Send(&dbus.Message{
		Type: dbus.TypeMethodReply,
		Headers: map[dbus.HeaderField]dbus.Variant{
			dbus.FieldDestination: call.Headers[dbus.FieldSender],
			dbus.FieldReplySerial: dbus.MakeVariant(call.Serial()),
			dbus.FieldSignature:   dbus.MakeVariant(dbus.SignatureOf(fd)),
		},
		Body: []any{fd},
	}, nil)
	_ = theirs.Close()
	l.held++
	l.taken = append(l.taken, what+" "+who+" "+mode)
	go func() {
		_, _ = io.Copy(io.Discard, ours)
		_ = ours.Close()
		l.mu.Lock()
		defer l.mu.Unlock()
		l.held--
	}()
	l.mu.Unlock()
	<-l.over // godbus answers once more when this returns
	l.mu.Lock()
	return 0, nil
}

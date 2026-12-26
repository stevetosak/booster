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

	// What an inhibitor is for.
	Sleep = "sleep"
	Lid   = "handle-lid-switch"
)

// Logind is a stand-in for systemd's login service: its inhibitors for a sleep and for
// the lid, and the signal before and after a sleep. No machine sleeps.
type Logind struct {
	t    testing.TB
	bus  *dbus.Conn
	most time.Duration
	over chan struct{} // the test has ended

	mu        sync.Mutex
	preparing bool
	closed    bool            // the lid
	refuses   map[string]bool // by what an inhibitor is for
	late      time.Duration   // how long an inhibitor for the lid takes
	held      map[string]int  // the same
	taken     []string
}

// Logind starts the stand-in, which has a sleep wait for most at the most.
func (b *Bus) Logind(t testing.TB, most time.Duration) *Logind {
	t.Helper()
	l := &Logind{t: t, most: most, over: make(chan struct{}), refuses: map[string]bool{}, held: map[string]int{}}
	t.Cleanup(func() { close(l.over) })
	l.mu.Lock() // no call is answered before the connection is known
	defer l.mu.Unlock()
	l.bus = b.Serve(t, loginService, loginPath, map[string]any{loginManager: login{l}, "org.freedesktop.DBus.Properties": login{l}})
	return l
}

// Refuse says whether the stand-in gives no inhibitor for what from now on, as without the
// permission.
func (l *Logind) Refuse(what string, refuse bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.refuses[what] = refuse
}

// Late has each inhibitor for the lid take a while from now on.
func (l *Logind) Late(by time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.late = by
}

// Held is how many inhibitors for what are held now.
func (l *Logind) Held(what string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.held[what]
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
	for l.Held(Sleep) > 0 && time.Since(began) < l.most {
		time.Sleep(time.Millisecond)
	}
	return time.Since(began)
}

// CloseLid closes the lid. The machine sleeps once nobody holds it, or never when that
// takes longer than within. CloseLid gives how long the lid was held.
func (l *Logind) CloseLid(within time.Duration) time.Duration {
	l.t.Helper()
	began := time.Now()
	l.lid(true)
	for l.Held(Lid) > 0 {
		if time.Since(began) > within {
			l.t.Fatalf("the lid is held after %v", within)
		}
		time.Sleep(time.Millisecond)
	}
	held := time.Since(began)
	l.Sleep()
	return held
}

// CloseLidOnly closes the lid of a machine that does not sleep then, as one with another
// screen.
func (l *Logind) CloseLidOnly() { l.lid(true) }

// OpenLid opens the lid again, which wakes nothing.
func (l *Logind) OpenLid() { l.lid(false) }

func (l *Logind) lid(closed bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.closed = closed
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
	m.l.mu.Lock()
	defer m.l.mu.Unlock()
	switch {
	case iface == loginManager && name == "InhibitDelayMaxUSec":
		return dbus.MakeVariant(uint64(m.l.most / time.Microsecond)), nil
	case iface == loginManager && name == "LidClosed" && !m.l.refuses[name]:
		return dbus.MakeVariant(m.l.closed), nil
	}
	return dbus.Variant{}, dbus.NewError("org.freedesktop.DBus.Error.UnknownProperty", nil)
}

// Inhibit gives one end of a pipe, whose other end tells when it was closed. It sends the
// answer by itself, since its own copy of that end has to be closed after that.
func (m login) Inhibit(call dbus.Message, what, who, why, mode string) (dbus.UnixFD, *dbus.Error) {
	l := m.l
	l.mu.Lock()
	defer l.mu.Unlock()
	if late := l.late; what == Lid && late > 0 {
		l.mu.Unlock()
		time.Sleep(late)
		l.mu.Lock()
	}
	if l.refuses[what] {
		return 0, dbus.NewError("org.freedesktop.DBus.Error.AccessDenied", []any{"Permission denied"})
	}
	if l.preparing && what == Sleep {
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
	l.held[what]++
	l.taken = append(l.taken, what+" "+who+" "+mode)
	go func() {
		_, _ = io.Copy(io.Discard, ours)
		_ = ours.Close()
		l.mu.Lock()
		defer l.mu.Unlock()
		l.held[what]--
	}()
	l.mu.Unlock()
	<-l.over // godbus answers once more when this returns
	l.mu.Lock()
	return 0, nil
}

package sleep

import (
	"context"
	"fmt"
	"log"
	"os"
	"sync/atomic"
	"time"

	"github.com/godbus/dbus/v5"
)

const (
	service = "org.freedesktop.login1"
	path    = dbus.ObjectPath("/org/freedesktop/login1")
	manager = service + ".Manager"

	callTimeout = 5 * time.Second
	queueSize   = 16
	// lookEvery is how often the lid is looked at: logind has no signal for it. One look
	// takes about a tenth of a millisecond.
	lookEvery = time.Second
)

// logind is systemd's login service. A program that has its delay inhibitor makes a
// sleep wait, until it closes the inhibitor or logind's time is over. After a sleep the
// program has to take a new one.
//
// That comes too late for the network: NetworkManager hears of the sleep in the same
// moment, takes the Wi-Fi down and waits for nobody. So the lid, with which most sleeps
// begin, is held too. logind leaves a closed lid alone while a program has the inhibitor
// for it, and sleeps as soon as that is closed. It has no time limit, so the lid is held
// only while it is known to be open or the work goes on.
type logind struct {
	dial  func() (*dbus.Conn, error)
	every time.Duration // lookEvery
	wait  time.Duration // callTimeout
	bus   *dbus.Conn    // nil before the first take
	sleep *os.File      // the inhibitor of the sleep; nil for none
	lid   *os.File      // that of the lid; nil for none, as while it is closed
	heard chan sign
	// closed is the lid as the last sign had it, or the last take.
	closed atomic.Bool
	fault  string // why the lid could not be held, as the log has it
}

func newMachine() machine {
	return newLogind(func() (*dbus.Conn, error) { return dbus.ConnectSystemBus(inOrder()) })
}

func newLogind(dial func() (*dbus.Conn, error)) *logind {
	return &logind{dial: dial, every: lookEvery, wait: callTimeout, heard: make(chan sign, queueSize)}
}

// inOrder keeps a wake behind its sleep.
func inOrder() dbus.ConnOption { return dbus.WithSignalHandler(dbus.NewSequentialSignalHandler()) }

func (l *logind) signs() <-chan sign { return l.heard }

func (l *logind) take() (allowed time.Duration, err error) {
	defer func() {
		if err != nil {
			l.free()
		}
	}()
	if l.bus == nil || !l.bus.Connected() {
		l.free()
		if err := l.connect(); err != nil {
			return 0, err
		}
	}
	var most uint64 // in microseconds
	if err := property(l.bus, "InhibitDelayMaxUSec", &most); err != nil {
		return 0, err
	}
	if l.sleep == nil {
		if l.sleep, err = l.inhibit("sleep", "delay"); err != nil {
			return 0, err
		}
	}
	if l.lid == nil {
		l.takeLid()
	}
	return time.Duration(most) * time.Microsecond, nil
}

// takeLid holds the lid if it is open. One that closes from then on is seen by the
// watch, also before the hold is there. Without this hold a sleep waits all the same.
func (l *logind) takeLid() {
	closed := true
	err := property(l.bus, "LidClosed", &closed)
	l.closed.Store(closed)
	if !closed {
		l.lid, err = l.inhibit("handle-lid-switch", "block")
	}
	switch {
	case err == nil:
		l.fault = ""
	case err.Error() != l.fault: // once, and not at each take
		l.fault = err.Error()
		log.Printf("sleep: the lid does not wait for the work before it: %s", l.fault)
	}
}

func (l *logind) free() {
	drop(&l.lid)
	drop(&l.sleep)
}

// drop lets go of an inhibitor, if there is one.
func drop(lock **os.File) {
	if *lock != nil {
		_ = (*lock).Close()
		*lock = nil
	}
}

func (l *logind) inhibit(what, mode string) (*os.File, error) {
	call := l.bus.Object(service, path).Go(manager+".Inhibit", 0, make(chan *dbus.Call, 1), what, "booster", "Send the work to the other machines", mode)
	select {
	case <-call.Done:
	case <-time.After(l.wait):
		go func() { // an inhibitor that comes late would be held for ever
			<-call.Done
			lock, _ := inhibitor(call, what)
			drop(&lock)
		}()
		return nil, fmt.Errorf("logind's inhibitor for %s: no answer in %v", what, l.wait)
	}
	return inhibitor(call, what)
}

// inhibitor is what logind answered.
func inhibitor(call *dbus.Call, what string) (*os.File, error) {
	var fd dbus.UnixFD
	if err := call.Store(&fd); err != nil {
		return nil, fmt.Errorf("logind's inhibitor for %s: %w", what, err)
	}
	return os.NewFile(uintptr(fd), what), nil
}

func property(bus *dbus.Conn, name string, value any) error {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	if err := bus.Object(service, path).CallWithContext(ctx, "org.freedesktop.DBus.Properties.Get", 0, manager, name).Store(value); err != nil {
		return fmt.Errorf("logind's %s: %w", name, err)
	}
	return nil
}

// connect listens for the signal before the first inhibitor is taken, so that no sleep
// waits for a program that did not hear of it.
func (l *logind) connect() error {
	bus, err := l.dial()
	if err != nil {
		return fmt.Errorf("the system bus: %w", err)
	}
	signals := make(chan *dbus.Signal, queueSize)
	bus.Signal(signals)
	if err := bus.AddMatchSignal(dbus.WithMatchSender(service), dbus.WithMatchObjectPath(path), dbus.WithMatchInterface(manager), dbus.WithMatchMember("PrepareForSleep")); err != nil {
		_ = bus.Close()
		return fmt.Errorf("logind's signal: %w", err)
	}
	l.bus = bus
	go l.listen(signals)
	go l.watchLid(bus)
	return nil
}

func (l *logind) listen(signals <-chan *dbus.Signal) {
	for s := range signals {
		if s.Name != manager+".PrepareForSleep" || len(s.Body) != 1 {
			continue
		}
		if begins, _ := s.Body[0].(bool); begins {
			l.heard <- falls
		} else {
			l.heard <- woke
		}
	}
	l.heard <- lost // the bus closed the connection
}

// watchLid tells when the lid is another than it was, until the connection ends. A lid
// that it cannot see any more is let go.
func (l *logind) watchLid(bus *dbus.Conn) {
	tick := time.NewTicker(l.every)
	defer tick.Stop()
	blind := false
	for {
		select {
		case <-bus.Context().Done():
			return
		case <-tick.C:
		}
		var closed bool
		if err := property(bus, "LidClosed", &closed); err != nil {
			if !blind && bus.Connected() {
				l.heard <- lost
			}
			blind = true
			continue
		}
		blind = false
		switch was := l.closed.Swap(closed); {
		case closed && !was:
			l.heard <- closes
		case was && !closed:
			l.heard <- woke
		}
	}
}

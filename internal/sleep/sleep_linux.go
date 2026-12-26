package sleep

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/godbus/dbus/v5"
)

const (
	service = "org.freedesktop.login1"
	path    = dbus.ObjectPath("/org/freedesktop/login1")
	manager = service + ".Manager"

	callTimeout = 5 * time.Second
	queueSize   = 16
)

// logind is systemd's login service. A program that has its delay inhibitor makes a
// sleep wait, until it closes the inhibitor or logind's time is over. After a sleep the
// program has to take a new one.
type logind struct {
	dial  func() (*dbus.Conn, error)
	bus   *dbus.Conn // nil before the first take
	lock  *os.File   // the inhibitor; nil for none
	heard chan sign
}

func newMachine() machine {
	return newLogind(func() (*dbus.Conn, error) { return dbus.ConnectSystemBus(inOrder()) })
}

func newLogind(dial func() (*dbus.Conn, error)) *logind {
	return &logind{dial: dial, heard: make(chan sign, queueSize)}
}

// inOrder keeps a wake behind its sleep.
func inOrder() dbus.ConnOption { return dbus.WithSignalHandler(dbus.NewSequentialSignalHandler()) }

func (l *logind) signs() <-chan sign { return l.heard }

func (l *logind) take() (time.Duration, error) {
	l.free()
	if l.bus == nil || !l.bus.Connected() {
		if err := l.connect(); err != nil {
			return 0, err
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	obj := l.bus.Object(service, path)
	var most uint64 // in microseconds
	if err := obj.CallWithContext(ctx, "org.freedesktop.DBus.Properties.Get", 0, manager, "InhibitDelayMaxUSec").Store(&most); err != nil {
		return 0, fmt.Errorf("logind's time for a sleep: %w", err)
	}
	var fd dbus.UnixFD
	if err := obj.CallWithContext(ctx, manager+".Inhibit", 0, "sleep", "booster", "Send the work to the other machines", "delay").Store(&fd); err != nil {
		return 0, fmt.Errorf("logind's inhibitor: %w", err)
	}
	l.lock = os.NewFile(uintptr(fd), "the sleep inhibitor")
	return time.Duration(most) * time.Microsecond, nil
}

func (l *logind) free() {
	if l.lock != nil {
		_ = l.lock.Close()
		l.lock = nil
	}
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

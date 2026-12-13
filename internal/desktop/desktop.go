// Package desktop shows notices as desktop notifications, over D-Bus
// (org.freedesktop.Notifications), and tells which one the Operator clicked.
package desktop

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/godbus/dbus/v5"

	"github.com/stevetosak/booster/internal/attention"
)

const (
	service = "org.freedesktop.Notifications"
	path    = dbus.ObjectPath("/org/freedesktop/Notifications")

	callTimeout = 5 * time.Second
	// soundName is of the freedesktop sound theme.
	soundName = "message-new-instant"
	// actionOpen is the action of a click on the notification itself.
	actionOpen = "default"
	// queueSize is how many requests may wait for the bus; more are dropped.
	queueSize = 64
)

// Notifications is an attention.Notifier. Run must run for it to show any.
type Notifications struct {
	entry string // the desktop entry that the notifications belong to
	open  func(attention.Subject)
	dial  func() (*dbus.Conn, error)
	queue chan request
}

// request is a notice to show, or the withdrawal of a subject's.
type request struct {
	notice   attention.Notice
	withdraw bool
}

var _ attention.Notifier = (*Notifications)(nil)

// New makes notifications of the desktop entry named entry; open runs for the
// subject whose notification the Operator clicked, and must not block.
func New(entry string, open func(attention.Subject)) *Notifications {
	return newOn(entry, open, func() (*dbus.Conn, error) { return dbus.ConnectSessionBus() })
}

func newOn(entry string, open func(attention.Subject), dial func() (*dbus.Conn, error)) *Notifications {
	return &Notifications{entry: entry, open: open, dial: dial, queue: make(chan request, queueSize)}
}

func (n *Notifications) Show(notice attention.Notice) { n.push(request{notice: notice}) }

func (n *Notifications) Withdraw(about attention.Subject) {
	n.push(request{notice: attention.Notice{About: about}, withdraw: true})
}

func (n *Notifications) push(r request) {
	select {
	case n.queue <- r:
	default:
		log.Printf("notifications: the bus does not keep up; one of %s is dropped", nameOf(r.notice.About))
	}
}

// Run serves the requests until ctx ends. It connects to the bus for the
// first one and again after the connection breaks.
func (n *Notifications) Run(ctx context.Context) {
	var c *connection
	defer func() {
		if c != nil {
			_ = c.bus.Close()
		}
	}()
	for {
		var signals <-chan *dbus.Signal
		if c != nil {
			signals = c.signals
		}
		select {
		case <-ctx.Done():
			return
		case s, ok := <-signals:
			if !ok {
				c = nil // the bus closed the connection
				continue
			}
			c.signal(s, n.open)
		case r := <-n.queue:
			if c == nil {
				var err error
				if c, err = n.connect(); err != nil {
					log.Printf("notifications: %v", err)
					continue
				}
			}
			if err := c.serve(ctx, r, n.entry); err != nil {
				log.Printf("notifications: %s: %v", nameOf(r.notice.About), err)
				if errors.Is(err, dbus.ErrClosed) {
					c = nil
				}
			}
		}
	}
}

// connection is one connection to the bus, with the notifications shown on it.
type connection struct {
	bus     *dbus.Conn
	signals chan *dbus.Signal
	ids     map[attention.Subject]uint32
}

func (n *Notifications) connect() (*connection, error) {
	bus, err := n.dial()
	if err != nil {
		return nil, fmt.Errorf("the session bus: %w", err)
	}
	c := &connection{bus: bus, signals: make(chan *dbus.Signal, queueSize), ids: map[attention.Subject]uint32{}}
	bus.Signal(c.signals)
	for _, member := range []string{"ActionInvoked", "NotificationClosed"} {
		if err := bus.AddMatchSignal(dbus.WithMatchObjectPath(path), dbus.WithMatchInterface(service), dbus.WithMatchMember(member)); err != nil {
			_ = bus.Close()
			return nil, fmt.Errorf("the signal %s: %w", member, err)
		}
	}
	return c, nil
}

func (c *connection) serve(ctx context.Context, r request, entry string) error {
	ctx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	obj := c.bus.Object(service, path)
	about := r.notice.About
	if r.withdraw {
		shown, ok := c.ids[about]
		if !ok {
			return nil
		}
		delete(c.ids, about)
		return obj.CallWithContext(ctx, service+".CloseNotification", 0, shown).Err
	}
	hints := map[string]dbus.Variant{"desktop-entry": dbus.MakeVariant(entry)}
	if r.notice.Urgent {
		hints["sound-name"] = dbus.MakeVariant(soundName)
	} else {
		hints["suppress-sound"] = dbus.MakeVariant(true)
	}
	if about.Agent != "" {
		// A result waits until its session is opened. GNOME Shell takes the
		// other notifications away as soon as any window of booster has the
		// focus.
		hints["resident"] = dbus.MakeVariant(true)
	}
	actions := []string{}
	if about != nothing {
		actions = []string{actionOpen, "Open"}
	}
	var shown uint32
	err := obj.CallWithContext(ctx, service+".Notify", 0,
		"booster", c.ids[about], "", r.notice.Title, escape(r.notice.Body),
		actions, hints, int32(-1)).Store(&shown)
	if err == nil && about != nothing {
		c.ids[about] = shown
	}
	return err
}

// signal takes what the desktop says of a notification; another program's
// notifications have ids this connection does not know.
func (c *connection) signal(s *dbus.Signal, open func(attention.Subject)) {
	if len(s.Body) < 2 {
		return
	}
	shown, ok := s.Body[0].(uint32)
	if !ok {
		return
	}
	for about, n := range c.ids {
		if n != shown {
			continue
		}
		switch s.Name {
		case service + ".ActionInvoked":
			if s.Body[1] == actionOpen {
				open(about)
			}
		case service + ".NotificationClosed":
			delete(c.ids, about)
		}
		return
	}
}

// nothing is the subject of a notice that opens nothing.
var nothing attention.Subject

// nameOf names a subject for the log.
func nameOf(about attention.Subject) string {
	if about.Session == "" && about.Agent != "" {
		return "Agent " + about.Agent
	}
	return "session " + about.Session
}

// markup escapes what the body's markup gives a meaning.
var markup = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")

func escape(s string) string { return markup.Replace(s) }

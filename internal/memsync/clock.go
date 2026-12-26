package memsync

import (
	"context"
	"net"
	"time"
)

const (
	// lookEvery is how often the clock looks for a sleep and for the network.
	lookEvery = 5 * time.Second
	// asleep is how much later than that a look has to come for the machine to have
	// slept. A busy machine is late by less.
	asleep = 10 * time.Second
)

// clock sees that the machine slept and that the network came back, on every system in
// the same way and with nothing of the system's to listen to.
type clock struct {
	say  func(Event)
	wall func() time.Time // the time of day
	way  func() string    // see outward
}

func newClock(say func(Event)) *clock { return &clock{say: say, wall: time.Now, way: outward} }

func (c *clock) run(ctx context.Context) {
	tick := time.NewTicker(lookEvery)
	defer tick.Stop()
	// Without its monotonic part, which stands still while the machine sleeps.
	last, before := c.wall().Round(0), c.way()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		now, way := c.wall().Round(0), c.way()
		if now.Sub(last) > lookEvery+asleep {
			c.say(Wake)
		}
		if way != before && way != "" {
			c.say(Network)
		}
		last, before = now, way
	}
}

// outward is the address with which this machine reaches the internet; "" where it has
// no way there. To connect a UDP socket only looks the way up and sends nothing. The two
// targets are addresses that are kept for examples (RFC 5737 and 3849).
func outward() string {
	for _, target := range []string{"192.0.2.1:9", "[2001:db8::1]:9"} {
		conn, err := net.Dial("udp", target)
		if err != nil {
			continue
		}
		from := conn.LocalAddr().(*net.UDPAddr).IP.String()
		_ = conn.Close()
		return from
	}
	return ""
}

package agentwork

import "time"

// Limits are how much of the account's usage limits is used, for an account
// that has them.
type Limits struct {
	FiveHour *Window `json:"fiveHour,omitempty"`
	SevenDay *Window `json:"sevenDay,omitempty"`
}

// Window is one limit, which starts anew at ResetsAt.
type Window struct {
	Percent  float64   `json:"percent"` // used, 0 to 100
	ResetsAt time.Time `json:"resetsAt"`
}

// Join takes the limits another report gives. Every session reports the same
// account, and an idle one shows its line again with the numbers of its last
// answer. So the newer number is told by the window itself and not by which
// report came last: a later reset is a newer window, and within one window the
// use only grows. With nothing newer in r, the result equals l.
func (l Limits) Join(r Limits) Limits {
	return Limits{FiveHour: newer(l.FiveHour, r.FiveHour), SevenDay: newer(l.SevenDay, r.SevenDay)}
}

func newer(a, b *Window) *Window {
	switch {
	case a == nil:
		return b
	case b == nil:
		return a
	case !a.ResetsAt.Equal(b.ResetsAt):
		if a.ResetsAt.After(b.ResetsAt) {
			return a
		}
		return b
	case a.Percent >= b.Percent:
		return a
	}
	return b
}

// At is the limits at one moment: a window past its reset says nothing until
// an agent reports the next one. It is nil when no window is left.
func (l Limits) At(now time.Time) *Limits {
	live := func(w *Window) *Window {
		if w == nil || !now.Before(w.ResetsAt) {
			return nil
		}
		return w
	}
	l.FiveHour, l.SevenDay = live(l.FiveHour), live(l.SevenDay)
	if l == (Limits{}) {
		return nil
	}
	return &l
}

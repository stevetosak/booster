package attention

import (
	"context"
	"slices"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/memsync"
)

// machine is a stand-in for the runner: the test says how it stands.
type machine struct{ views chan memsync.View }

func (m *machine) Subscribe() (<-chan memsync.View, func()) { return m.views, func() {} }

// Notified gives the view again with it, as the runner does.
func (m *machine) Notified(kind string, since time.Time) {
	b := blocks(kind, since)
	b.Notified = true
	m.views <- stands(b)
}

func blocks(kind string, since time.Time) *memsync.Block {
	return &memsync.Block{SyncBlock: kalfa.SyncBlock{Kind: kind, Reason: "two texts", Since: since}}
}

func stands(b *memsync.Block) memsync.View {
	return memsync.View{Stand: memsync.On, Block: b, Machines: []string{"macbook"}}
}

// told are the notices, and "-" for one that is withdrawn.
type told []string

func (l *told) Show(n Notice) {
	if n.About != ofSync || !n.Urgent {
		*l = append(*l, "not of the sync")
	}
	*l = append(*l, n.Title+": "+n.Body)
}
func (l *told) Withdraw(Subject) { *l = append(*l, "-") }

// TestABlockOfTheSyncIsToldOnce, however many runs it stops, and only where no window
// shows it in time.
func TestABlockOfTheSyncIsToldOnce(t *testing.T) {
	at := time.Date(2026, 12, 26, 20, 0, 0, 0, time.UTC)
	seen := func(b *memsync.Block) *memsync.Block { b.Shown = true; return b }
	const (
		texts = "The sync with macbook stands still: two texts"
		old   = "The sync with macbook stands still: kalfa on this machine is too old. One click in booster updates it."
	)
	for name, c := range map[string]struct {
		views []memsync.View // one each minute
		want  told
	}{
		"in step, offline and in step again": {[]memsync.View{stands(nil), {Stand: memsync.On, Sync: &kalfa.Sync{State: kalfa.SyncOffline}}, stands(nil)}, nil},
		"three runs that one block stops":    {[]memsync.View{stands(blocks("merge", at)), stands(blocks("merge", at)), stands(blocks("merge", at))}, told{texts}},
		"the Operator repaired it":           {[]memsync.View{stands(blocks("merge", at)), stands(nil), stands(nil)}, told{texts, "-"}},
		"they looked at it in a window":      {[]memsync.View{stands(blocks("merge", at)), stands(seen(blocks("merge", at)))}, told{texts, "-"}},
		"told before a restart":              {[]memsync.View{stands(&memsync.Block{SyncBlock: blocks("merge", at).SyncBlock, Notified: true})}, nil},
		"seen before a restart":              {[]memsync.View{stands(seen(blocks("merge", at)))}, nil},
		"the next one of its kind":           {[]memsync.View{stands(blocks("merge", at)), stands(blocks("merge", at.Add(time.Hour)))}, told{texts, texts}},
		"an old kalfa":                       {[]memsync.View{{Stand: memsync.Old, Machines: []string{"macbook"}, Block: blocks(kalfa.BlockOldKalfa, time.Time{})}}, told{old}},
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				ctx, stop := context.WithCancel(t.Context())
				m, got := &machine{views: make(chan memsync.View, 1)}, told{}
				go TellSync(ctx, &got, m)
				for _, v := range c.views {
					m.views <- v
					time.Sleep(time.Minute)
				}
				stop()
				synctest.Wait()
				if !slices.Equal(got, c.want) {
					t.Errorf("told %q, want %q", got, c.want)
				}
			})
		})
	}
}

// TestAWindowThatShowsABlockInTime spares the Operator the notification.
func TestAWindowThatShowsABlockInTime(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, stop := context.WithCancel(t.Context())
		m, got := &machine{views: make(chan memsync.View, 1)}, told{}
		go TellSync(ctx, &got, m)
		b := blocks("merge", time.Now())
		m.views <- stands(b)
		time.Sleep(showIn - time.Millisecond)
		seen := *b
		seen.Shown = true
		m.views <- stands(&seen)
		time.Sleep(time.Hour)
		stop()
		synctest.Wait()
		if len(got) != 0 {
			t.Errorf("told %q", got)
		}
	})
}

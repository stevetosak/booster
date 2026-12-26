package memsync

import (
	"errors"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
)

// TestABlockIsToldOnce: what the Operator was told of a block stays with it, over more
// runs and a restart of the core; another one, also of the same kind, is new.
func TestABlockIsToldOnce(t *testing.T) {
	file := filepath.Join(t.TempDir(), "state", "sync-told.json")
	blocked := func(since time.Time) func(*machine) {
		return func(m *machine) {
			m.file, m.answer = file, stands(kalfa.SyncBlocked)
			m.answer.Block.Since = since
		}
	}
	first := time.Date(2026, 12, 26, 20, 0, 0, 0, time.UTC)
	told := func(m *machine, what string, shown, notified bool) {
		t.Helper()
		if b := m.View().Block; b == nil || b.Shown != shown || b.Notified != notified {
			t.Errorf("%s: %+v, want shown %v and notified %v", what, b, shown, notified)
		}
	}
	inBubble(t, blocked(first), func(m *machine) {
		m.after(time.Minute)
		told(m, "a new block", false, false)
		m.Notified(kalfa.BlockOldKalfa, first)
		told(m, "after the notification", false, true)
		m.Shown("merge", first)
		m.Shown(kalfa.BlockOldKalfa, first.Add(time.Second))
		told(m, "a window that means another block", false, true)
		m.Shown(kalfa.BlockOldKalfa, first)
		m.Say(Focus)
		m.after(time.Minute)
		told(m, "after one more run", true, true)
	})
	inBubble(t, blocked(first), func(m *machine) {
		m.after(time.Minute)
		told(m, "the same block after a restart", true, true)
		m.answer = stands(kalfa.SyncInStep)
		m.Say(Focus)
		m.after(time.Minute)
		if b := m.View().Block; b != nil {
			t.Errorf("in step: %+v", b)
		}
		blocked(first.Add(time.Hour))(m)
		m.Say(Focus)
		m.after(time.Minute)
		told(m, "the next one of its kind", false, false)
	})
}

// TestTheNamesOfTheOtherMachines are asked for at the start, and again when a sync brought
// something, since a new machine says its name that way.
func TestTheNamesOfTheOtherMachines(t *testing.T) {
	inBubble(t, func(m *machine) { m.unsaid = errors.New("the disk is full") }, func(m *machine) {
		m.after(time.Minute)
		if v := m.View(); v.Stand != On || len(v.Machines) != 0 {
			t.Errorf("with no names: %+v", v)
		}
		m.unsaid, m.others = nil, []string{"macbook"}
		m.Say(Card)
		m.after(time.Minute)
		if got := m.View().Machines; !slices.Equal(got, []string{"macbook"}) {
			t.Errorf("after the next run: %q", got)
		}
		asked := len(m.named)
		m.others = []string{"macbook", "mill"}
		m.Say(Card)
		m.after(time.Minute)
		if got := m.View().Machines; len(m.named) != asked || len(got) != 1 {
			t.Errorf("a run that brought nothing: asked %d times more, %q", len(m.named)-asked, got)
		}
		m.answer.Changed = []string{"machines/mill.json"}
		m.Say(Card)
		m.after(time.Minute)
		if got := m.View().Machines; !slices.Equal(got, m.others) {
			t.Errorf("after one that did: %q", got)
		}
	})
}

// TestAnOldKalfaBlocksAMachineThatShares: its Operator has to update it, and then the
// syncs start at once. One that shares nothing needs no word.
func TestAnOldKalfaBlocksAMachineThatShares(t *testing.T) {
	inBubble(t, func(m *machine) { m.err, m.unsaid = kalfa.ErrOld, kalfa.ErrOld }, func(m *machine) {
		m.after(time.Minute)
		if v := m.View(); v.Stand != Old || v.Block != nil {
			t.Errorf("a kalfa that knows no other machine: %+v", v)
		}
	})
	inBubble(t, func(m *machine) { m.err, m.others = kalfa.ErrOld, []string{"macbook"} }, func(m *machine) {
		m.after(time.Minute)
		if v := m.View(); v.Stand != Old || v.Sync != nil || !v.Block.Same(kalfa.BlockOldKalfa, time.Time{}) {
			t.Errorf("an old kalfa: %+v, %+v", v, v.Block)
		}
		m.want("a wait with nothing to sync", m.after(time.Hour))
		m.err = nil
		m.Say(Update)
		m.want("the update", m.after(time.Minute), gather)
		if v := m.View(); v.Stand != On || v.Block != nil || len(v.Machines) != 1 {
			t.Errorf("after it: %+v", v)
		}
	})
}

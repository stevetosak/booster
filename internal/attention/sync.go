package attention

import (
	"context"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/memsync"
)

// Syncs says how this machine stands with the Operator's others, and keeps that the
// desktop told of a block; *memsync.Runner is the core's.
type Syncs interface {
	Subscribe() (views <-chan memsync.View, stop func())
	Notified(kind string, since time.Time)
}

// showIn is how long a window has to show a block before the desktop tells of it.
const showIn = 3 * time.Second

// ofSync is the subject of what blocks the memory sync.
var ofSync = Subject{Sync: true}

// TellSync tells the Operator of what blocks the memory sync, until ctx ends: once for
// each block, and only when no window showed it to them. What a later run repairs by
// itself is no news.
func TellSync(ctx context.Context, n Notifier, syncs Syncs) {
	views, stop := syncs.Subscribe()
	defer stop()
	var view memsync.View
	var due <-chan time.Time // when the block of the view is told; nil for never
	shown := false           // a notice of this core stands
	for {
		select {
		case <-ctx.Done():
			return
		case next := <-views:
			was := view.Block
			view = next
			switch b := view.Block; {
			case b == nil || b.Shown:
				due = nil
				if shown {
					n.Withdraw(ofSync)
				}
				shown = false
			case b.Notified:
				due = nil
			case !was.Same(b.Kind, b.Since):
				due = time.After(showIn)
			}
		case <-due:
			due, shown = nil, true
			n.Show(syncNotice(view))
			syncs.Notified(view.Block.Kind, view.Block.Since)
		}
	}
}

// syncNotice says why the sync stands still, in kalfa's words where booster has none.
func syncNotice(v memsync.View) Notice {
	n := Notice{About: ofSync, Title: "The memory sync stands still", Body: v.Block.Reason, Urgent: true}
	if len(v.Machines) > 0 {
		n.Title = "The sync with " + strings.Join(v.Machines, " and ") + " stands still"
	}
	if v.Block.Kind == kalfa.BlockOldKalfa {
		n.Body = "kalfa on this machine is too old. One click in booster updates it."
	}
	return n
}

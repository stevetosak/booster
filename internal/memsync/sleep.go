package memsync

import (
	"context"
	"log"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/sleep"
)

// HoldSleep has each sleep of the machine wait for a run, for as long as this machine
// syncs. It returns when ctx ends.
func (r *Runner) HoldSleep(ctx context.Context) {
	if r.opts.Kalfa == nil {
		return
	}
	views, stop := r.Subscribe()
	defer stop()
	sleep.Hold(ctx, views, func(v View) bool { return v.Stand == On }, func(limit time.Duration) {
		log.Printf("memory sync: before the sleep %s", says(r.Now(ctx, kalfa.SyncAsk{Code: true, Limit: limit})))
	})
}

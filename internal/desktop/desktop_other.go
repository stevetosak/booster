//go:build !linux && !darwin

package desktop

import (
	"context"
	"log"

	"github.com/stevetosak/booster/internal/attention"
	"github.com/stevetosak/booster/internal/feed"
)

// Notifications is an attention.Notifier that shows none: booster has no
// desktop notifications on this system. The marks in the window show the same
// things.
type Notifications struct{}

// New makes the Notifications; open is for the click on one, which never comes.
func New(string, func(attention.Subject), func()) *Notifications { return &Notifications{} }

func (n *Notifications) Show(attention.Notice) {}

func (n *Notifications) Withdraw(attention.Subject) {}

// Fault is nil: no setting of the system would bring notifications.
func (n *Notifications) Fault() *feed.NoticeFault { return nil }

// Run says once, at the core's start, that no notification will come.
func (n *Notifications) Run(context.Context) {
	log.Print("notifications: booster shows no desktop notifications on this system; the window marks what waits")
}

// ClickOpensApp is false: there is nothing to click.
const ClickOpensApp = false

// Main runs run.
func Main(run func()) { run() }

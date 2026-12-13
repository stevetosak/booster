//go:build !linux

package desktop

import (
	"context"
	"log"

	"github.com/stevetosak/booster/internal/attention"
)

// Notifications is an attention.Notifier that shows none: outside Linux booster
// has no desktop notifications yet. The marks in the window show the same
// things.
type Notifications struct{}

// New makes the Notifications; open is for the click on one, which never comes.
func New(string, func(attention.Subject)) *Notifications { return &Notifications{} }

func (n *Notifications) Show(attention.Notice) {}

func (n *Notifications) Withdraw(attention.Subject) {}

// Run says once, at the core's start, that no notification will come.
func (n *Notifications) Run(context.Context) {
	log.Print("notifications: booster shows no desktop notifications on this system yet; the window marks what waits")
}

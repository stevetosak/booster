// Package desktop shows notices as desktop notifications, and tells which one
// the Operator clicked. Each platform has its Notifications.
package desktop

import "github.com/stevetosak/booster/internal/attention"

var _ attention.Notifier = (*Notifications)(nil)

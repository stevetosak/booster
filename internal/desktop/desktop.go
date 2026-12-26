// Package desktop shows notices as desktop notifications, and tells which one
// the Operator clicked. Each platform has its Notifications, whose Run serves
// the requests one after the other, and its Main, which the core's main
// goroutine runs in for as long as the core lives.
package desktop

import (
	"log"

	"github.com/stevetosak/booster/internal/attention"
)

var _ attention.Notifier = (*Notifications)(nil)

// queueSize is how many requests may wait for the desktop; more are dropped.
const queueSize = 64

// requests are the notices to show and to withdraw. They are the Notifier's
// side of the Notifications, which must not wait for the desktop.
type requests chan request

// request is a notice to show, or the withdrawal of a subject's.
type request struct {
	notice   attention.Notice
	withdraw bool
}

func newRequests() requests { return make(requests, queueSize) }

// Show asks for a notice.
func (q requests) Show(notice attention.Notice) { q.push(request{notice: notice}) }

// Withdraw asks for the end of a subject's notice.
func (q requests) Withdraw(about attention.Subject) {
	q.push(request{notice: attention.Notice{About: about}, withdraw: true})
}

func (q requests) push(r request) {
	select {
	case q <- r:
	default:
		log.Printf("notifications: the desktop does not keep up; one of %s is dropped", nameOf(r.notice.About))
	}
}

// nothing is the subject of a notice that opens nothing.
var nothing attention.Subject

// nameOf names a subject for the log.
func nameOf(about attention.Subject) string {
	switch {
	case about.Sync:
		return "the memory sync"
	case about.Session == "" && about.Agent != "":
		return "Agent " + about.Agent
	}
	return "session " + about.Session
}

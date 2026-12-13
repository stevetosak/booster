package desktop

/*
#cgo CFLAGS: -fobjc-arc
#cgo LDFLAGS: -framework CoreServices -framework Foundation -framework UserNotifications
#include <stdlib.h>
#include "desktop_darwin.h"
*/
import "C"

import (
	"context"
	"fmt"
	"log"
	"runtime"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/stevetosak/booster/internal/attention"
	"github.com/stevetosak/booster/internal/feed"
)

// lookEvery is how often the permission is read: macOS does not tell when the
// Operator changes it in System Settings.
const lookEvery = 30 * time.Second

// settingsPage is booster's page of the notifications in System Settings, by
// the identifier of packaging/macos/Info.plist.
const settingsPage = "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=io.github.stevetosak.booster"

// The values of UNAuthorizationStatus that booster tells apart; those above
// denied all show notifications.
const (
	statusUnknown       = -1
	statusNotDetermined = 0
	statusDenied        = 1
)

// Notifications is an attention.Notifier over macOS' notification service. The
// service knows a program by its app bundle, so only the installed app's core
// has notifications. Run must run for it to show any, and Main for its clicks.
type Notifications struct {
	requests
	entry   string // the name of the app that the notifications belong to
	open    func(attention.Subject)
	changed func()
	fault   atomic.Pointer[feed.NoticeFault]
	answers chan answer
	others  int // how many notices about nothing were shown
}

// answer is what came of the request for the permission.
type answer struct {
	granted bool
	err     string
}

// running gets the system's calls. A process has one notification service.
var running atomic.Pointer[Notifications]

// New makes notifications of the app named entry; open runs for the subject
// whose notification the Operator clicked, and must not block. changed runs when
// the Fault did.
func New(entry string, open func(attention.Subject), changed func()) *Notifications {
	return &Notifications{requests: newRequests(), entry: entry, open: open, changed: changed, answers: make(chan answer, 1)}
}

// Fault is what keeps the notifications from the Operator, nil for nothing.
func (n *Notifications) Fault() *feed.NoticeFault { return n.fault.Load() }

// Run serves the requests until ctx ends. It first has macOS ask the Operator
// for the permission, when nobody did.
func (n *Notifications) Run(ctx context.Context) {
	if app := appName(); app != n.entry {
		log.Printf("notifications: none from %s, since macOS shows them only for the installed app; the window marks what waits", n.entry)
		n.drop(ctx)
		return
	}
	running.Store(n)
	C.notices_start()
	asking := false
	look := func(mayAsk bool) {
		status := int(C.notices_status())
		if mayAsk && status == statusNotDetermined && !asking {
			asking = true
			log.Print("notifications: macOS asks the Operator for the permission")
			C.notices_ask()
		}
		n.set(faultOf(status, asking))
	}
	look(true)
	tick := time.NewTicker(lookEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case r := <-n.requests:
			if err := n.serve(r); err != nil {
				log.Printf("notifications: %s: %v", nameOf(r.notice.About), err)
			}
			look(true)
		case a := <-n.answers:
			asking = false
			log.Printf("notifications: the answer to the request for the permission: %s", a)
			look(false) // a request that failed is made again at the next tick, not at once
		case <-tick.C:
			look(true)
		}
	}
}

// drop takes the requests until ctx ends, and shows none.
func (n *Notifications) drop(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-n.requests:
		}
	}
}

// set keeps the Fault, and tells and logs a new one.
func (n *Notifications) set(f *feed.NoticeFault) {
	before := n.fault.Swap(f)
	if before == f || before != nil && f != nil && *before == *f {
		return
	}
	if f == nil {
		log.Print("notifications: macOS lets booster show them")
	} else {
		log.Printf("notifications: %s", f.Why)
	}
	n.changed()
}

// faultOf says what a status means for the Operator. While the system asks and
// has no answer, it says denied already.
func faultOf(status int, asking bool) *feed.NoticeFault {
	switch {
	case status > statusDenied:
		return nil
	case status == statusUnknown:
		return &feed.NoticeFault{Why: "macOS' notification service does not answer", Settings: settingsPage}
	case asking || status == statusNotDetermined:
		return &feed.NoticeFault{Why: "macOS asks whether booster may show notifications; they come once you allow them", Settings: settingsPage}
	default:
		return &feed.NoticeFault{Why: "macOS does not let booster show notifications; allow them in System Settings", Settings: settingsPage}
	}
}

func (n *Notifications) serve(r request) error {
	about := r.notice.About
	id := C.CString(n.idOf(about))
	defer C.free(unsafe.Pointer(id))
	if r.withdraw {
		C.notices_withdraw(id)
		return nil
	}
	texts := [...]*C.char{C.CString(about.Session), C.CString(about.Agent), C.CString(r.notice.Title), C.CString(r.notice.Body)}
	defer func() {
		for _, t := range texts {
			C.free(unsafe.Pointer(t))
		}
	}()
	if fault := C.notices_show(id, texts[0], texts[1], texts[2], texts[3], C.bool(r.notice.Urgent)); fault != nil {
		defer C.free(unsafe.Pointer(fault))
		return fmt.Errorf("%s", C.GoString(fault))
	}
	return nil
}

// idOf is the same for each notice of a subject, so that macOS puts the new one
// in the place of the last; a notice about nothing has one of its own.
func (n *Notifications) idOf(about attention.Subject) string {
	if about == nothing {
		n.others++
		return fmt.Sprintf("other/%d", n.others)
	}
	return "about/" + about.Session + "/" + about.Agent
}

func (a answer) String() string {
	switch {
	case a.granted:
		return "granted"
	case a.err != "":
		return "refused, " + a.err
	default:
		return "refused"
	}
}

//export noticesAnswered
func noticesAnswered(granted C.bool, err *C.char) {
	if n := running.Load(); n != nil {
		n.answers <- answer{granted: bool(granted), err: C.GoString(err)} // one request runs at a time
	}
}

//export noticeClicked
func noticeClicked(session, agent *C.char) {
	about := attention.Subject{Session: C.GoString(session), Agent: C.GoString(agent)}
	if n := running.Load(); n != nil && about != nothing {
		log.Printf("notifications: a click on the one of %s", nameOf(about))
		n.open(about)
	}
}

// appName is the name of the app that the program runs from, "" for none.
func appName() string {
	name := C.app_name()
	defer C.free(unsafe.Pointer(name))
	return C.GoString(name)
}

// ClickOpensApp is true: macOS itself opens the app at a click, or brings its
// window to the front.
const ClickOpensApp = true

// The main goroutine stays on the main thread, where the system's calls come.
func init() { runtime.LockOSThread() }

// Main runs run beside the main thread's loop, which the clicks come through. It
// must be called on the main goroutine.
func Main(run func()) {
	go func() {
		run()
		C.loop_stop()
	}()
	C.loop_run()
}

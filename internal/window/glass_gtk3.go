//go:build linux && gtk3

package window

/*
#cgo pkg-config: gtk+-3.0
#include "glass_gtk3.h"
*/
import "C"

import (
	"sync/atomic"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// drawGlass gives a pane's pictures to the window, the newest one each time
// that GTK is ready for one.
func drawGlass(win *application.WebviewWindow) func(px []uint32, columns int, at box) {
	type drawing struct {
		px      []uint32
		columns int
		at      box
	}
	var newest atomic.Pointer[drawing]
	return func(px []uint32, columns int, at box) {
		if newest.Swap(&drawing{px, columns, at}) != nil {
			return // GTK takes this one in place of the one that waits
		}
		application.InvokeAsync(func() {
			d := newest.Swap(nil)
			C.glass_show(win.NativeWindow(), (*C.guint32)(unsafe.Pointer(&d.px[0])), C.int(d.columns), C.int(len(d.px)/d.columns), C.int(d.at.X), C.int(d.at.Y), C.int(d.at.Width/d.columns))
		})
	}
}

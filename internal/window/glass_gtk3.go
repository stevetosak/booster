//go:build linux && gtk3

package window

/*
#cgo pkg-config: gtk+-3.0
#include "glass_gtk3.h"
*/
import "C"

import (
	"image"
	"image/color"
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

// glassUnder gives the glass that the page lies on, as it is at each call.
func glassUnder(win *application.WebviewWindow) func() *image.RGBA {
	return func() *image.RGBA {
		return application.InvokeSyncWithResult(func() *image.RGBA {
			piece := C.glass_piece(win.NativeWindow())
			if piece == nil {
				return nil
			}
			defer C.cairo_surface_destroy(piece)
			columns, rows := int(C.cairo_image_surface_get_width(piece)), int(C.cairo_image_surface_get_height(piece))
			perRow := int(C.cairo_image_surface_get_stride(piece)) / 4
			px := unsafe.Slice((*uint32)(unsafe.Pointer(C.cairo_image_surface_get_data(piece))), perRow*rows)
			img := image.NewRGBA(image.Rect(0, 0, columns, rows))
			for y := range rows {
				for x, c := range px[y*perRow:][:columns] {
					img.SetRGBA(x, y, color.RGBA{uint8(c >> 16), uint8(c >> 8), uint8(c), 255})
				}
			}
			return img
		})
	}
}

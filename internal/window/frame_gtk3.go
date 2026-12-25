//go:build linux && gtk3

package window

/*
#cgo pkg-config: gtk+-3.0
#include <stdlib.h>
#include <glib.h>
#include "frame_gtk3.h"
#include "glass_gtk3.h"
*/
import "C"

import (
	"cmp"
	"errors"
	"image"
	"image/color"
	"log"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/stevetosak/booster/internal/behind"
	"github.com/stevetosak/booster/internal/glass"
)

const (
	// drawnEvent says that the page has drawn its first picture, so the window can show.
	drawnEvent = "booster:drawn"
	// drawLimit is how long the window waits for that.
	drawLimit = 2 * time.Second
	// windowMenuEvent asks for the window manager's menu, at the pointer.
	windowMenuEvent = "booster:window-menu"
)

// The settings of GNOME that the frame follows.
const (
	backgroundSchema = "org.gnome.desktop.background"
	interfaceSchema  = "org.gnome.desktop.interface"
	titleBarSchema   = "org.gnome.desktop.wm.preferences"
)

// ownFrame has the page draw the window's frame with round corners, puts glass
// below it, and leaves the shadow and the edges to GTK. The window stays unseen
// until the page has drawn its first picture: before that it is bare glass.
func ownFrame(app *application.App, f *frame, options *application.WebviewWindowOptions, at *point) func(*application.WebviewWindow) {
	options.Hidden = true // the title bar can go only before the window has a surface
	options.BackgroundType = application.BackgroundTypeTransparent
	options.BackgroundColour = application.NewRGBA(0, 0, 0, 0)
	return func(win *application.WebviewWindow) {
		p := newPane(drawGlass(win))
		d := newDesk(f, p, askDesktop, readPicture)
		reveal := sync.OnceFunc(func() {
			application.InvokeSync(func() { C.frame_reveal(win.NativeWindow()) })
			p.shows()
		})
		app.Event.On(drawnEvent, func(*application.CustomEvent) { reveal() })
		app.Event.On(toneEvent, func(e *application.CustomEvent) {
			tone, through, err := toneOf(e.Data)
			if err != nil {
				log.Printf("the glass keeps its tone: %v", err)
				return
			}
			p.in(tone)
			d.softens(glass.Softness(through))
		})
		app.Event.On(windowMenuEvent, func(*application.CustomEvent) {
			application.InvokeSync(func() { C.frame_menu(win.NativeWindow()) })
		})
		app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
			theDesk.Store(d)
			own, through := false, seeThrough()
			application.InvokeSync(func() {
				own = C.frame_dress(win.NativeWindow(), C.int(through)) != 0
				C.frame_hide(win.NativeWindow())
			})
			f.change(func(s *frameState) { s.Own, s.Glass = own, own && through != 0 })
			win.Show()
			if own {
				watchDesktop()
				windows := others(unseen{})
				if through != 0 {
					windows = othersOf(win)
					under := glassUnder(win)
					f.liesOn(func() *image.RGBA { return p.underCard(under()) })
					go p.run(app.Context())
				}
				go d.follow(app.Context(), windows)
			}
			to := cmp.Or(at, &point{X: -1})
			application.InvokeSync(func() { C.frame_place(win.NativeWindow(), C.int(to.X), C.int(to.Y)) })
			time.AfterFunc(drawLimit, reveal)
		})
	}
}

// seeThrough is 0 where WebKit's DMA-BUF renderer is off: its other one paints
// the page's ground black, so no glass can lie below it. Wails turns it off
// where an NVIDIA GPU draws on X11 (internal/webviewgpu).
func seeThrough() int {
	if v := os.Getenv("WEBKIT_DISABLE_DMABUF_RENDERER"); v != "" && v != "0" {
		return 0
	}
	return 1
}

// theDesk is the desk of the app's one window, for the calls that come from GTK.
var theDesk atomic.Pointer[desk]

//export boosterPlaced
func boosterPlaced(x, y, width, height, filled, round, maximized C.int) {
	d := theDesk.Load()
	d.frame.change(func(s *frameState) { s.Round, s.Maximized = round != 0, maximized != 0 })
	d.stands(place{page: box{X: int(x), Y: int(y), Width: int(width), Height: int(height)}, filled: filled != 0})
}

//export boosterDeskChanged
func boosterDeskChanged() { theDesk.Load().restyle() }

// othersOf sees the windows behind on an X11 desktop. In a Wayland session an
// X11 window could see only the other X11 windows, so it sees none.
func othersOf(win *application.WebviewWindow) others {
	id := application.InvokeSyncWithResult(func() C.ulong { return C.frame_id(win.NativeWindow()) })
	if id == 0 || os.Getenv("WAYLAND_DISPLAY") != "" {
		return unseen{}
	}
	v, err := behind.Of(uint32(id))
	if err != nil {
		log.Printf("the glass shows the desktop without its windows: %v", err)
		return unseen{}
	}
	return v
}

// watchDesktop has GTK tell of each change of the desktop.
func watchDesktop() {
	application.InvokeSync(func() {
		schemas := []*C.char{C.CString(backgroundSchema), C.CString(interfaceSchema), C.CString(titleBarSchema)}
		C.frame_watch(&schemas[0], C.int(len(schemas)))
		for _, s := range schemas {
			C.free(unsafe.Pointer(s))
		}
	})
}

// askDesktop reads the monitors and GNOME's settings.
func askDesktop() desktop {
	out := desktop{colour: color.Black, buttons: ":minimize,maximize,close"}
	application.InvokeSync(func() {
		out.monitors, out.density = readMonitors()
		if !slices.Contains(strings.Split(os.Getenv("XDG_CURRENT_DESKTOP"), ":"), "GNOME") {
			return // another desktop has settings of its own, and GNOME's say nothing about it
		}
		out.paper = wallpaper{uri: setting(backgroundSchema, "picture-uri"), options: setting(backgroundSchema, "picture-options")}
		if dark := setting(backgroundSchema, "picture-uri-dark"); dark != "" && setting(interfaceSchema, "color-scheme") == "prefer-dark" {
			out.paper.uri = dark
		}
		out.colour = colourOf(setting(backgroundSchema, "primary-color"))
		if layout, ok := settingOf(titleBarSchema, "button-layout"); ok {
			out.buttons = layout
		}
		out.doubleClick = setting(titleBarSchema, "action-double-click-titlebar")
	})
	return out
}

// setting reads a setting of the desktop; "" where there is none.
func setting(schema, key string) string {
	v, _ := settingOf(schema, key)
	return v
}

func settingOf(schema, key string) (string, bool) {
	s, k := C.CString(schema), C.CString(key)
	defer C.free(unsafe.Pointer(s))
	defer C.free(unsafe.Pointer(k))
	v := C.frame_setting(s, k)
	if v == nil {
		return "", false
	}
	defer C.g_free(C.gpointer(v))
	return C.GoString(v), true
}

// readMonitors gives the monitors and how many px of the screen a px of the
// page has. A window that knows no place of its own gets one monitor only: its
// page takes the middle of it.
func readMonitors() ([]box, int) {
	const most = 16
	var at [4 * most]C.int
	var density C.int
	out := make([]box, min(most, C.frame_monitors(&at[0], most, &density)))
	for i := range out {
		m := at[4*i:]
		out[i] = box{X: int(m[0]), Y: int(m[1]), Width: int(m[2]), Height: int(m[3])}
	}
	return out, int(density)
}

// pictureWidth is how many px of a desktop's picture are read across: twice
// what the glass has of a monitor.
const pictureWidth = 640

// readPicture reads a picture, small enough for the glass, and its own size.
func readPicture(path string) (image.Image, image.Point, error) {
	name := C.CString(path)
	defer C.free(unsafe.Pointer(name))
	p := C.frame_read(name, pictureWidth)
	defer C.frame_free(&p)
	if p.pixbuf == nil {
		return nil, image.Point{}, errors.New(C.GoString(p.fault))
	}
	size := p.stride*(p.height-1) + p.width*p.channels // the last line can end with its last px
	return pixels{
		at:    C.GoBytes(unsafe.Pointer(p.pixels), size),
		width: int(p.width), height: int(p.height), stride: int(p.stride), channels: int(p.channels),
	}, image.Pt(int(p.full_width), int(p.full_height)), nil
}

// pixels is a picture as GTK gives it: 8 bits each of red, green, blue and at
// times alpha, which the desktop does not look at.
type pixels struct {
	at                              []byte
	width, height, stride, channels int
}

func (p pixels) ColorModel() color.Model { return color.RGBAModel }
func (p pixels) Bounds() image.Rectangle { return image.Rect(0, 0, p.width, p.height) }
func (p pixels) At(x, y int) color.Color {
	i := y*p.stride + x*p.channels
	return color.RGBA{p.at[i], p.at[i+1], p.at[i+2], 255}
}

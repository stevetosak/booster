//go:build linux && gtk3

package window

/*
#cgo pkg-config: gtk+-3.0
#include <stdlib.h>
#include <glib.h>
#include "frame_gtk3.h"
*/
import "C"

import (
	"cmp"
	"errors"
	"fmt"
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

	"github.com/stevetosak/booster/internal/glass"
)

const (
	// drawnEvent says that the page has drawn itself, so the window can show.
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

// ownFrame has the page draw the window's frame, with round corners and glass,
// and leaves the shadow and the edges to GTK. The window stays unseen until the
// page has drawn itself: before that it is a hole with a shadow round it.
func ownFrame(app *application.App, f *frame, options *application.WebviewWindowOptions, at *point) func(*application.WebviewWindow) {
	options.Hidden = true // the title bar can go only before the window has a surface
	options.BackgroundType = application.BackgroundTypeTransparent
	options.BackgroundColour = application.NewRGBA(0, 0, 0, 0)
	return func(win *application.WebviewWindow) {
		reveal := sync.OnceFunc(func() {
			application.InvokeSync(func() { C.frame_reveal(win.NativeWindow(), 1) })
		})
		app.Event.On(drawnEvent, func(*application.CustomEvent) { reveal() })
		app.Event.On(windowMenuEvent, func(*application.CustomEvent) {
			application.InvokeSync(func() { C.frame_menu(win.NativeWindow()) })
		})
		app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
			d := &desk{frame: f, changed: make(chan struct{}, 1)}
			theDesk.Store(d)
			own := false
			application.InvokeSync(func() {
				own = C.frame_dress(win.NativeWindow(), C.int(seeThrough())) != 0
				C.frame_reveal(win.NativeWindow(), 0)
			})
			f.change(func(s *frameState) { s.Own = own })
			if own {
				go d.follow()
			}
			win.Show()
			to := cmp.Or(at, &point{X: -1})
			application.InvokeSync(func() { C.frame_place(win.NativeWindow(), C.int(to.X), C.int(to.Y)) })
			time.AfterFunc(drawLimit, reveal)
		})
	}
}

// seeThrough is 0 where WebKit's DMA-BUF renderer is off: its other one paints
// the page's ground black. Wails turns it off where an NVIDIA GPU draws on X11
// (internal/webviewgpu).
func seeThrough() int {
	if v := os.Getenv("WEBKIT_DISABLE_DMABUF_RENDERER"); v != "" && v != "0" {
		return 0
	}
	return 1
}

// desk follows the desktop for the frame: its picture, its monitors and how it
// wants its windows.
type desk struct {
	frame   *frame
	changed chan struct{}
	shown   wallpaper // what the glass is made from now
	count   int       // the pictures so far: each has paths of its own
}

// wallpaper is what GNOME draws on the desktop.
type wallpaper struct{ uri, options string }

// theDesk is the desk of the app's one window, for the calls that come from GTK.
var theDesk atomic.Pointer[desk]

//export boosterPlaced
func boosterPlaced(x, y, known, round, maximized C.int) {
	theDesk.Load().frame.change(func(s *frameState) {
		s.At = nil
		if known != 0 {
			s.At = &point{X: int(x), Y: int(y)}
		}
		s.Round, s.Maximized = round != 0, maximized != 0
	})
}

//export boosterDeskChanged
func boosterDeskChanged() {
	select {
	case theDesk.Load().changed <- struct{}{}:
	default:
	}
}

// settle is how long the desk waits after a change: GNOME writes a new picture
// as several settings.
const settle = 150 * time.Millisecond

// follow reads the desktop, and again after each change.
func (d *desk) follow() {
	application.InvokeSync(func() {
		schemas := []*C.char{C.CString(backgroundSchema), C.CString(interfaceSchema), C.CString(titleBarSchema)}
		C.frame_watch(&schemas[0], C.int(len(schemas)))
		for _, s := range schemas {
			C.free(unsafe.Pointer(s))
		}
	})
	for {
		d.read()
		<-d.changed
		time.Sleep(settle)
		select {
		case <-d.changed:
		default:
		}
	}
}

func (d *desk) read() {
	var monitors []box
	var paper wallpaper
	var ground color.Color = color.Black
	buttons, action := ":minimize,maximize,close", ""
	application.InvokeSync(func() {
		monitors = readMonitors()
		if !slices.Contains(strings.Split(os.Getenv("XDG_CURRENT_DESKTOP"), ":"), "GNOME") {
			return // another desktop has settings of its own, and GNOME's say nothing about it
		}
		paper = wallpaper{uri: setting(backgroundSchema, "picture-uri"), options: setting(backgroundSchema, "picture-options")}
		if dark := setting(backgroundSchema, "picture-uri-dark"); dark != "" && setting(interfaceSchema, "color-scheme") == "prefer-dark" {
			paper.uri = dark
		}
		ground = colourOf(setting(backgroundSchema, "primary-color"))
		if layout, ok := settingOf(titleBarSchema, "button-layout"); ok {
			buttons = layout
		}
		action = setting(titleBarSchema, "action-double-click-titlebar")
	})
	d.frame.change(func(s *frameState) {
		s.Monitors = monitors
		s.Plain = &plain{Dark: hex(glass.Dark.Plain(ground)), Light: hex(glass.Light.Plain(ground))}
		s.Left, s.Right = buttonsOf(buttons)
		s.DoubleClick = doubleClickOf(action)
	})
	if paper == d.shown {
		return
	}
	d.shown = paper
	p, jpegs, err := d.glassOf(paper)
	if err != nil {
		log.Printf("the glass has no picture of the desktop: %v", err)
	}
	d.frame.show(p, jpegs)
}

// glassOf makes the glass of a wallpaper; nil for a desktop with no picture.
func (d *desk) glassOf(paper wallpaper) (*picture, map[string][]byte, error) {
	fit := fitOf(paper.options)
	if fit == "" || paper.uri == "" {
		return nil, nil, nil
	}
	path, err := pictureFile(paper.uri)
	if err != nil {
		return nil, nil, err
	}
	img, width, height, err := readPicture(path)
	if err != nil {
		return nil, nil, fmt.Errorf("%s: %w", path, err)
	}
	made := glass.Of(img)
	dark, err := made.JPEG(glass.Dark)
	if err != nil {
		return nil, nil, err
	}
	light, err := made.JPEG(glass.Light)
	if err != nil {
		return nil, nil, err
	}
	d.count++
	at := fmt.Sprintf("/glass/%d/", d.count)
	p := &picture{Dark: at + "dark.jpg", Light: at + "light.jpg", Width: width, Height: height, Fit: fit}
	return p, map[string][]byte{p.Dark: dark, p.Light: light}, nil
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

func readMonitors() []box {
	const most = 16
	var at [4 * most]C.int
	out := make([]box, C.frame_monitors(&at[0], most))
	for i := range out {
		m := at[4*i:]
		out[i] = box{X: int(m[0]), Y: int(m[1]), Width: int(m[2]), Height: int(m[3])}
	}
	return out
}

// readPicture reads a picture, small enough for the glass, and its own size.
func readPicture(path string) (img image.Image, width, height int, err error) {
	name := C.CString(path)
	defer C.free(unsafe.Pointer(name))
	p := C.frame_read(name, 2*glass.Width)
	defer C.frame_free(&p)
	if p.pixbuf == nil {
		return nil, 0, 0, errors.New(C.GoString(p.fault))
	}
	size := p.stride*(p.height-1) + p.width*p.channels // the last line can end with its last px
	return pixels{
		at:    C.GoBytes(unsafe.Pointer(p.pixels), size),
		width: int(p.width), height: int(p.height), stride: int(p.stride), channels: int(p.channels),
	}, int(p.full_width), int(p.full_height), nil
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

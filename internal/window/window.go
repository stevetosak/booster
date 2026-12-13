// Package window is booster's Wails window. The page talks to the core
// directly over loopback TCP (see package core), so the window carries no
// bindings and relays no data; closing it leaves the core and its sessions
// running. A page that loses its core asks the window for core.json, and the
// window finds the core, or starts one. An instance has one window: a second
// start brings it to the front. The keys the shell takes before the page sees
// them reach the page as events (shellKeys), and a close waits for the page to
// save its files (closeGate).
package window

import (
	"io/fs"
	"net/url"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/stevetosak/booster/internal/core"
)

// PageOrigin is where Wails serves the page on Linux and macOS; the core lets
// in only this origin over TCP.
const PageOrigin = "wails://localhost"

// Options configure the window.
type Options struct {
	// App names the instance to the desktop.
	App string
	// Page is the built page: index.html and its assets.
	Page fs.FS
	// Core tells the page where the core listens and which token it takes.
	Core core.Info
	// Locate finds the core for a page that lost it: the one that answers,
	// or one it starts.
	Locate func() (core.Info, error)
	// Home is the folder the page offers for a session in no Project.
	Home string
	// Session is the session to show first; none when empty.
	Session string
	// X and Y place the window; a negative value leaves it to the window
	// manager.
	X, Y int
}

// Run opens the window and returns when it closes.
func Run(opts Options) error {
	var current atomic.Pointer[application.WebviewWindow]
	app := application.New(application.Options{
		Name:   "booster",
		Assets: application.AssetOptions{Handler: assets(opts, application.AssetFileServerFS(opts.Page))},
		Linux:  application.LinuxOptions{ProgramName: opts.App},
		// As on Linux: a closed window ends the app, and the next start makes a
		// new one. An app with no window would only come to the front.
		Mac: application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		// The core tells the page which session to show, so a second start
		// has only to raise the window.
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "io.github.stevetosak." + opts.App,
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				if win := current.Load(); win != nil {
					raise(win)
				}
			},
		},
	})
	win := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "booster",
		Width:            1400,
		Height:           900,
		BackgroundColour: application.NewRGB(24, 24, 27),
		URL:              pageURL(opts),
		DevToolsEnabled:  true,
	})
	current.Store(win)
	for accelerator, key := range shellKeys {
		win.RegisterKeyBinding(accelerator, func(application.Window) { win.EmitEvent(shellKeyEvent, key) })
	}
	gate := newCloseGate(func() { win.EmitEvent(closingEvent) }, win.Close, closeLimit)
	win.RegisterHook(events.Common.WindowClosing, gate.closing)
	app.Event.On(savedEvent, func(*application.CustomEvent) { gate.saved() })
	if opts.X >= 0 && opts.Y >= 0 {
		win.OnWindowEvent(events.Common.WindowShow, func(*application.WindowEvent) { win.SetPosition(opts.X, opts.Y) })
	}
	return app.Run()
}

// Wails' GTK window takes Ctrl+Z and Ctrl+Shift+Z before the page sees them
// and, with no binding of its own for them, runs the web view's undo and redo
// of a text field: the editor reads that as a new edit, and a terminal's
// program never gets the key. booster binds them, and the page sends each to
// what has the keys (frontend/src/shellKeys.ts).
var shellKeys = map[string]string{"Ctrl+Z": "undo", "Ctrl+Shift+Z": "redo"}

// shellKeyEvent is the event that carries a key the shell took to the page.
const shellKeyEvent = "booster:key"

// The window asks the page to save the files with edits before it closes,
// and the page answers when the saves end (frontend/src/platform.ts); the
// window closes after closeLimit without an answer.
const (
	closingEvent = "booster:closing"
	savedEvent   = "booster:saved"
	closeLimit   = 3 * time.Second
)

// pageURL hands the core's address and token to the page in its query.
func pageURL(opts Options) string {
	a := addressOf(opts.Core)
	q := url.Values{"core": {a.Base}, "token": {a.Token}, "home": {opts.Home}, "session": {opts.Session}}
	return "/?" + q.Encode()
}

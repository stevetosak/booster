// Package window is booster's Wails window. The page talks to the core
// directly over loopback TCP (see package core), so the window carries no
// bindings and relays no data; closing it leaves the core and its sessions
// running. A page that loses its core asks the window for core.json, and the
// window finds the core, or starts one. An instance has one window: a second
// start brings it to the front. The keys the shell takes before the page sees
// them reach the page as events (shellKeyEvent), and a close, and on macOS a
// quit, waits for the page to save its files (closeGate). With GTK 3 the page
// draws the window's frame too (frame). What a system's windows need beyond
// that is in its system_*.go.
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
	gate := newCloseGate(func() { current.Load().EmitEvent(closingEvent) }, func() { current.Load().Close() }, closeLimit)
	frame := newFrame(func(s frameState) { current.Load().EmitEvent(frameEvent, s) })
	app := application.New(application.Options{
		Name:   "booster",
		Assets: application.AssetOptions{Handler: assets(opts, frame, application.AssetFileServerFS(opts.Page))},
		Linux:  application.LinuxOptions{ProgramName: opts.App},
		// As on Linux: a closed window ends the app, and the next start makes a
		// new one. An app with no window would only come to the front.
		Mac:        application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		ShouldQuit: shouldQuit(gate),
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
	options := application.WebviewWindowOptions{
		Title:            "booster",
		Width:            1400,
		Height:           900,
		BackgroundColour: windowGround,
		URL:              pageURL(opts),
		DevToolsEnabled:  true,
		Mac:              macWindow,
	}
	var at *point // the middle of the screen, unless a place was asked for
	if opts.X >= 0 && opts.Y >= 0 {
		at = &point{X: opts.X, Y: opts.Y}
	}
	dress := ownFrame(app, frame, &options, at)
	win := app.Window.NewWithOptions(options)
	current.Store(win)
	dress(win)
	fit(app, win)
	win.RegisterHook(events.Common.WindowClosing, gate.closing)
	app.Event.On(savedEvent, func(*application.CustomEvent) { gate.saved() })
	return app.Run()
}

// windowGround is what shows before the page does: the ground of the theme that
// booster starts with (internal/theme).
var windowGround = application.NewRGB(14, 32, 52)

// macWindow is the window's look on macOS: the title bar takes windowGround.
// Esc stays in the page, where it stops an agent, and does not end the full
// screen.
var macWindow = application.MacWindow{
	TitleBar:                     application.MacTitleBar{AppearsTransparent: true},
	Appearance:                   application.NSAppearanceNameDarkAqua,
	TabbingMode:                  application.MacWindowTabbingModeDisallowed,
	DisableEscapeExitsFullscreen: true,
}

// shellKeyEvent is the event that carries an undo or a redo to the page where
// the shell takes its key or its menu item (frontend/src/shellKeys.ts).
const (
	shellKeyEvent = "booster:key"
	shellUndo     = "undo"
	shellRedo     = "redo"
)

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

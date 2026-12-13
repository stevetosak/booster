package window

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Cocoa -framework WebKit
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

// serve_main lets the main thread's loop run for a moment.
static void serve_main(void) { CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true); }

// keep_timers has the page of a hidden window keep its timers. WebKit slows them
// to one a second, so a terminal would fall behind its program. The switch is
// WebKit's own and not in its headers, so a version without it returns false.
static bool keep_timers(void *window) {
	id host = (__bridge id)window;
	if (![host respondsToSelector:@selector(webView)]) return false;
	WKWebView *view = [host valueForKey:@"webView"];
	WKPreferences *preferences = view.configuration.preferences;
	SEL throttle = NSSelectorFromString(@"_setHiddenPageDOMTimerThrottlingEnabled:");
	if (![preferences respondsToSelector:throttle]) return false;
	((void (*)(id, SEL, BOOL))[preferences methodForSelector:throttle])(preferences, throttle, NO);
	return true;
}
*/
import "C"

import (
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// shouldQuit holds Cmd+Q, Quit in the Dock and a logout until the page has
// saved. It never answers no, which would cancel a logout.
func shouldQuit(gate *closeGate) func() bool {
	return func() bool {
		gate.quitting(func() { C.serve_main() })
		return true
	}
}

// fit gives the app its menu bar, and has the page work on while its window is
// hidden.
func fit(app *application.App, win *application.WebviewWindow) {
	app.Menu.Set(menuBar(app, func(event string, data ...any) { win.EmitEvent(event, data...) }))
	win.OnWindowEvent(events.Common.WindowRuntimeReady, func(*application.WindowEvent) {
		application.InvokeSync(func() {
			if window := win.NativeWindow(); window != nil && !bool(C.keep_timers(window)) {
				log.Print("this WebKit has no switch for the timers of a hidden page: a hidden window falls behind")
			}
		})
	})
}

// menuEvent is the event that carries a command of the menu bar to the page
// (frontend/src/platform.ts).
const menuEvent = "booster:menu"

// menuBar has what macOS gives an app and what its text fields need. The page
// gets a key before the menu bar does, so a key that the page takes never
// reaches its item; the terminals and the editor copy and paste that way.
func menuBar(app *application.App, emit func(event string, data ...any)) *application.Menu {
	bar := app.Menu.New()
	role := func(m *application.Menu, label, key string, r application.Role) {
		item := m.Add(label).SetRole(r)
		if key != "" {
			item.SetAccelerator(key)
		}
	}

	booster := bar.AddSubmenu("booster")
	role(booster, "About booster", "", application.About)
	booster.AddSeparator()
	booster.Add("Settings…").SetAccelerator("Cmd+,").OnClick(func(*application.Context) { emit(menuEvent, "settings") })
	booster.AddSeparator()
	role(booster, "Hide booster", "Cmd+H", application.Hide)
	role(booster, "Hide Others", "Cmd+Option+H", application.HideOthers)
	role(booster, "Show All", "", application.ShowAll)
	booster.AddSeparator()
	role(booster, "Quit booster", "Cmd+Q", application.Quit)

	edit := bar.AddSubmenu("Edit")
	edit.Add("Undo").SetAccelerator("Cmd+Z").OnClick(func(*application.Context) { emit(shellKeyEvent, shellUndo) })
	edit.Add("Redo").SetAccelerator("Cmd+Shift+Z").OnClick(func(*application.Context) { emit(shellKeyEvent, shellRedo) })
	edit.AddSeparator()
	role(edit, "Cut", "Cmd+X", application.Cut)
	role(edit, "Copy", "Cmd+C", application.Copy)
	role(edit, "Paste", "Cmd+V", application.Paste)
	role(edit, "Select All", "Cmd+A", application.SelectAll)

	window := bar.AddSubmenu("Window")
	role(window, "Minimize", "Cmd+M", application.Minimise)
	role(window, "Zoom", "", application.Zoom)
	role(window, "Enter Full Screen", "Ctrl+Cmd+F", application.ToggleFullscreen)
	return bar
}

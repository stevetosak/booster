//go:build !darwin

package window

import "github.com/wailsapp/wails/v3/pkg/application"

// shouldQuit is nil: the app ends with its window, whose close waits for the
// page.
func shouldQuit(*closeGate) func() bool { return nil }

// fit binds the keys that Wails' GTK window takes before the page sees them. It
// takes Ctrl+Z and Ctrl+Shift+Z and, with no binding of its own for them, runs
// the web view's undo and redo of a text field: the editor reads that as a new
// edit, and a terminal's program never gets the key. The page sends each to what
// has the keys.
func fit(_ *application.App, win *application.WebviewWindow) {
	for accelerator, key := range map[string]string{"Ctrl+Z": shellUndo, "Ctrl+Shift+Z": shellRedo} {
		win.RegisterKeyBinding(accelerator, func(application.Window) { win.EmitEvent(shellKeyEvent, key) })
	}
}

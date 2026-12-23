//go:build !(linux && gtk3)

package window

import (
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// ownFrame leaves the window's frame to the system, and the page draws none.
func ownFrame(_ *application.App, _ *frame, _ *application.WebviewWindowOptions, at *point) func(*application.WebviewWindow) {
	return func(win *application.WebviewWindow) {
		if at != nil {
			win.OnWindowEvent(events.Common.WindowShow, func(*application.WindowEvent) { win.SetPosition(at.X, at.Y) })
		}
	}
}

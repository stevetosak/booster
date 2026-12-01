//go:build !(linux && gtk3)

package window

import "github.com/wailsapp/wails/v3/pkg/application"

// raise shows the window and brings it to the front.
func raise(win *application.WebviewWindow) {
	win.Show().Focus()
}

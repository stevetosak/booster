//go:build linux && gtk3

package window

/*
#cgo pkg-config: gtk+-3.0
#include <gtk/gtk.h>
#include <gdk/gdkx.h>

// raise_window brings the window to the front with the X server's current
// time. gtk_window_present takes the time of the window's own last input,
// which is older than the click on a notification in GNOME Shell (42 hands
// the program no activation token), so mutter refuses it and only marks the
// window as ready.
static void raise_window(void *window) {
	GtkWindow *win = GTK_WINDOW(window);
	GdkWindow *gdk = gtk_widget_get_window(GTK_WIDGET(win));
	if (gdk != NULL && GDK_IS_X11_WINDOW(gdk)) {
		gtk_window_present_with_time(win, gdk_x11_get_server_time(gdk));
		return;
	}
	gtk_window_present(win);
}
*/
import "C"

import "github.com/wailsapp/wails/v3/pkg/application"

// raise shows the window and brings it to the front. It must not run on the
// main thread.
func raise(win *application.WebviewWindow) {
	win.Show()
	native := win.NativeWindow()
	if native == nil {
		return
	}
	application.InvokeSync(func() { C.raise_window(native) })
}

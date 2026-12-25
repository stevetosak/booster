//go:build linux && gtk3

#include "frame_gtk3.h"

#include <gdk/gdkx.h>
#include <gtk/gtk.h>

#include "_cgo_export.h"
#include "glass_gtk3.h"

// The shadow, round the corners that the page draws (frontend/src/styles/frame.css).
// The margin is how far from the window a drag still resizes it; a click
// farther out goes through the shadow to what lies below.
static const char *look =
	"window.booster decoration { margin: 10px; border: none; border-radius: 26px; background: none;"
	" box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.5), 0 14px 32px rgba(2, 6, 12, 0.55); }"
	"window.booster.square decoration { border-radius: 0; }"
	"window.booster.maximized decoration, window.booster.fullscreen decoration, window.booster.tiled decoration"
	" { margin: 0; border-radius: 0; box-shadow: none; }";

static int shows_behind; // through the page's corners

// page_in is the page's box in the window's surface, which has the shadow round it.
static int page_in(GtkWidget *window, GdkRectangle *at) {
	GtkWidget *page = gtk_bin_get_child(GTK_BIN(window));
	if (page == NULL) return 0;
	at->width = gtk_widget_get_allocated_width(page);
	at->height = gtk_widget_get_allocated_height(page);
	return gtk_widget_translate_coordinates(page, window, 0, 0, &at->x, &at->y);
}

// told is what the window said of itself last, but for its place.
static struct {
	GdkRectangle page;
	int filled, round, maximized;
} told;

static guint rest; // the timer that waits for the end of a move

// tell says where the page is and how the window stands.
static void tell(GtkWidget *window) {
	GdkWindow *surface = gtk_widget_get_window(window);
	int x = 0, y = 0;
	if (surface == NULL) return; // it was closed
	if (GDK_IS_X11_WINDOW(surface)) gdk_window_get_origin(surface, &x, &y); // Wayland tells no window its place
	boosterPlaced(x + told.page.x, y + told.page.y, told.page.width, told.page.height, told.filled, told.round, told.maximized);
}

static gboolean on_rest(gpointer window) {
	rest = 0;
	tell(window);
	return G_SOURCE_REMOVE;
}

// placed takes each event of a window that moves, grows or changes its state.
// The glass follows a move by itself, so booster hears of it once it has ended.
static void placed(GtkWidget *window) {
	GdkWindow *surface = gtk_widget_get_window(window);
	GdkRectangle page;
	if (surface == NULL || !page_in(window, &page)) return;
	GdkWindowState state = gdk_window_get_state(surface);
	int filled = (state & (GDK_WINDOW_STATE_MAXIMIZED | GDK_WINDOW_STATE_FULLSCREEN | GDK_WINDOW_STATE_TILED)) != 0;
	int round = shows_behind && !filled, maximized = (state & GDK_WINDOW_STATE_MAXIMIZED) != 0;
	if (gdk_rectangle_equal(&page, &told.page) && filled == told.filled && round == told.round && maximized == told.maximized) {
		glass_moves(window);
		if (rest != 0) g_source_remove(rest);
		rest = g_timeout_add_full(G_PRIORITY_DEFAULT, 150, on_rest, g_object_ref(window), g_object_unref);
		return;
	}
	told.page = page, told.filled = filled, told.round = round, told.maximized = maximized;
	glass_lies(window, &page, round);
	tell(window);
}

static gboolean on_event(GtkWidget *window, GdkEvent *event, gpointer data) {
	placed(window);
	return FALSE;
}

static void on_allocate(GtkWidget *window, GdkRectangle *size, gpointer data) { placed(window); }

int frame_dress(void *w, int see_through) {
	GtkWidget *window = w;
	if (!gdk_screen_is_composited(gtk_widget_get_screen(window))) return 0;
	shows_behind = see_through;
	// A window with a title bar of its own gets no frame from the window
	// manager. This one is empty, so the page has the whole window.
	GtkWidget *bar = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 0);
	gtk_widget_set_no_show_all(bar, TRUE);
	gtk_window_set_titlebar(GTK_WINDOW(window), bar);

	gtk_style_context_add_class(gtk_widget_get_style_context(window), "booster");
	if (!see_through) gtk_style_context_add_class(gtk_widget_get_style_context(window), "square");
	GtkCssProvider *style = gtk_css_provider_new();
	gtk_css_provider_load_from_data(style, look, -1, NULL);
	gtk_style_context_add_provider_for_screen(gtk_widget_get_screen(window), GTK_STYLE_PROVIDER(style), GTK_STYLE_PROVIDER_PRIORITY_USER + 1);
	g_object_unref(style);

	// Not after GTK's own handler of a configure: that one ends the signal.
	g_signal_connect(window, "configure-event", G_CALLBACK(on_event), NULL);
	g_signal_connect(window, "window-state-event", G_CALLBACK(on_event), NULL);
	g_signal_connect_after(window, "size-allocate", G_CALLBACK(on_allocate), NULL);
	if (see_through) glass_under(window);
	return 1;
}

void frame_hide(void *window) { gtk_widget_set_opacity(GTK_WIDGET(window), 0); }

static gint64 began; // when the window began to come in, in us

static gboolean on_reveal(gpointer window) {
	double part = (g_get_monotonic_time() - began) / 130000.0;
	gtk_widget_set_opacity(GTK_WIDGET(window), MIN(part, 1));
	return part < 1 ? G_SOURCE_CONTINUE : G_SOURCE_REMOVE;
}

void frame_reveal(void *window) {
	gboolean moves = TRUE;
	g_object_get(gtk_widget_get_settings(GTK_WIDGET(window)), "gtk-enable-animations", &moves, NULL);
	began = moves ? g_get_monotonic_time() : 0;
	if (on_reveal(window)) g_timeout_add_full(G_PRIORITY_HIGH, 8, on_reveal, g_object_ref(window), g_object_unref);
}

void frame_place(void *window, int x, int y) {
	GdkWindow *surface = gtk_widget_get_window(GTK_WIDGET(window));
	GdkRectangle page, room;
	if (surface == NULL || !page_in(GTK_WIDGET(window), &page)) return;
	if (x < 0) {
		gdk_monitor_get_workarea(gdk_display_get_monitor_at_window(gdk_window_get_display(surface), surface), &room);
		x = room.x + MAX(0, room.width - page.width) / 2;
		y = room.y + MAX(0, room.height - page.height) / 2;
	}
	gtk_window_move(GTK_WINDOW(window), x, y); // of a window that shows, GTK moves what is seen, without the shadow
}

unsigned long frame_id(void *window) {
	GdkWindow *surface = gtk_widget_get_window(GTK_WIDGET(window));
	return surface != NULL && GDK_IS_X11_WINDOW(surface) ? gdk_x11_window_get_xid(surface) : 0;
}

void frame_menu(void *window) {
	GdkWindow *surface = gtk_widget_get_window(GTK_WIDGET(window));
	if (surface == NULL) return;
	GdkDevice *pointer = gdk_seat_get_pointer(gdk_display_get_default_seat(gdk_window_get_display(surface)));
	int x, y, root_x, root_y;
	gdk_window_get_device_position(surface, pointer, &x, &y, NULL);
	gdk_device_get_position(pointer, NULL, &root_x, &root_y);
	GdkEvent *event = gdk_event_new(GDK_BUTTON_PRESS);
	event->button.window = g_object_ref(surface);
	event->button.button = GDK_BUTTON_SECONDARY;
	event->button.x = x;
	event->button.y = y;
	event->button.x_root = root_x;
	event->button.y_root = root_y;
	gdk_event_set_device(event, pointer);
	gdk_window_show_window_menu(surface, event);
	gdk_event_free(event);
}

// settings_of is NULL for a schema that is not installed: g_settings_new would end the program.
static GSettings *settings_of(const char *schema, const char *key) {
	GSettingsSchemaSource *source = g_settings_schema_source_get_default();
	GSettingsSchema *found = source == NULL ? NULL : g_settings_schema_source_lookup(source, schema, TRUE);
	if (found == NULL) return NULL;
	gboolean has = key == NULL || g_settings_schema_has_key(found, key);
	g_settings_schema_unref(found);
	return has ? g_settings_new(schema) : NULL;
}

char *frame_setting(const char *schema, const char *key) {
	GSettings *settings = settings_of(schema, key);
	if (settings == NULL) return NULL;
	char *value = g_settings_get_string(settings, key);
	g_object_unref(settings);
	return value;
}

static void on_setting(GSettings *settings, const char *key, gpointer data) { boosterDeskChanged(); }
static void on_monitors(GdkScreen *screen, gpointer data) { boosterDeskChanged(); }

void frame_watch(const char **schemas, int count) {
	for (int i = 0; i < count; i++) {
		GSettings *settings = settings_of(schemas[i], NULL); // lives as long as the program
		if (settings != NULL) g_signal_connect(settings, "changed", G_CALLBACK(on_setting), NULL);
	}
	g_signal_connect(gdk_screen_get_default(), "monitors-changed", G_CALLBACK(on_monitors), NULL);
}

int frame_monitors(int *out, int most, int *density) {
	GdkDisplay *display = gdk_display_get_default();
	int count = gdk_display_get_n_monitors(display);
	int places = GDK_IS_X11_DISPLAY(display);
	*density = places && count > 0 ? gdk_monitor_get_scale_factor(gdk_display_get_monitor(display, 0)) : 1; // X11 has one for all
	if (!places) count = MIN(count, 1);
	for (int i = 0; i < count && i < most; i++) {
		GdkRectangle r;
		gdk_monitor_get_geometry(gdk_display_get_monitor(display, i), &r);
		int *at = out + 4 * i;
		at[0] = r.x, at[1] = r.y, at[2] = r.width, at[3] = r.height;
	}
	return count < most ? count : most;
}

frame_picture frame_read(const char *path, int width) {
	frame_picture p = {0};
	if (gdk_pixbuf_get_file_info(path, &p.full_width, &p.full_height) == NULL) {
		p.fault = g_strdup("no picture that GTK reads");
		return p;
	}
	GError *fault = NULL;
	GdkPixbuf *read = gdk_pixbuf_new_from_file_at_scale(path, width, -1, TRUE, &fault);
	if (read == NULL) {
		p.fault = g_strdup(fault->message);
		g_error_free(fault);
		return p;
	}
	// The desktop turns a photograph as its camera was held, and so does this.
	GdkPixbuf *upright = gdk_pixbuf_apply_embedded_orientation(read);
	if ((gdk_pixbuf_get_width(upright) > gdk_pixbuf_get_height(upright)) != (gdk_pixbuf_get_width(read) > gdk_pixbuf_get_height(read))) {
		int turned = p.full_width;
		p.full_width = p.full_height;
		p.full_height = turned;
	}
	g_object_unref(read);
	p.pixbuf = upright;
	p.pixels = gdk_pixbuf_read_pixels(upright);
	p.width = gdk_pixbuf_get_width(upright);
	p.height = gdk_pixbuf_get_height(upright);
	p.stride = gdk_pixbuf_get_rowstride(upright);
	p.channels = gdk_pixbuf_get_n_channels(upright);
	return p;
}

void frame_free(frame_picture *p) {
	if (p->pixbuf != NULL) g_object_unref(p->pixbuf);
	g_free(p->fault);
}

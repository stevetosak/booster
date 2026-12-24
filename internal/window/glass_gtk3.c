//go:build linux && gtk3

#include "glass_gtk3.h"

#include <gdk/gdkx.h>
#include <string.h>

enum {
	corner = 26, // the page's: --radius-window in frontend/src/theme/tokens.css
	pace = 4,    // the least time between two steps of a move, in ms: a mouse can tell a thousand places each second
	calm = 300,  // how long after the last change of the glass the page is given back, in ms
};

// picture is what lies behind, small, and where that is on the desktop.
static struct {
	cairo_surface_t *px; // NULL before the first one
	int columns, rows, x, y, each;
} picture;

// page is the web view, and its box in the window.
static struct {
	GtkWidget *view;
	GdkRectangle box;
	int round;
} page;

// The page is kept as it was drawn last while only the glass changes: WebKit
// gives all of it anew each time that it is asked, and is asked now only when
// it has something new.
static struct {
	guint until; // the timer that ends it; 0 while nothing is kept
	cairo_surface_t *px;
	gboolean stale;
} kept;

// A move is drawn in steps.
static struct {
	guint next;
	gint64 last;
} step;

// find_view finds the web view that Wails put in the window.
static void find_view(GtkWidget *widget, gpointer found) {
	GtkWidget **view = found;
	if (*view != NULL) return;
	GType type = g_type_from_name("WebKitWebView");
	if (type != 0 && g_type_is_a(G_OBJECT_TYPE(widget), type)) *view = widget;
	else if (GTK_IS_CONTAINER(widget)) gtk_container_forall(GTK_CONTAINER(widget), find_view, found);
}

// lies_on answers where the page begins on the picture, in px of the window. A
// window on Wayland knows no place of its own and takes the middle.
static void lies_on(GtkWidget *window, int *x, int *y) {
	GdkWindow *surface = gtk_widget_get_window(window);
	if (!GDK_IS_X11_WINDOW(surface)) {
		*x = (picture.columns * picture.each - page.box.width) / 2;
		*y = (picture.rows * picture.each - page.box.height) / 2;
		return;
	}
	gdk_window_get_origin(surface, x, y); // where it is now: the events of a move tell older places too
	*x += page.box.x - picture.x;
	*y += page.box.y - picture.y;
}

// glass_of gives the picture as the page lies on it, in px of the page.
static cairo_pattern_t *glass_of(GtkWidget *window) {
	int x, y;
	lies_on(window, &x, &y);
	cairo_pattern_t *glass = cairo_pattern_create_for_surface(picture.px);
	cairo_matrix_t small;
	cairo_matrix_init_scale(&small, 1.0 / picture.each, 1.0 / picture.each);
	cairo_matrix_translate(&small, x, y);
	cairo_pattern_set_matrix(glass, &small);
	cairo_pattern_set_filter(glass, CAIRO_FILTER_BILINEAR);
	cairo_pattern_set_extend(glass, CAIRO_EXTEND_PAD);
	return glass;
}

static void quarter(cairo_t *cr, double x, double y, double from) {
	cairo_move_to(cr, x, y);
	cairo_arc(cr, x, y, corner, from, from + G_PI / 2);
	cairo_close_path(cr);
	cairo_fill(cr);
}

// on_draw draws the glass before GTK draws the shadow and the page over it.
static gboolean on_draw(GtkWidget *window, cairo_t *cr, gpointer data) {
	if (picture.px == NULL) return FALSE;
	int w = page.box.width, h = page.box.height, r = page.round ? corner : 0;
	cairo_pattern_t *glass = glass_of(window);

	cairo_save(cr);
	cairo_translate(cr, page.box.x, page.box.y);
	cairo_set_source(cr, glass);
	// Boxes and four small corners: one round shape would need a mask as large as the window at each step of a move.
	cairo_rectangle(cr, 0, r, w, h - 2 * r);
	cairo_rectangle(cr, r, 0, w - 2 * r, r);
	cairo_rectangle(cr, r, h - r, w - 2 * r, r);
	cairo_fill(cr);
	if (r > 0) {
		quarter(cr, r, r, G_PI);
		quarter(cr, w - r, r, 1.5 * G_PI);
		quarter(cr, w - r, h - r, 0);
		quarter(cr, r, h - r, G_PI / 2);
	}
	cairo_restore(cr);
	cairo_pattern_destroy(glass);
	return FALSE;
}

static void on_page_change(GdkWindow *surface, cairo_region_t *region) { kept.stale = TRUE; }
static void on_page_realize(GtkWidget *view, gpointer data) { gdk_window_set_invalidate_handler(gtk_widget_get_window(view), on_page_change); }

// on_page_draw draws the kept page in place of WebKit's.
static gboolean on_page_draw(GtkWidget *view, cairo_t *cr, gpointer window) {
	if (kept.until == 0) return FALSE;
	if (kept.px == NULL || kept.stale) {
		kept.stale = FALSE;
		if (kept.px == NULL) kept.px = gdk_window_create_similar_surface(gtk_widget_get_window(window), CAIRO_CONTENT_COLOR_ALPHA, page.box.width, page.box.height);
		cairo_t *keep = cairo_create(kept.px);
		cairo_set_operator(keep, CAIRO_OPERATOR_CLEAR);
		cairo_paint(keep);
		cairo_set_operator(keep, CAIRO_OPERATOR_OVER);
		GTK_WIDGET_GET_CLASS(view)->draw(view, keep);
		cairo_destroy(keep);
	}
	cairo_set_source_surface(cr, kept.px, 0, 0);
	cairo_paint(cr);
	return TRUE;
}

static gboolean give_back(gpointer data) {
	kept.until = 0;
	g_clear_pointer(&kept.px, cairo_surface_destroy);
	return G_SOURCE_REMOVE;
}

// keep_page keeps the page for the next changes of the glass, which come soon
// after each other or not at all.
static void keep_page(void) {
	if (page.view == NULL) return;
	if (kept.until != 0) g_source_remove(kept.until);
	kept.until = g_timeout_add(calm, give_back, NULL);
}

void glass_under(GtkWidget *window) {
	find_view(window, &page.view);
	if (page.view == NULL) return;
	g_signal_connect(window, "draw", G_CALLBACK(on_draw), NULL);
	g_signal_connect(page.view, "draw", G_CALLBACK(on_page_draw), window);
	g_signal_connect_after(page.view, "realize", G_CALLBACK(on_page_realize), NULL);
}

static void draw_again(GtkWidget *window) { gtk_widget_queue_draw_area(window, page.box.x, page.box.y, page.box.width, page.box.height); }

void glass_lies(GtkWidget *window, const GdkRectangle *box, int round) {
	if (gdk_rectangle_equal(&page.box, box) && page.round == round) return;
	page.box = *box;
	page.round = round;
	g_clear_pointer(&kept.px, cairo_surface_destroy); // it has the old size
	draw_again(window);
}

// on_step draws the window at its new place at once. GTK's own clock waits
// until the desktop has shown the last picture, and the glass would stay one or
// two behind the window.
static gboolean on_step(gpointer window) {
	step.next = 0;
	step.last = g_get_monotonic_time();
	GdkWindow *surface = gtk_widget_get_window(window);
	if (surface == NULL) return G_SOURCE_REMOVE; // it was closed
	cairo_region_t *region = cairo_region_create_rectangle(&page.box);
	GdkDrawingContext *drawing = gdk_window_begin_draw_frame(surface, region);
	gtk_widget_draw(window, gdk_drawing_context_get_cairo_context(drawing));
	gdk_window_end_draw_frame(surface, drawing);
	cairo_region_destroy(region);
	gdk_display_flush(gdk_window_get_display(surface));
	return G_SOURCE_REMOVE;
}

void glass_moves(GtkWidget *window) {
	if (page.view == NULL || picture.px == NULL || !GDK_IS_X11_WINDOW(gtk_widget_get_window(window))) return;
	keep_page();
	if (step.next != 0) return;
	// After the other events that came with this one: they are of the same step.
	gint64 since = (g_get_monotonic_time() - step.last) / 1000;
	step.next = g_timeout_add_full(GDK_PRIORITY_EVENTS + 1, since < pace ? pace - since : 0, on_step, g_object_ref(window), g_object_unref);
}

void glass_show(void *window, const guint32 *px, int columns, int rows, int x, int y, int each) {
	GdkWindow *surface = gtk_widget_get_window(GTK_WIDGET(window));
	if (surface == NULL) return;
	cairo_surface_t *read = cairo_image_surface_create(CAIRO_FORMAT_RGB24, columns, rows);
	int stride = cairo_image_surface_get_stride(read);
	for (int row = 0; row < rows; row++) memcpy(cairo_image_surface_get_data(read) + row * stride, px + row * columns, columns * sizeof *px);
	cairo_surface_mark_dirty(read);

	if (picture.px == NULL || picture.columns != columns || picture.rows != rows) {
		g_clear_pointer(&picture.px, cairo_surface_destroy);
		picture.px = gdk_window_create_similar_surface(surface, CAIRO_CONTENT_COLOR, columns, rows); // where the window is, so each step finds it there
	}
	picture.columns = columns, picture.rows = rows, picture.x = x, picture.y = y, picture.each = each;
	cairo_t *cr = cairo_create(picture.px);
	cairo_set_source_surface(cr, read, 0, 0);
	cairo_paint(cr);
	cairo_destroy(cr);
	cairo_surface_destroy(read);
	keep_page();
	draw_again(GTK_WIDGET(window));
}

cairo_surface_t *glass_piece(void *window) {
	int w = page.box.width, h = page.box.height;
	if (picture.px == NULL || w == 0 || h == 0 || gtk_widget_get_window(GTK_WIDGET(window)) == NULL) return NULL;
	int columns = (w + picture.each - 1) / picture.each, rows = (h + picture.each - 1) / picture.each;
	cairo_surface_t *piece = cairo_image_surface_create(CAIRO_FORMAT_RGB24, columns, rows);
	cairo_pattern_t *glass = glass_of(GTK_WIDGET(window));
	cairo_t *cr = cairo_create(piece);
	cairo_scale(cr, (double)columns / w, (double)rows / h); // the whole page, and no more
	cairo_set_source(cr, glass);
	cairo_paint(cr);
	cairo_destroy(cr);
	cairo_pattern_destroy(glass);
	cairo_surface_flush(piece); // its px are read next
	return piece;
}

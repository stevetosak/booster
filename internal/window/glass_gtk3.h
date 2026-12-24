// The glass of the window on GTK3: the window draws what lies behind it below
// its page, whose own ground is see-through (glass_gtk3.go).
#ifndef BOOSTER_GLASS_H
#define BOOSTER_GLASS_H

#include <gtk/gtk.h>

// glass_under has a window that is not yet realized draw its glass.
void glass_under(GtkWidget *window);

// glass_lies tells the page's box in the window, and whether its corners are round.
void glass_lies(GtkWidget *window, const GdkRectangle *page, int round);

// glass_moves tells that the window has another place.
void glass_moves(GtkWidget *window);

// glass_show gives the glass a new picture of the desktop: columns by rows px,
// each as 0xRRGGBB. It begins at x, y of the desktop, and one of its px stands
// for each by each px there.
void glass_show(void *window, const guint32 *px, int columns, int rows, int x, int y, int each);

// glass_piece gives the glass that the page lies on now, as small as it is
// kept, for the caller to destroy; NULL while there is none.
cairo_surface_t *glass_piece(void *window);

#endif

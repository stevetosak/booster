// The window's own frame on GTK3 (frame_gtk3.go).
#ifndef BOOSTER_FRAME_H
#define BOOSTER_FRAME_H

// frame_dress takes the system's title bar from a window that is not yet
// realized, and has GTK go on with its shadow and its edges. The corners stay
// square when see_through is 0. It answers 0, and leaves the window as it is,
// where the screen shows nothing through a window.
int frame_dress(void *window, int see_through);

// frame_hide keeps the window out of sight, though it has its place and its size.
void frame_hide(void *window);

// frame_reveal lets it come in, at once for a user who wants no animations.
void frame_reveal(void *window);

// frame_place puts the corner of the page at x, y once the window shows, or the
// page in the middle of its screen when x is negative.
void frame_place(void *window, int x, int y);

// frame_id is the window's number on an X11 desktop, 0 on another one.
unsigned long frame_id(void *window);

// frame_menu opens the window manager's menu for the window at the pointer.
void frame_menu(void *window);

// frame_setting reads a setting of the desktop; NULL where there is none. The
// caller frees it with g_free.
char *frame_setting(const char *schema, const char *key);

// frame_watch calls boosterDeskChanged when a setting of one of the schemas or
// the monitors change.
void frame_watch(const char **schemas, int count);

// frame_monitors writes x, y, width and height of each monitor to out, which
// has room for most of them, and answers how many there are. A window on Wayland
// knows no place of its own, so it gets the first one only. density is how many
// px of the screen one of these has, each way.
int frame_monitors(int *out, int most, int *density);

typedef struct {
	void *pixbuf; // NULL when the file is no picture that can be read
	const unsigned char *pixels;
	int width, height, stride, channels;
	int full_width, full_height; // the picture's own size
	char *fault;
} frame_picture;

// frame_read reads a picture at about width px wide, on any thread.
frame_picture frame_read(const char *path, int width);
void frame_free(frame_picture *p);

#endif

# The Linux part of the Makefile.
#
# Wails' default GTK4 backend needs GTK 4.10+, and Ubuntu 22.04 has 4.6, so
# the window builds on GTK3 (WebKitGTK 4.1, libwebkit2gtk-4.1-dev) by
# default; `make TAGS=` builds the GTK4 backend.
TAGS ?= gtk3

ICONS := $(PREFIX)/share/icons/hicolor

# The desktop entry is what the windows and the notifications of the main
# instance belong to by its name. A desktop that runs looks for changed icons
# only when the folder of their theme is newer than the last time.
install: page
	go build -tags '$(TAGS),production' -trimpath $(STAMP_MAIN) -o $(PREFIX)/bin/booster .
	install -Dm644 packaging/booster.svg $(ICONS)/scalable/apps/booster.svg
	for size in 16x16 24x24 32x32; do install -Dm644 packaging/booster-small.svg $(ICONS)/$$size/apps/booster.svg; done
	touch $(ICONS)
	mkdir -p $(PREFIX)/share/applications
	sed 's|@BIN@|$(PREFIX)/bin/booster|' packaging/booster.desktop > $(PREFIX)/share/applications/booster.desktop

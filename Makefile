# booster's build: the page (frontend/, Vite) embedded in one Go binary.
#
# It runs with GNU Make 3.81, the one of macOS. What differs between the systems
# is in packaging/Linux.mk and packaging/Darwin.mk: the default TAGS and the
# target install.
BIN := bin/booster
PREFIX ?= $(HOME)/.local

# `make install` stamps the daily booster as the main instance; every other
# build is the dev instance, with its own core and folders (internal/instance).
STAMP_MAIN := -ldflags '-X github.com/stevetosak/booster/internal/instance.stamped=main'

.PHONY: build install page check clean

build: page
	go build -tags '$(TAGS),production' -trimpath -o $(BIN) .

include packaging/$(shell uname -s).mk

# The Go build embeds frontend/dist, so vet and test need the page too.
page: frontend/node_modules/.package-lock.json
	cd frontend && npm run build

frontend/node_modules/.package-lock.json: frontend/package-lock.json
	cd frontend && npm ci --no-audit --no-fund

check: page
	cd frontend && npm test
	@out=$$(gofmt -l main.go internal); if [ -n "$$out" ]; then echo "gofmt needed:"; echo "$$out"; exit 1; fi
	go vet -tags '$(TAGS)' ./...
	go test -race -tags '$(TAGS)' ./...

clean:
	rm -rf bin frontend/dist

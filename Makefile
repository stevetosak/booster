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

.PHONY: build demo install page check test-page fmt vet test-go clean

build: page
	go build -tags '$(TAGS),production' -trimpath -o $(BIN) .

# The window with stand-in agents, for a look at it beside the daily booster.
demo: build
	node frontend/scripts/demo.mjs

include packaging/$(shell uname -s).mk

# The Go build embeds frontend/dist, so vet and test need the page too.
page: frontend/node_modules/.package-lock.json
	cd frontend && npm run build

frontend/node_modules/.package-lock.json: frontend/package-lock.json
	cd frontend && npm ci --no-audit --no-fund

# CI runs these parts side by side on Linux (.github/workflows/ci.yml), so a new
# part needs a place there too.
check: page test-page fmt vet test-go

test-page: frontend/node_modules/.package-lock.json
	cd frontend && npm test

fmt:
	@out=$$(gofmt -l main.go internal); if [ -n "$$out" ]; then echo "gofmt needed:"; echo "$$out"; exit 1; fi

vet: page
	go vet -tags '$(TAGS)' ./...

# TESTFLAGS=-count=1 also runs the tests whose result Go has in its cache.
test-go: page
	go test -race $(TESTFLAGS) -tags '$(TAGS)' ./...

clean:
	rm -rf bin frontend/dist

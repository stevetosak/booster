// Package webviewgpu makes WebKit draw on the integrated GPU of a hybrid
// (PRIME) laptop under Linux (choose_linux.go). On macOS the system picks the
// GPU, and only OriginalEnviron is left of it.
//
// Wails reads the environment in its package init. Go initializes packages in
// the order of their import paths, each after its own imports, so this
// package (github.com/stevetosak/..., importing only the standard library)
// runs before github.com/wailsapp/... does; TestInitsBeforeWails guards that
// order.
package webviewgpu

import "os"

// original is the environment as the process got it, before this package
// and Wails changed it.
var original []string

// OriginalEnviron returns the environment as the process got it, before this
// package and Wails' init changed GL and WebKit variables. A child that is not
// the webview (the core, an agent) gets this one.
func OriginalEnviron() []string { return append([]string(nil), original...) }

func init() {
	original = os.Environ()
	choose()
}

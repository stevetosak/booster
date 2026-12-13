package webviewgpu

import (
	"reflect"
	"testing"
)

type pkgMarker struct{}

// TestInitsBeforeWails checks that this package's import path sorts before
// Wails', so its init runs first (see the package comment).
func TestInitsBeforeWails(t *testing.T) {
	self := reflect.TypeOf(pkgMarker{}).PkgPath()
	const wails = "github.com/wailsapp/"
	if self >= wails {
		t.Fatalf("%s does not sort before %s, so Wails would read the environment first", self, wails)
	}
}

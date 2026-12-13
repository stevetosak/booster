//go:build !linux

package webviewgpu

func choose() {}

// Choice says what the web view draws with, for the log; "" where the system
// alone picks it.
func Choice() string { return "" }

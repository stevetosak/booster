//go:build !darwin

package watch

// tooMany says that a folder takes too much of the system to be watched.
func tooMany(string) bool { return false }

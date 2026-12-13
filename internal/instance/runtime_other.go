//go:build !darwin

package instance

// ownRuntimeDir is in the temp folder: a desktop's session has an
// XDG_RUNTIME_DIR, so only a bare environment comes here.
func (i Instance) ownRuntimeDir() string { return i.tempRuntimeDir() }

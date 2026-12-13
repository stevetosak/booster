package instance

import "path/filepath"

// ownRuntimeDir is a folder beside the instance's state. macOS has no
// XDG_RUNTIME_DIR, and the temp folder is no place for a core that runs for
// days: the system deletes what no one touched there for three days, and a
// program with a TMPDIR of its own would look for the core elsewhere.
func (i Instance) ownRuntimeDir() string {
	state, err := i.StateDir()
	if err != nil {
		return i.tempRuntimeDir()
	}
	return filepath.Join(state, "run")
}

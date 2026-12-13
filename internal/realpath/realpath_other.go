//go:build !darwin

package realpath

import "path/filepath"

// Of is the real path of a file or folder that exists.
func Of(path string) (string, error) { return filepath.EvalSymlinks(path) }

// Package realpath names a folder as git names it: with its symbolic links
// followed and, on a file system that takes a name in any case, in the case it
// has on the disk. booster finds the checkout and the Project of a folder by
// comparing such paths.
package realpath

// Or is the real path of path, or path itself when it has none.
func Or(path string) string {
	if real, err := Of(path); err == nil {
		return real
	}
	return path
}

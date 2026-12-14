package watch

import "os"

// mostEntries is how large a folder may be to be watched: kqueue opens each file
// in it, and the core needs its open files for the terminals.
const mostEntries = 300

// tooMany says that a folder takes too much of the system to be watched.
func tooMany(dir string) bool {
	entries, err := os.ReadDir(dir)
	return err != nil || len(entries) > mostEntries
}

package shellenv

import (
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var (
	renewing sync.Mutex
	renewed  atomic.Pointer[string]
)

// Renew reads the PATH of the login shell again, so that a program whose
// installer changed the start-up files is found with no new core. environ is the
// environment that the core got. One that came through a terminal keeps its own
// PATH and gets the folders that only the login shell has at the end.
func Renew(environ []string, timeout time.Duration) error {
	renewing.Lock()
	defer renewing.Unlock()
	resolved, err := Resolve(environ, timeout)
	if err != nil {
		return err
	}
	path := Get(resolved, "PATH")
	if FromTerminal(environ) {
		path = withMore(os.Getenv("PATH"), path)
	}
	if path == "" || path == os.Getenv("PATH") {
		return nil
	}
	if err := os.Setenv("PATH", path); err != nil {
		return err
	}
	renewed.Store(&path)
	return nil
}

func withMore(path, other string) string {
	dirs := strings.Split(path, string(os.PathListSeparator))
	for _, dir := range strings.Split(other, string(os.PathListSeparator)) {
		if dir != "" && !slices.Contains(dirs, dir) {
			dirs = append(dirs, dir)
		}
	}
	return strings.Join(dirs, string(os.PathListSeparator))
}

// Current is environ with the PATH that Renew read last; environ itself before
// that. nil stays nil, which exec takes for the environment of the process.
func Current(environ []string) []string {
	path := renewed.Load()
	if environ == nil || path == nil {
		return environ
	}
	out := slices.DeleteFunc(slices.Clone(environ), func(kv string) bool { return strings.HasPrefix(kv, "PATH=") })
	return append(out, "PATH="+*path)
}

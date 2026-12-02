package search

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// MaxFolders is the most folders that Folders gives.
const MaxFolders = 50

// ErrNotAbsolute means a folder prefix that is not an absolute path.
var ErrNotAbsolute = errors.New("not an absolute path")

// Folder is a folder that New session offers.
type Folder struct {
	Dir  string `json:"dir"`
	Repo bool   `json:"repo,omitempty"` // it holds a git repository
}

// Folders completes a folder's path as it is typed: the folders in prefix's
// parent whose name starts with its last part, ignoring case, by name. A
// prefix that ends in a slash gives every folder in it. A hidden folder shows
// only when the last part starts with a dot; a link to a folder counts.
func Folders(prefix string) ([]Folder, error) {
	if !filepath.IsAbs(prefix) {
		return nil, fmt.Errorf("%w: %q", ErrNotAbsolute, prefix)
	}
	parent, part := filepath.Dir(prefix), filepath.Base(prefix)
	if strings.HasSuffix(prefix, "/") {
		parent, part = filepath.Clean(prefix), ""
	}
	entries, err := os.ReadDir(parent)
	if err != nil {
		return nil, err
	}
	out := []Folder{}
	for _, e := range entries {
		name := e.Name()
		if strings.HasPrefix(name, ".") && !strings.HasPrefix(part, ".") || !strings.HasPrefix(strings.ToLower(name), strings.ToLower(part)) {
			continue
		}
		dir := filepath.Join(parent, name)
		if info, err := os.Stat(dir); err != nil || !info.IsDir() {
			continue
		}
		_, err := os.Lstat(filepath.Join(dir, ".git"))
		out = append(out, Folder{Dir: dir, Repo: err == nil})
		if len(out) == MaxFolders {
			break
		}
	}
	slices.SortFunc(out, func(a, b Folder) int { return strings.Compare(strings.ToLower(a.Dir), strings.ToLower(b.Dir)) })
	return out, nil
}

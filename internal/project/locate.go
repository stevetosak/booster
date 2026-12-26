package project

import (
	"path/filepath"
	"strings"

	"github.com/stevetosak/booster/internal/realpath"
)

// Locate finds the worktree a folder is in, as its places in the list of
// Projects and in that Project's worktrees; -1 and -1 for a folder in no
// Project. A worktree may lie inside another one, so it is the deepest one
// around the folder.
func Locate(dir string, projects []Detail) (project, worktree int) {
	dir = realpath.Or(dir) // git names a worktree by its real path
	project, worktree = -1, -1
	depth := -1
	for i, p := range projects {
		for j, w := range p.Worktrees {
			if within(dir, w.Dir) && len(w.Dir) > depth {
				project, worktree, depth = i, j, len(w.Dir)
			}
		}
	}
	return project, worktree
}

// NameAt is the name of the Project that a folder is in, else the folder's own.
func NameAt(dir string, projects []Detail) string {
	if i, _ := Locate(dir, projects); i >= 0 {
		return projects[i].Name
	}
	return filepath.Base(dir)
}

// WithKey finds the Project whose main checkout has a kalfa project key.
func WithKey(key string, projects []Detail) (Detail, bool) {
	for _, p := range projects {
		if key != "" && len(p.Worktrees) > 0 && p.Worktrees[0].Key == key {
			return p, true
		}
	}
	return Detail{}, false
}

// MemoryPart is where a home of kalfa's memory has what is about the projects: under it
// by their keys.
const MemoryPart = "/projects/"

// HasMemory says whether a file of such a home, by its path in there, is about the Project.
func (d Detail) HasMemory(path string) bool {
	return len(d.Worktrees) > 0 && d.Worktrees[0].Key != "" && strings.Contains("/"+path, MemoryPart+d.Worktrees[0].Key+"/")
}

func within(dir, root string) bool {
	return dir == root || strings.HasPrefix(dir, strings.TrimSuffix(root, "/")+"/")
}

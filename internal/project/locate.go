package project

import (
	"path/filepath"
	"strings"
)

// Locate finds the worktree a folder is in, as its places in the list of
// Projects and in that Project's worktrees; -1 and -1 for a folder in no
// Project. A worktree may lie inside another one, so it is the deepest one
// around the folder.
func Locate(dir string, projects []Detail) (project, worktree int) {
	if real, err := filepath.EvalSymlinks(dir); err == nil { // git names a worktree by its real path
		dir = real
	}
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

func within(dir, root string) bool {
	return dir == root || strings.HasPrefix(dir, strings.TrimSuffix(root, "/")+"/")
}

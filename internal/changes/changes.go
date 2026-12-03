// Package changes reads what changed in a checkout for the code room: each
// file that differs between the checkout's base and the disk, with its added
// and removed lines, and a file's text at the base for the review.
//
// The base of a linked worktree is its merge base with the branch of the main
// checkout, so its changes are what a pull request of its branch would show,
// with the work not committed yet. The base of the main checkout is its HEAD:
// only the work not committed yet. Untracked files count, each line as added;
// ignored files do not.
package changes

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/gitcli"
	"github.com/stevetosak/booster/internal/project"
)

// Status is how a file changed.
type Status string

const (
	Modified  Status = "modified"
	Added     Status = "added" // new since the base, and in git's index
	Removed   Status = "removed"
	Untracked Status = "untracked" // new, and not in git's index yet
)

// File is one changed file.
type File struct {
	Path    string `json:"path"` // slash-separated, from the checkout's top
	Status  Status `json:"status"`
	Added   int    `json:"added"`
	Removed int    `json:"removed"`
	// Binary means that its lines are not counted: git takes it for binary,
	// or it is an untracked file that is not a text file the editor opens.
	Binary bool `json:"binary,omitempty"`
}

// Changes are a checkout's changed files since its base. Their readers share
// them and must not change them.
type Changes struct {
	Dir  string `json:"dir"`
	Base string `json:"base,omitempty"` // the object the changes start from: a commit, or the empty tree before the first one
	// Since is the branch of the main checkout, whose merge base is the
	// base, or its commit when it is detached; "" when the base is the
	// checkout's own HEAD.
	Since string `json:"since,omitempty"`
	Files []File `json:"files"` // by path
	// Error says why the changes cannot be read; Files is then empty.
	Error string `json:"error,omitempty"`
}

// Read reads a checkout's changes. dir is the checkout's top folder.
func Read(dir string) (Changes, error) {
	base, since, err := baseOf(dir)
	if err != nil {
		return Changes{}, err
	}
	list, err := tracked(dir, base)
	if err != nil {
		return Changes{}, err
	}
	news, err := untracked(dir)
	if err != nil {
		return Changes{}, err
	}
	list = append(list, news...)
	if list == nil {
		list = []File{} // the window reads a list: a clean checkout has an empty one, not null
	}
	slices.SortFunc(list, func(a, b File) int { return strings.Compare(a.Path, b.Path) })
	return Changes{Dir: dir, Base: base, Since: since, Files: list}, nil
}

// baseOf is the object a checkout's changes start from, and the branch whose
// merge base it is.
func baseOf(dir string) (base, since string, err error) {
	main, err := project.MainWorktree(dir)
	if err != nil {
		return "", "", err
	}
	if main.Dir == dir {
		head, err := gitcli.Run(dir, nil, "rev-parse", "--verify", "-q", "HEAD^{commit}")
		if err == nil {
			return strings.TrimSpace(string(head)), "", nil
		}
		// No commit yet: every file is new.
		empty, err := gitcli.Run(dir, strings.NewReader(""), "hash-object", "-t", "tree", "--stdin")
		return strings.TrimSpace(string(empty)), "", err
	}
	ref, since := main.Head, main.Head
	if main.Branch != "" {
		ref, since = "refs/heads/"+main.Branch, main.Branch
	} else if len(since) > 7 {
		since = since[:7]
	}
	out, err := gitcli.Run(dir, nil, "merge-base", "HEAD", ref)
	if err != nil {
		return "", "", fmt.Errorf("no commit in common with %s: %w", since, err)
	}
	return strings.TrimSpace(string(out)), since, nil
}

// tracked are the files that git's index knows and that differ between the
// base and the disk. A rename is a removed file and an added one.
func tracked(dir, base string) ([]File, error) {
	out, err := gitcli.Run(dir, nil, "diff", "--raw", "--numstat", "-z", "--no-renames", "--no-color", "--no-ext-diff", "--no-textconv", base, "--")
	if err != nil {
		return nil, err
	}
	return parseDiff(string(out))
}

// parseDiff reads the output of `git diff --raw --numstat -z`: first a raw
// entry per file (":modes objects status", then its path), then a numstat
// entry per file ("added<TAB>removed<TAB>path", "-" for both in a binary
// file).
func parseDiff(out string) ([]File, error) {
	var list []File
	at := map[string]int{}
	tokens := strings.Split(out, "\x00")
	for i := 0; i < len(tokens); i++ {
		t := tokens[i]
		if t == "" {
			continue
		}
		if strings.HasPrefix(t, ":") {
			fields := strings.Fields(t)
			if i+1 >= len(tokens) || len(fields) != 5 {
				return nil, fmt.Errorf("git diff printed an entry it should not: %q", t)
			}
			i++
			at[tokens[i]] = len(list)
			list = append(list, File{Path: tokens[i], Status: statusOf(fields[4])})
			continue
		}
		added, rest, _ := strings.Cut(t, "\t")
		removed, name, ok := strings.Cut(rest, "\t")
		j, known := at[name]
		if !ok || !known {
			return nil, fmt.Errorf("git diff printed a count it should not: %q", t)
		}
		if added == "-" {
			list[j].Binary = true
			continue
		}
		a, errA := strconv.Atoi(added)
		r, errR := strconv.Atoi(removed)
		if errA != nil || errR != nil {
			return nil, fmt.Errorf("git diff printed a count it should not: %q", t)
		}
		list[j].Added, list[j].Removed = a, r
	}
	return list, nil
}

// statusOf reads git's status letter. A change of type (a file that became
// a link) and an unmerged file count as modified.
func statusOf(letter string) Status {
	switch letter {
	case "A":
		return Added
	case "D":
		return Removed
	default:
		return Modified
	}
}

// untracked are the files that git's index does not know and does not
// ignore, each with its lines as added.
func untracked(dir string) ([]File, error) {
	out, err := gitcli.Run(dir, nil, "ls-files", "--others", "--exclude-standard", "-z")
	if err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	var list []File
	for name := range strings.SplitSeq(string(out), "\x00") {
		if name == "" {
			continue
		}
		f := File{Path: name, Status: Untracked}
		if n, ok := lines(root, name); ok {
			f.Added = n
		} else {
			f.Binary = true
		}
		list = append(list, f)
	}
	return list, nil
}

// lines counts the lines of a text file as git does: a last line without a
// newline counts too. It refuses what the editor does not open.
func lines(root *os.Root, name string) (int, bool) {
	fi, err := root.Lstat(name)
	if err != nil || !fi.Mode().IsRegular() || fi.Size() > files.MaxSize {
		return 0, false
	}
	b, err := root.ReadFile(name)
	if err != nil || len(b) > files.MaxSize || !files.IsText(b) {
		return 0, false
	}
	n := bytes.Count(b, []byte{'\n'})
	if len(b) > 0 && b[len(b)-1] != '\n' {
		n++
	}
	return n, true
}

// objectID is a full object id, SHA-1 or SHA-256.
var objectID = regexp.MustCompile(`^[0-9a-f]{40}([0-9a-f]{24})?$`)

// ErrInvalid means the base is no object id or the path no path in the
// checkout.
var ErrInvalid = errors.New("invalid base or path")

// BaseText is a file's text at the base, "" when the file was not there.
func BaseText(dir, base, name string) (string, error) {
	if !objectID.MatchString(base) || !fs.ValidPath(name) || name == "." {
		return "", fmt.Errorf("%w: %q at %q", ErrInvalid, name, base)
	}
	out, err := gitcli.Run(dir, nil, "--literal-pathspecs", "ls-tree", "-z", "-l", "--full-tree", base, "--", name)
	if err != nil {
		return "", err
	}
	if len(out) == 0 {
		return "", nil
	}
	// "<mode> <type> <object> <size>\t<path>"
	meta, _, _ := strings.Cut(string(out), "\t")
	fields := strings.Fields(meta)
	if len(fields) != 4 || fields[1] != "blob" {
		return "", files.ErrNotFile
	}
	if size, err := strconv.Atoi(fields[3]); err != nil || size > files.MaxSize {
		return "", files.ErrTooBig
	}
	b, err := gitcli.Run(dir, nil, "cat-file", "blob", fields[2])
	if err != nil {
		return "", err
	}
	if !files.IsText(b) {
		return "", files.ErrNotText
	}
	return string(b), nil
}

// LastChange is when a changed file last changed on disk: its own time, or
// for a removed file the time of its nearest folder that is left, which its
// removal changed. It is the zero time when neither can be read.
func LastChange(dir string, f File) time.Time {
	name := filepath.Join(dir, filepath.FromSlash(f.Path))
	for {
		if info, err := os.Lstat(name); err == nil {
			return info.ModTime()
		}
		if name == dir || len(name) <= len(dir) {
			return time.Time{}
		}
		name = filepath.Dir(name)
	}
}

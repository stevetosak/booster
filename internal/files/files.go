// Package files reads and writes the files of a checkout for the code room: a
// folder's entries with the ignored ones marked, a file's text with its
// version, and a save that is refused when the file changed on disk since the
// version the editor started from.
//
// Every path is relative to the checkout and stays inside it: os.Root refuses
// "..", absolute paths and symlinks that lead out.
package files

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/stevetosak/booster/internal/gitcli"
)

// MaxSize is the largest file the editor opens.
const MaxSize = 5 << 20

var (
	// ErrChanged means the file on disk is not the version the save started
	// from: an agent or another program changed or removed it.
	ErrChanged = errors.New("the file changed on disk")
	ErrNotText = errors.New("not a UTF-8 text file")
	ErrTooBig  = fmt.Errorf("larger than %d MB", MaxSize>>20)
	ErrInvalid = errors.New("invalid path")
	ErrNotFile = errors.New("not a file")
)

// Entry is one entry of a folder.
type Entry struct {
	Name    string `json:"name"`
	Dir     bool   `json:"dir,omitempty"`
	Ignored bool   `json:"ignored,omitempty"` // .gitignore and the like leave it out of git
}

// File is a file's text and its version, the sha256 of its bytes.
type File struct {
	Text    string `json:"text"`
	Version string `json:"version"`
}

// Files serves the checkouts. Saves run one at a time, so two saves of one
// file cannot both pass the version check.
type Files struct {
	saving sync.Mutex
}

// Checkout is one checkout's folder, by its absolute path.
type Checkout string

// List gives the entries of a folder of the checkout ("" for its top), with
// .git left out and the ignored entries marked.
func (f *Files) List(c Checkout, folder string) ([]Entry, error) {
	folder, err := clean(folder, true)
	if err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(string(c))
	if err != nil {
		return nil, err
	}
	defer root.Close()
	d, err := root.Open(folder)
	if err != nil {
		return nil, err
	}
	defer d.Close()
	des, err := d.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	entries := make([]Entry, 0, len(des))
	for _, de := range des {
		if de.Name() == ".git" {
			continue
		}
		e := Entry{Name: de.Name(), Dir: de.IsDir()}
		if de.Type()&fs.ModeSymlink != 0 { // a link counts as what it leads to, inside the checkout
			if fi, err := root.Stat(path.Join(folder, de.Name())); err == nil {
				e.Dir = fi.IsDir()
			}
		}
		entries = append(entries, e)
	}
	slices.SortFunc(entries, func(a, b Entry) int { return strings.Compare(a.Name, b.Name) })
	if err := markIgnored(string(c), folder, des, entries); err != nil {
		return nil, err
	}
	return entries, nil
}

// Read gives a file's text and version.
func (f *Files) Read(c Checkout, name string) (File, error) {
	name, err := clean(name, false)
	if err != nil {
		return File{}, err
	}
	root, err := os.OpenRoot(string(c))
	if err != nil {
		return File{}, err
	}
	defer root.Close()
	b, err := readFile(root, name)
	if err != nil {
		return File{}, err
	}
	if !IsText(b) {
		return File{}, ErrNotText
	}
	return File{Text: string(b), Version: version(b)}, nil
}

// Save writes text to a file that is still at version base, in place, so
// its mode, links and inode stay; otherwise it returns ErrChanged. A save
// from no version ("") makes the file again, when it is gone: the Operator
// keeps the editor's text of a file that an agent removed.
func (f *Files) Save(c Checkout, name, text, base string) (File, error) {
	name, err := clean(name, false)
	if err != nil {
		return File{}, err
	}
	if len(text) > MaxSize {
		return File{}, ErrTooBig
	}
	f.saving.Lock()
	defer f.saving.Unlock()
	root, err := os.OpenRoot(string(c))
	if err != nil {
		return File{}, err
	}
	defer root.Close()
	flags := os.O_WRONLY | os.O_TRUNC
	now, err := readFile(root, name)
	switch {
	case errors.Is(err, fs.ErrNotExist) && base == "":
		flags = os.O_WRONLY | os.O_CREATE | os.O_EXCL
	case errors.Is(err, fs.ErrNotExist):
		return File{}, fmt.Errorf("%w: it was removed", ErrChanged)
	case err != nil:
		return File{}, err
	case version(now) != base:
		return File{}, ErrChanged
	}
	w, err := root.OpenFile(name, flags, 0o644)
	if err != nil {
		return File{}, err
	}
	if _, err := io.WriteString(w, text); err != nil {
		_ = w.Close()
		return File{}, err
	}
	if err := w.Close(); err != nil {
		return File{}, err
	}
	return File{Text: text, Version: version([]byte(text))}, nil
}

// clean checks a relative, slash-separated path; a folder may be "" for the
// checkout's top.
func clean(p string, folder bool) (string, error) {
	if p == "" && folder {
		return ".", nil
	}
	if !fs.ValidPath(p) || p == "." && !folder {
		return "", fmt.Errorf("%w: %q", ErrInvalid, p)
	}
	return p, nil
}

// ReadAbsolute gives the text and version of any file by its absolute path,
// for a read-only tab: a definition outside the checkouts, such as Go's
// standard library or the module cache.
func ReadAbsolute(name string) (File, error) {
	if !filepath.IsAbs(name) || filepath.Clean(name) != name {
		return File{}, fmt.Errorf("%w: %q is not a clean absolute path", ErrInvalid, name)
	}
	r, err := os.Open(name)
	if err != nil {
		return File{}, err
	}
	defer r.Close()
	b, err := readOpen(r)
	if err != nil {
		return File{}, err
	}
	if !IsText(b) {
		return File{}, ErrNotText
	}
	return File{Text: string(b), Version: version(b)}, nil
}

func readFile(root *os.Root, name string) ([]byte, error) {
	r, err := root.Open(name)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return readOpen(r)
}

// readOpen reads an open regular file of at most MaxSize.
func readOpen(r *os.File) ([]byte, error) {
	fi, err := r.Stat()
	if err != nil {
		return nil, err
	}
	if !fi.Mode().IsRegular() {
		return nil, ErrNotFile
	}
	if fi.Size() > MaxSize {
		return nil, ErrTooBig
	}
	b, err := io.ReadAll(io.LimitReader(r, MaxSize+1))
	if err != nil {
		return nil, err
	}
	if len(b) > MaxSize { // it grew while it was read
		return nil, ErrTooBig
	}
	return b, nil
}

// IsText is git's test for a binary file (a NUL in the first 8000 bytes),
// and the editor takes UTF-8 only: a save must give back the same bytes.
func IsText(b []byte) bool {
	return bytes.IndexByte(b[:min(len(b), 8000)], 0) < 0 && utf8.Valid(b)
}

func version(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// markIgnored asks git which entries it ignores. A folder goes with a
// trailing slash, which patterns such as "node_modules/" need, but a link
// goes as itself: git does not follow it. What lies beyond a link is outside
// git, so it is not marked. Tracked files are never ignored.
func markIgnored(dir, folder string, des []fs.DirEntry, entries []Entry) error {
	if len(entries) == 0 {
		return nil
	}
	full := filepath.Join(dir, folder)
	if real, err := filepath.EvalSymlinks(full); err != nil || real != full {
		return nil
	}
	real := map[string]bool{}
	for _, de := range des {
		real[de.Name()] = de.IsDir()
	}
	var in bytes.Buffer
	for _, e := range entries {
		p := path.Join(folder, e.Name)
		if real[e.Name] {
			p += "/"
		}
		in.WriteString(p)
		in.WriteByte(0)
	}
	out, err := gitcli.Run(dir, &in, "check-ignore", "--stdin", "-z")
	var exit *exec.ExitError
	if errors.As(err, &exit) && exit.ExitCode() == 1 { // nothing is ignored
		return nil
	}
	if err != nil {
		return err
	}
	ignored := map[string]bool{}
	for _, p := range strings.Split(string(out), "\x00") {
		ignored[strings.TrimSuffix(p, "/")] = true
	}
	for i := range entries {
		entries[i].Ignored = ignored[path.Join(folder, entries[i].Name)]
	}
	return nil
}

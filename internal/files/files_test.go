package files

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
)

// checkout makes a repository with the given files ("name": text; a name
// ending in "/" is a folder).
func checkout(t *testing.T, files map[string]string) Checkout {
	t.Helper()
	gittest.Isolate(t)
	dir := gittest.Repo(t, filepath.Join(gittest.Dir(t), "repo"))
	for name, text := range files {
		p := filepath.Join(dir, name)
		if strings.HasSuffix(name, "/") {
			if err := os.MkdirAll(p, 0o755); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return Checkout(dir)
}

func TestListMarksTheIgnoredEntries(t *testing.T) {
	c := checkout(t, map[string]string{
		".gitignore":          "node_modules/\n*.log\n",
		"node_modules/x/a.js": "",
		"debug.log":           "",
		"kept.log":            "",
		"src/main.go":         "package main\n",
		"README.md":           "",
	})
	gittest.Run(t, string(c), "add", "-f", "kept.log") // tracked: never ignored
	var f Files
	got, err := f.List(c, "")
	if err != nil {
		t.Fatal(err)
	}
	want := []Entry{
		{Name: ".gitignore"},
		{Name: "README.md"},
		{Name: "debug.log", Ignored: true},
		{Name: "kept.log"},
		{Name: "node_modules", Dir: true, Ignored: true},
		{Name: "src", Dir: true},
	}
	if !slices.Equal(got, want) {
		t.Errorf("List:\n got %+v\nwant %+v", got, want)
	}

	inside, err := f.List(c, "node_modules/x")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(inside, []Entry{{Name: "a.js", Ignored: true}}) {
		t.Errorf("inside an ignored folder: %+v", inside)
	}
}

func TestListTakesALinkAsWhatItLeadsTo(t *testing.T) {
	c := checkout(t, map[string]string{"src/a.go": ""})
	if err := os.Symlink("src", filepath.Join(string(c), "code")); err != nil {
		t.Fatal(err)
	}
	var f Files
	got, err := f.List(c, "")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(got, Entry{Name: "code", Dir: true}) {
		t.Errorf("a link to a folder: %+v", got)
	}
}

func TestReadGivesTheTextAndItsVersion(t *testing.T) {
	c := checkout(t, map[string]string{"a/b.go": "package b\n"})
	var f Files
	got, err := f.Read(c, "a/b.go")
	if err != nil {
		t.Fatal(err)
	}
	// sha256 of "package b\n"
	if got.Text != "package b\n" || got.Version != version([]byte("package b\n")) || len(got.Version) != 64 {
		t.Errorf("Read: %+v", got)
	}
}

func TestReadRefusesWhatTheEditorCannotSaveBack(t *testing.T) {
	c := checkout(t, map[string]string{
		"nul.bin":    "a\x00b",
		"latin1.txt": "caf\xe9",
		"big.txt":    strings.Repeat("x", MaxSize+1),
		"folder/":    "",
	})
	var f Files
	for name, want := range map[string]error{"nul.bin": ErrNotText, "latin1.txt": ErrNotText, "big.txt": ErrTooBig, "folder": ErrNotFile} {
		if _, err := f.Read(c, name); !errors.Is(err, want) {
			t.Errorf("Read %s: %v, want %v", name, err, want)
		}
	}
}

func TestPathsStayInTheCheckout(t *testing.T) {
	c := checkout(t, map[string]string{"a.go": ""})
	outside := filepath.Join(filepath.Dir(string(c)), "secret")
	if err := os.WriteFile(outside, []byte("no"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(string(c), "out")); err != nil {
		t.Fatal(err)
	}
	var f Files
	for _, name := range []string{"../secret", "/etc/passwd", "x/../a.go", "./a.go", "", "out"} {
		if _, err := f.Read(c, name); err == nil {
			t.Errorf("Read %q: no error", name)
		}
		if _, err := f.Save(c, name, "x", version([]byte("no"))); err == nil {
			t.Errorf("Save %q: no error", name)
		}
	}
	if _, err := f.List(c, ".."); err == nil {
		t.Error("List ..: no error")
	}
	if b, _ := os.ReadFile(outside); string(b) != "no" {
		t.Errorf("the file outside changed: %q", b)
	}
}

func TestSaveWritesAnUnchangedFileInPlace(t *testing.T) {
	c := checkout(t, map[string]string{"run.sh": "echo a\n", "real.txt": "one\n"})
	p := filepath.Join(string(c), "run.sh")
	if err := os.Chmod(p, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("real.txt", filepath.Join(string(c), "link.txt")); err != nil {
		t.Fatal(err)
	}
	var f Files
	read, err := f.Read(c, "run.sh")
	if err != nil {
		t.Fatal(err)
	}
	saved, err := f.Save(c, "run.sh", "echo b\n", read.Version)
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(p); string(b) != "echo b\n" || saved.Version != version(b) {
		t.Errorf("after the save: %q, version %s", b, saved.Version)
	}
	if fi, _ := os.Stat(p); fi.Mode().Perm() != 0o755 {
		t.Errorf("the mode changed: %v", fi.Mode())
	}

	// Through a link: the file it leads to changes, the link stays.
	link, _ := f.Read(c, "link.txt")
	if _, err := f.Save(c, "link.txt", "two\n", link.Version); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(filepath.Join(string(c), "real.txt")); string(b) != "two\n" {
		t.Errorf("the linked file: %q", b)
	}
	if fi, _ := os.Lstat(filepath.Join(string(c), "link.txt")); fi.Mode()&os.ModeSymlink == 0 {
		t.Error("the link was replaced")
	}
}

func TestSaveRefusesAFileThatChangedOnDisk(t *testing.T) {
	c := checkout(t, map[string]string{"a.go": "one\n", "b.go": "one\n"})
	var f Files
	a, _ := f.Read(c, "a.go")
	b, _ := f.Read(c, "b.go")
	// An agent writes a.go and removes b.go after the editor read them.
	if err := os.WriteFile(filepath.Join(string(c), "a.go"), []byte("agent\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(string(c), "b.go")); err != nil {
		t.Fatal(err)
	}
	if _, err := f.Save(c, "a.go", "mine\n", a.Version); !errors.Is(err, ErrChanged) {
		t.Errorf("Save of a changed file: %v", err)
	}
	if got, _ := os.ReadFile(filepath.Join(string(c), "a.go")); string(got) != "agent\n" {
		t.Errorf("the agent's change was lost: %q", got)
	}
	if _, err := f.Save(c, "b.go", "mine\n", b.Version); !errors.Is(err, ErrChanged) {
		t.Errorf("Save of a removed file: %v", err)
	}
	if _, err := os.Stat(filepath.Join(string(c), "b.go")); !os.IsNotExist(err) {
		t.Errorf("a removed file came back: %v", err)
	}
}

func TestSaveFromNoVersionMakesARemovedFileAgain(t *testing.T) {
	c := checkout(t, map[string]string{"a.go": "one\n"})
	var f Files
	if _, err := f.Save(c, "a.go", "mine\n", ""); !errors.Is(err, ErrChanged) {
		t.Errorf("Save from no version over a file that is there: %v", err)
	}
	if err := os.Remove(filepath.Join(string(c), "a.go")); err != nil {
		t.Fatal(err)
	}
	saved, err := f.Save(c, "a.go", "mine\n", "")
	if err != nil {
		t.Fatal(err)
	}
	if got, _ := f.Read(c, "a.go"); got.Text != "mine\n" || got.Version != saved.Version {
		t.Errorf("read back %+v, saved %+v", got, saved)
	}
	if _, err := f.Save(c, "gone/b.go", "x", ""); err == nil {
		t.Error("Save made a folder")
	}
}

func TestListMarksNothingBeyondALink(t *testing.T) {
	c := checkout(t, map[string]string{".gitignore": "*.log\n", "src/a.log": ""})
	if err := os.Symlink("src", filepath.Join(string(c), "code")); err != nil {
		t.Fatal(err)
	}
	var f Files
	got, err := f.List(c, "code")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(got, []Entry{{Name: "a.log"}}) {
		t.Errorf("beyond a link: %+v", got)
	}
}

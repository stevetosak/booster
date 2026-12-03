package search

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestFolders(t *testing.T) {
	root := t.TempDir()
	for _, d := range []string{"Scratch", "scripts/.git", "sc-file-not", "other", ".scache", "target"} {
		if err := os.MkdirAll(filepath.Join(root, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Remove(filepath.Join(root, "sc-file-not")); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "sc-file-not"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(root, "target"), filepath.Join(root, "sc-link")); err != nil {
		t.Fatal(err)
	}
	j := func(name string) string { return filepath.Join(root, name) }
	for _, tc := range []struct {
		prefix string
		want   []Folder
	}{
		{j("sc"), []Folder{{Dir: j("sc-link")}, {Dir: j("Scratch")}, {Dir: j("scripts"), Repo: true}}},
		{j(".sc"), []Folder{{Dir: j(".scache")}}},
		{root + "/", []Folder{{Dir: j("other")}, {Dir: j("sc-link")}, {Dir: j("Scratch")}, {Dir: j("scripts"), Repo: true}, {Dir: j("target")}}},
		{j("none"), []Folder{}},
	} {
		got, err := Folders(tc.prefix)
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(got, tc.want) {
			t.Errorf("Folders(%q) = %v, want %v", tc.prefix, got, tc.want)
		}
	}
	if _, err := Folders("Projects/sc"); !errors.Is(err, ErrNotAbsolute) {
		t.Errorf("a relative prefix: %v, want ErrNotAbsolute", err)
	}
	if _, err := Folders(j("gone/sc")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("a missing parent: %v, want ErrNotExist", err)
	}
}

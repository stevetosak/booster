package jsonfile

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWriteAndRead(t *testing.T) {
	for name, write := range map[string]func(string, any) error{"Write": Write, "WriteDurable": WriteDurable} {
		t.Run(name, func(t *testing.T) { writeAndRead(t, write) })
	}
}

func writeAndRead(t *testing.T, write func(string, any) error) {
	path := filepath.Join(t.TempDir(), "new", "x.json")
	var v struct{ A int }
	if ok, err := Read(path, &v); ok || err != nil {
		t.Fatalf("Read of no file: %v, %v", ok, err)
	}
	if err := write(path, map[string]int{"A": 7}); err != nil {
		t.Fatal(err)
	}
	if ok, err := Read(path, &v); !ok || err != nil || v.A != 7 {
		t.Fatalf("Read: %v, %v, %+v", ok, err, v)
	}
	info, _ := os.Stat(path)
	dir, _ := os.Stat(filepath.Dir(path))
	if info.Mode().Perm() != 0o600 || dir.Mode().Perm() != 0o700 {
		t.Errorf("modes: file %v, folder %v", info.Mode().Perm(), dir.Mode().Perm())
	}
	if left, _ := filepath.Glob(filepath.Join(filepath.Dir(path), ".*")); len(left) != 0 {
		t.Errorf("temporary files left: %v", left)
	}
	if err := os.WriteFile(path, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Read(path, &v); err == nil {
		t.Error("Read of a broken file: no error")
	}
}

// TestPutAndRemove: a folder that is gone stays so, and a second removal is no
// fault.
func TestPutAndRemove(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "x.json")
	if err := PutBytesDurable(path, []byte("7")); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(path); err != nil || string(b) != "7" {
		t.Errorf("the file: %q, %v", b, err)
	}
	gone := filepath.Join(dir, "gone")
	if err := PutBytesDurable(filepath.Join(gone, "x.json"), []byte("7")); err == nil {
		t.Error("a file in a folder that is gone: no error")
	}
	if _, err := os.Stat(gone); err == nil {
		t.Error("the folder came to life")
	}
	for range 2 {
		if err := RemoveDurable(path); err != nil {
			t.Error(err)
		}
	}
	if _, err := os.Stat(path); err == nil {
		t.Error("the file is still there")
	}
}

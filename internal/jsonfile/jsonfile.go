// Package jsonfile reads and writes booster's small JSON files whole. A write
// goes to a temporary file beside the target and is renamed over it, so a
// reader never sees half a file.
package jsonfile

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

// Write saves v as indented JSON at path, mode 0600, and makes the folder
// (mode 0700) when it is missing.
func Write(path string, v any) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	return WriteBytes(path, append(b, '\n'))
}

// WriteBytes saves b at path as Write does.
func WriteBytes(path string, b []byte) error { return write(path, b, false) }

// WriteDurable saves v as Write does, and returns only once the disk has it: of
// two files written one after the other, a power cut never keeps the second
// alone.
func WriteDurable(path string, v any) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	return WriteBytesDurable(path, append(b, '\n'))
}

// WriteBytesDurable saves b at path as WriteDurable does.
func WriteBytesDurable(path string, b []byte) error { return write(path, b, true) }

func write(path string, b []byte, durable bool) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, "."+filepath.Base(path)+"-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name()) // fails once the rename has moved it
	_, err = tmp.Write(b)
	if err == nil && durable {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	if err := os.Rename(tmp.Name(), path); err != nil || !durable {
		return err
	}
	return syncDir(dir)
}

// syncDir brings a folder's list of names to the disk.
func syncDir(dir string) error {
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}

// Read loads the JSON file at path into v. It returns false, and no error,
// when there is no file.
func Read(path string, v any) (bool, error) {
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if err := json.Unmarshal(b, v); err != nil {
		return false, fmt.Errorf("%s: %w", path, err)
	}
	return true, nil
}

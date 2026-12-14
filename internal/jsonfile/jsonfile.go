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
func WriteBytes(path string, b []byte) error { return writeIn(path, b, false) }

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
func WriteBytesDurable(path string, b []byte) error { return writeIn(path, b, true) }

// PutBytesDurable is WriteBytesDurable for a folder that must be there: with none
// it fails, and makes none.
func PutBytesDurable(path string, b []byte) error { return write(path, b, true) }

func writeIn(path string, b []byte, durable bool) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return write(path, b, durable)
}

func write(path string, b []byte, durable bool) error {
	dir := filepath.Dir(path)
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

// RemoveDurable takes the file at path away, and returns only once the disk has it
// so. One that is gone already is no fault.
func RemoveDurable(path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return syncDir(filepath.Dir(path))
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

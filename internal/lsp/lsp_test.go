package lsp

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestFrameRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	bodies := []string{`{"jsonrpc":"2.0","id":1,"method":"initialize"}`, `{}`, `{"text":"ünïcode\r\n"}`}
	for _, b := range bodies {
		if err := WriteMessage(&buf, []byte(b)); err != nil {
			t.Fatal(err)
		}
	}
	r := bufio.NewReader(&buf)
	for _, want := range bodies {
		got, err := ReadMessage(r)
		if err != nil || string(got) != want {
			t.Fatalf("ReadMessage = %q, %v; want %q", got, err, want)
		}
	}
	if _, err := ReadMessage(r); err != io.EOF {
		t.Fatalf("after the last message: %v, want io.EOF", err)
	}
}

func TestFrameHeaders(t *testing.T) {
	r := bufio.NewReader(strings.NewReader("Content-Type: application/vscode-jsonrpc; charset=utf-8\r\ncontent-length: 2\r\n\r\n{}"))
	if got, err := ReadMessage(r); err != nil || string(got) != "{}" {
		t.Fatalf("with a Content-Type: %q, %v", got, err)
	}
	for name, in := range map[string]string{
		"no length":    "Content-Type: x\r\n\r\n{}",
		"bad length":   "Content-Length: two\r\n\r\n{}",
		"too big":      "Content-Length: " + strconv.Itoa(MaxMessage+1) + "\r\n\r\n",
		"no separator": "Content-Length: 2\r\n",
	} {
		if _, err := ReadMessage(bufio.NewReader(strings.NewReader(in))); !errors.Is(err, ErrFrame) {
			t.Errorf("%s: %v, want ErrFrame", name, err)
		}
	}
	if _, err := ReadMessage(bufio.NewReader(strings.NewReader("Content-Length: 5\r\n\r\n{}"))); err == nil {
		t.Error("a short body was taken")
	}
}

func touch(t *testing.T, paths ...string) {
	t.Helper()
	for _, p := range paths {
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func names(st []Status) []string {
	var out []string
	for _, s := range st {
		out = append(out, s.Name)
	}
	return out
}

// TestDetect finds markers at the top and in folders, but not in folders
// that hold other projects' files or too deep.
func TestDetect(t *testing.T) {
	langs := []Language{
		{Name: "a", Markers: []string{"a.mod"}, Command: "sh"},
		{Name: "b", Markers: []string{"b.json"}, Command: "no-such-server-anywhere"},
		{Name: "c", Markers: []string{"c.cfg"}, Command: "sh"},
		{Name: "d", Markers: []string{"d.cfg"}, Command: "sh"},
	}
	dir := t.TempDir()
	touch(t,
		filepath.Join(dir, "a.mod"),
		filepath.Join(dir, "web", "app", "b.json"),
		filepath.Join(dir, "node_modules", "x", "c.cfg"),
		filepath.Join(dir, ".hidden", "c.cfg"),
		filepath.Join(dir, "x", "y", "z", "d.cfg"),
	)
	got, err := NewPool(langs, os.Environ()).Languages(dir)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(names(got), []string{"a", "b"}) {
		t.Fatalf("languages %v, want [a b]", names(got))
	}
	if !got[0].Installed || got[1].Installed {
		t.Errorf("installed: a %v, b %v; want true, false", got[0].Installed, got[1].Installed)
	}
}

// TestGoToolInGOBIN finds a Go tool that is not on PATH in the folder that go
// env names, as go install leaves gopls in ~/go/bin: GOBIN when it is set,
// else GOPATH's bin.
func TestGoToolInGOBIN(t *testing.T) {
	for name, c := range map[string]struct{ gobin, gopath, want string }{
		"GOBIN":  {gobin: "BIN", gopath: "/nowhere", want: "BIN"},
		"GOPATH": {gobin: "", gopath: "PATH1" + string(filepath.ListSeparator) + "/nowhere", want: "PATH1/bin"},
	} {
		t.Run(name, func(t *testing.T) {
			bin, dir := t.TempDir(), t.TempDir()
			fill := func(s string) string { return strings.ReplaceAll(strings.ReplaceAll(s, "PATH1", dir), "BIN", dir) }
			script := fmt.Sprintf("#!/bin/sh\n[ \"$1 $2 $3\" = 'env GOBIN GOPATH' ] && printf '%%s\\n%%s\\n' '%s' '%s'\n", fill(c.gobin), fill(c.gopath))
			if err := os.WriteFile(filepath.Join(bin, "go"), []byte(script), 0o755); err != nil {
				t.Fatal(err)
			}
			want := filepath.Join(fill(c.want), "fake-gopls")
			if err := os.MkdirAll(filepath.Dir(want), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(want, []byte("#!/bin/sh\n"), 0o755); err != nil {
				t.Fatal(err)
			}
			env := []string{"PATH=" + bin}
			tool := Language{Name: "go", Command: "fake-gopls", GoTool: true}
			if p, err := tool.find(env); err != nil || p != want {
				t.Fatalf("find = %q, %v; want %q", p, err, want)
			}
			tool.GoTool = false
			if _, err := tool.find(env); !errors.Is(err, ErrNotInstalled) {
				t.Fatalf("not a Go tool: %v, want ErrNotInstalled", err)
			}
		})
	}
}

// TestRelay starts a server that answers each message with the same one.
func TestRelay(t *testing.T) {
	pool := NewPool([]Language{{Name: "echo", Command: "cat"}}, os.Environ())
	lang, err := pool.Find("echo")
	if err != nil {
		t.Fatal(err)
	}
	proc, err := pool.Start(lang, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	// Larger than a pipe's buffer: the writes and the reads go on at once,
	// as in the core.
	for _, msg := range []string{`{"id":1}`, `{"id":2,"params":"` + strings.Repeat("x", 200<<10) + `"}`} {
		written := make(chan error, 1)
		go func() { written <- proc.Write([]byte(msg)) }()
		got, err := proc.Read()
		if werr := <-written; werr != nil {
			t.Fatal(werr)
		}
		if err != nil || string(got) != msg {
			t.Fatalf("Read = %d bytes, %v; want %d bytes", len(got), err, len(msg))
		}
	}
	proc.Close()
	if _, err := proc.Read(); err == nil {
		t.Error("a read after Close did not fail")
	}
	if pool.Running() != 0 {
		t.Errorf("%d servers run after Close", pool.Running())
	}
	if _, err := pool.Find("nope"); !errors.Is(err, ErrUnknown) {
		t.Errorf("Find(nope): %v", err)
	}
}

// TestCloseEndsTheGroup: a server that ignores its closed input, and the
// process it started, both end within the grace time.
func TestCloseEndsTheGroup(t *testing.T) {
	dir := t.TempDir()
	pidFile := filepath.Join(dir, "child")
	script := fmt.Sprintf(`sleep 60 & echo $! > %s; trap '' TERM; while :; do sleep 0.1; done`, pidFile)
	pool := NewPool([]Language{{Name: "stubborn", Command: "sh", Args: []string{"-c", script}}}, os.Environ())
	_, err := pool.Start(pool.languages[0], dir)
	if err != nil {
		t.Fatal(err)
	}
	var child int
	for deadline := time.Now().Add(5 * time.Second); child == 0 && time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		b, _ := os.ReadFile(pidFile)
		child, _ = strconv.Atoi(strings.TrimSpace(string(b)))
	}
	if child == 0 {
		t.Fatal("the server started no child")
	}
	start := time.Now()
	pool.Close()
	if took := time.Since(start); took > grace+2*time.Second {
		t.Errorf("Close took %s", took)
	}
	// The killed child is a zombie until its new parent reaps it.
	for deadline := time.Now().Add(2 * time.Second); running(child); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("the server's child %d still runs", child)
		}
	}
	if _, err := pool.Start(pool.languages[0], dir); !errors.Is(err, ErrClosed) {
		t.Errorf("Start after Close: %v, want ErrClosed", err)
	}
}

// running reports whether the process pid runs: it exists and is no zombie.
func running(pid int) bool {
	if syscall.Kill(pid, 0) != nil {
		return false
	}
	stat, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if err != nil {
		return false
	}
	_, after, _ := strings.Cut(string(stat), ") ")
	return !strings.HasPrefix(after, "Z")
}

func TestNotInstalled(t *testing.T) {
	pool := NewPool([]Language{{Name: "x", Command: "no-such-server-anywhere", Install: "get it"}}, []string{"PATH=/nowhere"})
	_, err := pool.Start(pool.languages[0], t.TempDir())
	if !errors.Is(err, ErrNotInstalled) || !strings.Contains(err.Error(), "get it") {
		t.Fatalf("Start: %v, want ErrNotInstalled with the install command", err)
	}
}

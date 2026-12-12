package ptyhost

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/jsonfile"
)

// TestClaudeInput: what stands in Claude Code's input, read off captured
// screens. testdata/claude has them as snapshot wrote them, one file per screen
// mode (its tui setting) and size, from Claude Code 2.1.346 itself with a
// stand-in for the model. A screen's name says what it shows: empty (also with
// a hint, a suggestion or a text set aside), a draft, or a panel with no
// input.
func TestClaudeInput(t *testing.T) {
	want := map[string]inputState{"empty": inputEmpty, "draft": inputDraft, "panel": inputUnknown}
	paths, err := filepath.Glob("testdata/claude/*.json")
	if err != nil || len(paths) == 0 {
		t.Fatalf("no captured screens: %v", err)
	}
	for _, path := range paths {
		var cols, rows int
		if _, err := fmt.Sscanf(strings.Split(filepath.Base(path), ".")[1], "%dx%d", &cols, &rows); err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		var screens map[string]string
		if _, err := jsonfile.Read(path, &screens); err != nil || len(screens) == 0 {
			t.Fatalf("%s: %d screens, %v", path, len(screens), err)
		}
		for name, ansi := range screens {
			kind, _, _ := strings.Cut(name, "-")
			w, known := want[kind]
			if !known {
				t.Fatalf("%s: the name %s says neither empty, draft nor panel", path, name)
			}
			s := newScreen(cols, rows, 100)
			s.write([]byte(ansi))
			if got := claudeInput(s); got != w {
				t.Errorf("%s, %s: got %d, want %d; the screen:\n%s", path, name, got, w, s.emu.String())
			}
		}
	}
}

package ptyhost

import (
	"strings"

	uv "github.com/charmbracelet/ultraviolet"
)

// inputState is what stands in an agent's input.
type inputState int

const (
	inputUnknown inputState = iota // nothing on the screen tells
	inputEmpty
	inputDraft // text that is not sent
)

// claudeInput reads Claude Code's input box off the screen (2.1.346): one or
// more rows between two rules, the first with "❯ " before its text, the cursor
// in it. A rule may carry a label (a session's name, "History 2/9", "↑ 4
// more"). What it suggests in an empty box is faint, and unsent text is not.
//
// Only a box that is empty for sure is one: "❯", nothing but faint text after
// it, and the cursor on the first place, since blanks show in the cursor
// alone. In the shell mode ("!") a prompt would run as a command, so that box
// holds a draft even without text. A menu, a question, the transcript and an
// editor have no such box, which is inputUnknown.
func claudeInput(s *screen) inputState {
	cur := s.emu.CursorPosition()
	top, bottom := cur.Y-1, cur.Y+1
	for top >= 0 && !s.isRule(top) {
		top--
	}
	for bottom < s.emu.Height() && !s.isRule(bottom) {
		bottom++
	}
	if s.isRule(cur.Y) || bottom >= s.emu.Height() {
		return inputUnknown
	}
	for y := top + 1; y < bottom; y++ {
		if !s.isInputRow(y, y == top+1) {
			return inputUnknown
		}
	}
	// A text taller than the screen has its upper rule above it.
	if top < 0 || s.content(0, top+1) != "❯" || cur.Y != top+1 || cur.X != inputIndent {
		return inputDraft
	}
	for y := top + 1; y < bottom; y++ {
		faint, text := s.rowText(y, cur.X, cur.Y)
		// A row below the first that is blank is a line of a draft.
		if text || y > top+1 && !faint {
			return inputDraft
		}
	}
	return inputEmpty
}

// inputIndent is the column where the text of Claude Code's input starts.
const inputIndent = 2

// isRule reports whether row y is a rule of the input box.
func (s *screen) isRule(y int) bool {
	w := s.emu.Width()
	for _, x := range []int{0, 1, 2, w - 1} {
		if s.content(x, y) != "─" {
			return false
		}
	}
	return true
}

// isInputRow reports whether row y may be a row of the input box: its text is
// indented, and only the first one has a sign before it. The first row that
// shows of a long text has none.
func (s *screen) isInputRow(y int, first bool) bool {
	sign := s.content(0, y)
	return s.content(1, y) == "" && (sign == "" || first && (sign == "❯" || sign == "!"))
}

// rowText reports whether the row has faint text and whether it has other
// text, after the indent. The cell under the cursor may be drawn reversed and
// not faint, so it is text only when nothing faint follows it.
func (s *screen) rowText(y, curX, curY int) (faint, text bool) {
	under := false
	for x := inputIndent; x < s.emu.Width(); x++ {
		if s.content(x, y) == "" {
			continue
		}
		switch c := s.emu.CellAt(x, y); {
		case c.Style.Attrs&uv.AttrFaint != 0:
			faint = true
		case x == curX && y == curY:
			under = true
		default:
			text = true
		}
	}
	return faint, text || under && !faint
}

// content is what the cell shows, "" for a blank one.
func (s *screen) content(x, y int) string {
	c := s.emu.CellAt(x, y)
	if c == nil {
		return ""
	}
	return strings.TrimSpace(c.Content)
}

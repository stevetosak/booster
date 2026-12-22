package ptyhost

import (
	"bytes"
	"regexp"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/stevetosak/booster/internal/agentstate"
)

// A prompt that the core types must never join text that the Operator has not
// sent. Keys alone cannot say that text is gone again (deleted by hand, taken
// back from the history), so each agent has the source that can: Claude Code's
// input box on the core's own screen, pi's extension. Where a source says
// nothing the keys decide, and they hold a prompt rather than let one through.

// InputSource is what tells whether unsent text stands in an agent's input.
type InputSource int

const (
	InputKeys     InputSource = iota // nothing but the keys typed into it
	InputClaude                      // Claude Code's input box on the screen
	InputReported                    // the agent's reports (see Backend.ReportDraft): pi
)

// drawn is how long the screen must be still before it is read: a frame may
// come in two reads, its rows cleared in the first.
const drawn = 50 * time.Millisecond

// input follows what stands in an agent's input. Its methods may run side by
// side.
type input struct {
	source InputSource

	mu       sync.Mutex
	boxSeen  bool      // the screen showed the input box once
	reported *bool     // the agent's last report
	left     bool      // keys that can leave text came, and nothing says it is gone
	sent     *uint64   // the agent's Begun at an Enter after them
	textAt   time.Time // the last key that writes text
	aside    *uint64   // the agent's Begun when a text was set aside
	exitKey  bool      // the last key was one that ends an agent when it comes twice
}

// noText are what a terminal sends by itself (focus, mouse and scroll reports,
// answers to the program's questions) and the keys that only scroll.
var noText = regexp.MustCompile(`\x1b\[[IO]` + // focus
	`|\x1b\[<[\d;]+[Mm]|\x1b\[M[\s\S]{3}` + // mouse
	`|\x1b\[[?>=]?[\d;]*c|\x1b\[\??[\d;]+R|\x1b\[\??\d*n|\x1b\[\??[\d;]*\$y|\x1b\[\?\d+u|\x1b\[[\d;]*t` + // answers
	`|\x1b[\]P_^][^\x07\x1b]*(?:\x07|\x1b\\)` + // answers as strings
	`|\x1b\[[56](?:;\d+)?~`) // PageUp, PageDown

var (
	interruptKey = regexp.MustCompile(`(?:\x03|\x1b\[99;5(?::1)?u)$`)
	exitKey      = regexp.MustCompile(`(?:[\x03\x04]|\x1b\[(?:99|100);5(?::\d)?u)$`)
	asideKey     = regexp.MustCompile(`\x13|\x1b\[115;5(?::1)?u`)
	escapes      = regexp.MustCompile(`\x1b(?:\[[0-?]*[ -/]*[@-~]|O.|.)?`)
	pasteStart   = []byte("\x1b[200~")
)

// typed takes what the Operator, or booster without an Enter, typed while the
// agent was as a says.
func (i *input) typed(keys []byte, a agentstate.Activity, now time.Time) {
	keys = noText.ReplaceAll(keys, nil)
	if len(keys) == 0 {
		return
	}
	i.mu.Lock()
	defer i.mu.Unlock()
	i.exitKey = exitKey.Match(keys)
	if writesText(keys) {
		i.textAt = now
	}
	if i.source == InputClaude && asideKey.Match(keys) {
		i.aside = &a.Begun
	}
	switch {
	case a.Status.State == agentstate.Waiting:
		// An answer to the agent's question.
	case interruptKey.Match(keys):
		i.left, i.sent = false, nil
	case keys[len(keys)-1] == '\r' && !bytes.HasSuffix(keys, []byte("\\\r")) && !bytes.HasSuffix(keys, []byte("\x1b\r")):
		i.left, i.sent = i.left || len(keys) > 1, &a.Begun
	default:
		i.left, i.sent = true, nil
	}
}

func (i *input) endsByKey() bool {
	i.mu.Lock()
	defer i.mu.Unlock()
	return i.exitKey
}

// writesText reports whether the keys put a character in the input, and not
// only move in it.
func writesText(keys []byte) bool {
	if bytes.Contains(keys, pasteStart) {
		return true
	}
	for rest := escapes.ReplaceAll(keys, nil); len(rest) > 0; {
		r, size := utf8.DecodeRune(rest)
		if r >= ' ' && r != 0x7f {
			return true
		}
		rest = rest[size:]
	}
	return false
}

// report takes the agent's word on whether text stands in its input.
func (i *input) report(draft bool) {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.reported = &draft
}

// standing is what may stand in the input.
type standing int

const (
	standsNothing standing = iota
	standsDraft            // unsent text
	standsMaybe            // unsent text as far as the keys tell, which nothing confirms
	standsElse             // no input: a menu or another panel is in its place
)

// stands says what stands in the input. screen is what the screen says, and
// drawnAt when the program last wrote: it may not have drawn the last text
// yet.
func (i *input) stands(screen inputState, drawnAt time.Time, begun uint64) standing {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.textAt.After(drawnAt) {
		return standsMaybe
	}
	switch {
	case i.source == InputClaude && screen != inputUnknown:
		i.boxSeen = true
		return draftIf(screen == inputDraft)
	case i.source == InputClaude && i.boxSeen:
		return standsElse
	case i.source == InputReported && i.reported != nil:
		return draftIf(*i.reported)
	}
	if i.sent != nil && *i.sent != begun {
		i.left, i.sent = false, nil // the agent took what the Enter sent
	}
	if i.left {
		return standsMaybe
	}
	return standsNothing
}

func draftIf(draft bool) standing {
	if draft {
		return standsDraft
	}
	return standsNothing
}

// holdsAside reports whether a text may be set aside already. Claude Code
// keeps one only, and gives it back after the next prompt: a second one would
// take its place.
func (i *input) holdsAside(begun uint64) bool {
	i.mu.Lock()
	defer i.mu.Unlock()
	return i.aside != nil && *i.aside == begun
}

// gaveBack says that the text set aside stands in the input again.
func (i *input) gaveBack() {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.aside = nil
}

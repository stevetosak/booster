// Package oneline makes one printable line of a text that came from outside,
// for a row, a card or a notification.
package oneline

import (
	"strings"
	"unicode"
)

// Of is text with each run of blank space and of characters that cannot be
// printed as one space, and cut to at most max characters, with an ellipsis as
// the last one.
func Of(text string, max int) string {
	line := strings.Join(strings.FieldsFunc(text, func(r rune) bool { return unicode.IsSpace(r) || !unicode.IsPrint(r) }), " ")
	if r := []rune(line); len(r) > max {
		return strings.TrimSpace(string(r[:max-1])) + "…"
	}
	return line
}

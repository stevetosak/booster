// Package oneline makes one line of a text that came from outside, for a row, a
// card or a notification, or for a model to read.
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

// Ends is one line of a text for a model to read: the text whole, or its first
// and its last characters with an ellipsis between them. What a long text is
// about stands before what was pasted into it, or after it.
func Ends(text string, first, last int) string {
	r := []rune(strings.Join(strings.Fields(text), " "))
	if len(r) <= first+last {
		return string(r)
	}
	return string(r[:first]) + " … " + string(r[len(r)-last:])
}

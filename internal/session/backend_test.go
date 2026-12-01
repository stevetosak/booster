package session

import (
	"strings"
	"testing"
)

func TestCleanName(t *testing.T) {
	for in, want := range map[string]string{
		"lazygit":                       "lazygit",
		"  two \t words\n":              "two words",
		"esc\x1b[31mred":                "esc [31mred",
		"\x00":                          "",
		"ѓорѓи ✓":                       "ѓорѓи ✓",
		strings.Repeat("ш", maxName+1):  strings.Repeat("ш", maxName),
		strings.Repeat("a", 79) + " bc": strings.Repeat("a", 79),
	} {
		if got := CleanName(in); got != want {
			t.Errorf("CleanName(%q) = %q, want %q", in, got, want)
		}
	}
}

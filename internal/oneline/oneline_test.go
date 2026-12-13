package oneline

import "testing"

func TestOf(t *testing.T) {
	for _, c := range []struct {
		text string
		max  int
		want string
	}{
		{"", 10, ""},
		{" \n\t ", 10, ""},
		{"  two\n\twords \x1b[31m\u202e ", 20, "two words [31m"},
		{"exactly 10", 10, "exactly 10"},
		{"čččččččččč", 10, "čččččččččč"},
		{"ččččččččččč", 10, "ččččččččč…"},
		{"cut at a space", 8, "cut at…"},
	} {
		if got := Of(c.text, c.max); got != c.want {
			t.Errorf("%q in %d: %q, want %q", c.text, c.max, got, c.want)
		}
	}
}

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

func TestEnds(t *testing.T) {
	for _, c := range []struct {
		text        string
		first, last int
		want        string
	}{
		{" a text \n on two lines ", 10, 13, "a text on two lines"},
		{"what is asked, then a long paste, and why", 13, 7, "what is asked … and why"},
		{"čšžčšžčšž", 2, 3, "čš … čšž"},
		{"only its end counts", 0, 6, " … counts"},
	} {
		if got := Ends(c.text, c.first, c.last); got != c.want {
			t.Errorf("%q, the first %d and the last %d: %q, want %q", c.text, c.first, c.last, got, c.want)
		}
	}
}

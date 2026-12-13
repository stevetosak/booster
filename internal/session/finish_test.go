package session

import (
	"errors"
	"strings"
	"testing"
)

func TestAFinishIsTwoShortLines(t *testing.T) {
	got, err := Finish{Task: " feat-cart\n", Text: "merged,\n\ttests \x1b[1mgreen"}.Clean()
	if want := (Finish{Task: "feat-cart", Text: "merged, tests [1mgreen"}); err != nil || got != want {
		t.Errorf("%+v, %v, want %+v", got, err, want)
	}
	long, err := Finish{Task: "t", Text: strings.Repeat("x", 2*maxFinishText)}.Clean()
	if err != nil || len([]rune(long.Text)) != maxFinishText {
		t.Errorf("a long text: %d characters, %v", len([]rune(long.Text)), err)
	}
	for _, f := range []Finish{{}, {Task: "t"}, {Text: "x"}, {Task: " ", Text: "x"}, {Task: "t", Text: "\n"}} {
		if _, err := f.Clean(); !errors.Is(err, ErrBadFinish) {
			t.Errorf("%+v: %v", f, err)
		}
	}
}

package notes

import (
	"strings"
	"testing"
)

func TestParse(t *testing.T) {
	list, err := Parse([]byte(`{"notes":[{"id":"a1","project":"harbor","text":"open","context":"the Board","created":"2026-12-01T10:00:00+01:00"},
		{"id":"a2","project":"harbor","text":"sent","created":"2026-12-01T11:00:00Z","sent":{"session":"s","title":"harbor","at":"2026-12-02T11:00:00Z"}},
		{"id":"a3","project":"harbor","text":"done","created":"2026-12-01T12:00:00Z","done":"2026-12-03T11:00:00Z"}]}`))
	if err != nil || len(list) != 3 || list[0].Context != "the Board" || list[1].Sent == nil || list[2].Done == nil {
		t.Errorf("Parse = %+v, %v", list, err)
	}
	if _, err := Parse([]byte("{not json")); err == nil {
		t.Error("Parse of a broken file: no error")
	}
}

func TestPrompt(t *testing.T) {
	n := Note{Text: "- tab titles get cut", Context: `the session "booster" (Claude Code, ~/Projects/Active/booster)`}
	want := "The Operator's note, written in booster while the window showed the session \"booster\" (Claude Code, ~/Projects/Active/booster):\n\n- tab titles get cut"
	if got := Prompt(n); got != want {
		t.Errorf("Prompt = %q", got)
	}
	n.Context = ""
	if got := Prompt(n); !strings.HasPrefix(got, "The Operator's note, written in booster:\n\n") {
		t.Errorf("Prompt without a context = %q", got)
	}

	several := []Note{
		{Project: "booster", Text: "- tab titles get cut\n- and wrap", Context: "the Board"},
		{Project: "kalfa", Text: "count the Sections"},
	}
	want = `The Operator's 2 notes, written in booster.

Note 1 of 2, for the Project booster, written while the window showed the Board:

- tab titles get cut
- and wrap

Note 2 of 2, for the Project kalfa, written:

count the Sections`
	if got := Prompt(several...); got != want {
		t.Errorf("Prompt of two = %q", got)
	}
}

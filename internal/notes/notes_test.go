package notes

import "testing"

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

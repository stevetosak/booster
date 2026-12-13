package ptyhost

import "testing"

func TestParseStat(t *testing.T) {
	got, err := parseStat("4242 (a (b) c) T 100 4240 100 34817 4250 4194304 120 0\n")
	if want := (process{pid: 4242, parent: 100, group: 4240, session: 100, foreground: 4250, state: 'T', name: "a (b) c"}); err != nil || got != want {
		t.Errorf("got %+v, %v, want %+v", got, err, want)
	}
	for _, stat := range []string{"", "4242 (cut", "4242 (cut) S 1"} {
		if got, err := parseStat(stat); err == nil {
			t.Errorf("%q gives %+v, want an error", stat, got)
		}
	}
}

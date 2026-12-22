package gitcli

import (
	"slices"
	"strings"
	"testing"
)

func TestSayingTellsProgressFromMessages(t *testing.T) {
	var lines []string
	s := &saying{line: func(l string) { lines = append(lines, l) }}
	for _, part := range []string{
		"Cloning into '/p/.booster-clone-1/x'...\n", "remote: Counting objects:  50% (1/2)        \rremote: Counting ob", "jects: 100% (2/2), done.        \n",
		"Receiving objects:  10% (1/10)\rReceiving objects: 100% (10/10), done.\n", "\x1b[31mremote: \x1b[KNo \x07room\x1b[0m\n", "fatal: cannot write /p/.booster-clone-1/x/a", " (disk full)",
	} {
		if n, err := s.Write([]byte(part)); n != len(part) || err != nil {
			t.Fatalf("Write: %d, %v", n, err)
		}
	}
	if want := []string{"remote: Counting objects:  50% (1/2)", "remote: Counting objects: 100% (2/2), done.", "Receiving objects:  10% (1/10)", "Receiving objects: 100% (10/10), done."}; !slices.Equal(lines, want) {
		t.Errorf("the progress: %q", lines)
	}
	_, _ = s.Write([]byte("\n"))
	if want := []string{"Cloning into '/p/.booster-clone-1/x'...", "remote: No room", "fatal: cannot write /p/.booster-clone-1/x/a (disk full)"}; !slices.Equal(s.messages, want) {
		t.Errorf("the messages: %q", s.messages)
	}
	long := &saying{line: func(string) {}}
	for range 100 {
		_, _ = long.Write([]byte(strings.Repeat("x", 1000) + "\n"))
	}
	if got := strings.Join(long.messages, "\n"); len(got) > maxMessages*(maxLine+1) {
		t.Errorf("a host that writes without end gives messages of %d bytes", len(got))
	}
}

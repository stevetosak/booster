package ptyhost

import (
	"slices"
	"strings"
	"testing"
)

func TestOSCFilter(t *testing.T) {
	cases := []struct {
		name, in, out, title string
		program              string
	}{
		{"plain text", "hello", "hello", "", ""},
		{"UTF-8 title with 0x9C, BEL", "a\x1b]0;✳ Claude Code\x07b", "ab", "✳ Claude Code", ""},
		{"title with ';', ST", "\x1b]2;git log; ls\x1b\\b", "b", "git log; ls", ""},
		{"icon name dropped", "\x1b]1;icon\x07b", "b", "", ""},
		{"program status, ST", "a\x1b]7501;state=idle:app=pi\x1b\\b", "ab", "", "state=idle:app=pi"},
		{"program status, BEL", "\x1b]7501;state=blocked:msg=VGVhPw==\x07b", "b", "", "state=blocked:msg=VGVhPw=="},
		{"program status, ';'", "\x1b]7501;a;b\x07b", "b", "", "a;b"},
		{"another OSC near it passes", "\x1b]750;a\x07\x1b]75010;b\x07", "\x1b]750;a\x07\x1b]75010;b\x07", "", ""},
		{"hyperlink passes", "\x1b]8;;http://x\x07L\x1b]8;;\x07", "\x1b]8;;http://x\x07L\x1b]8;;\x07", "", ""},
		{"other OSC with 0x9C dropped", "\x1b]9;✳ done\x07b", "b", "", ""},
		{"CSI passes", "\x1b[31mred\x1b[m", "\x1b[31mred\x1b[m", "", ""},
		{"double ESC", "\x1b\x1b[m", "\x1b\x1b[m", "", ""},
		{"aborted OSC passes as it came", "\x1b]2;x\x1b[mz", "\x1b]2;x\x1b[mz", "", ""},
	}
	for _, c := range cases {
		var bare oscFilter // nobody listens, as in a shell
		if out := string(bare.filter([]byte(c.in))); out != c.out {
			t.Errorf("%s, with no listeners: out %q, want %q", c.name, out, c.out)
		}
		// Every split of the input must give the same result.
		for cut := 0; cut <= len(c.in); cut++ {
			var title, program string
			f := oscFilter{onTitle: func(s string) { title = s }, onProgram: func(s string) { program = s }}
			out := string(f.filter([]byte(c.in[:cut]))) + string(f.filter([]byte(c.in[cut:])))
			if out != c.out || title != c.title || program != c.program {
				t.Errorf("%s, cut at %d: out %q title %q program %q; want %q %q %q", c.name, cut, out, title, program, c.out, c.title, c.program)
				break
			}
		}
	}
}

// TestTitleDoesNotReachScreen checks the whole path: a UTF-8 title neither
// prints onto the emulator's screen nor gets lost.
func TestTitleDoesNotReachScreen(t *testing.T) {
	scr := newScreen(40, 3, 100)
	go func() { _, _ = scr.emu.Read(make([]byte, 64)) }()
	scr.write([]byte("\x1b]0;✳ Claude Code\x07ready"))
	if got := scr.emu.String(); strings.Contains(got, "Claude") {
		t.Errorf("the title reached the screen: %q", got)
	}
	if !strings.Contains(string(scr.snapshot()), "\x1b]2;✳ Claude Code\x07") {
		t.Errorf("the snapshot lost the title: %q", scr.snapshot())
	}
}

// TestCommandMarks checks that the marks of a shell's command reach who
// listens, whole also when they arrive in pieces, and leave the stream.
func TestCommandMarks(t *testing.T) {
	const in = "a\x1b]133;C\x07b\x1b]133;D;0\x1b\\c"
	for cut := 0; cut <= len(in); cut++ {
		var got []string
		f := oscFilter{onCommand: func(s string) { got = append(got, s) }}
		out := string(f.filter([]byte(in[:cut]))) + string(f.filter([]byte(in[cut:])))
		if want := []string{"C", "D;0"}; !slices.Equal(got, want) {
			t.Fatalf("cut at %d: heard %q, want %q", cut, got, want)
		}
		if out != "abc" {
			t.Fatalf("cut at %d: passed on %q, want %q", cut, out, "abc")
		}
	}
}

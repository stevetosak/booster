package ptyhost

import "testing"

func TestParseArgs(t *testing.T) {
	for _, c := range []struct{ name, raw, want string }{
		{"arguments and no environment", "\x02\x00\x00\x00/bin/sleep\x00\x00\x00sleep\x00301\x00SECRET=1\x00", "sleep\x00301\x00"},
		{"an empty argument", "\x03\x00\x00\x00/bin/sh\x00sh\x00\x00x\x00A=1\x00", "sh\x00\x00x\x00"},
		{"no arguments", "\x00\x00\x00\x00/bin/sh\x00\x00A=1\x00", ""},
		{"cut", "\x02\x00\x00\x00/bin/sleep\x00sleep\x0030", "sleep\x0030"},
		{"no path's end", "\x01\x00\x00\x00/bin", ""},
		{"nothing", "", ""},
	} {
		if got := parseArgs([]byte(c.raw)); got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

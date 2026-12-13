package ptyhost

import "github.com/stevetosak/booster/internal/shellenv"

// terminalEnv describes the terminal that booster's sessions run in.
var terminalEnv = []string{
	"TERM=xterm-256color",
	"COLORTERM=truecolor",
	"TERM_PROGRAM=booster",
}

// childEnv is the environment of a session's program: base without the
// variables of the terminal or agent session the core runs in, plus booster's
// terminal and the session's own extra, which win over what base says (exec
// takes the last of two values).
func childEnv(base []string, extra ...string) []string {
	out := append(shellenv.WithoutIdentity(base), terminalEnv...)
	if defaultLang != "" && !namesLocale(base) {
		out = append(out, "LANG="+defaultLang)
	}
	return append(out, extra...)
}

// namesLocale reports whether environ says which characters a program takes.
func namesLocale(environ []string) bool {
	for _, name := range []string{"LC_ALL", "LC_CTYPE", "LANG"} {
		if shellenv.Get(environ, name) != "" {
			return true
		}
	}
	return false
}

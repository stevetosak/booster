package shellenv

import "strings"

// identity names the variables that tie a process to the terminal or agent
// session it runs in. The programs that the core starts are their own, so a
// variable the core got from the shell or the agent session that started it
// must not reach them: a Claude Code that sees CLAUDECODE refuses to start, a
// HERDR_PANE_ID would make Herdr tooling report into the wrong pane, a
// BOOSTER_SESSION_ID would make booster's hook report for a session the
// program is not, a BOOSTER_INSTANCE would put a booster that an agent
// builds into the core's own instance, and a KALFA_AGENT would make every
// session work for the kalfa Agent of the session that started the core.
// Settings (for example
// CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS) stay.
var identity = []string{
	"CLAUDECODE=",
	"CLAUDE_PID=",
	"CLAUDE_EFFORT=",
	"CLAUDE_CODE_SESSION_",
	"CLAUDE_CODE_CHILD_",
	"CLAUDE_CODE_MESSAGING_",
	"CLAUDE_CODE_BRIDGE_",
	"CLAUDE_CODE_ENTRYPOINT=",
	"CLAUDE_CODE_EXECPATH=",
	"HERDR_",
	"BOOSTER_INSTANCE=",
	"BOOSTER_SESSION_ID=",
	"BOOSTER_SOCKET=",
	"KALFA_AGENT=",
	"KALFA_AGENT_ROLE=",
	"TERM=",
	"TERM_PROGRAM=",
	"TERM_PROGRAM_VERSION=",
	"TERM_SESSION_ID=",
	"ITERM_",
	"LC_TERMINAL=",
	"LC_TERMINAL_VERSION=",
	"__CFBundleIdentifier=",
	"COLORTERM=",
}

// WithoutIdentity returns a copy of environ without the variables that tie a
// process to the terminal or agent session it runs in.
func WithoutIdentity(environ []string) []string {
	out := make([]string, 0, len(environ))
	for _, kv := range environ {
		if !isIdentity(kv) {
			out = append(out, kv)
		}
	}
	return out
}

func isIdentity(kv string) bool {
	for _, p := range identity {
		if strings.HasPrefix(kv, p) {
			return true
		}
	}
	return false
}

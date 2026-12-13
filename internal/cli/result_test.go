package cli

import (
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/session"
)

// TestResult: what booster result says to the core, and its status.
func TestResult(t *testing.T) {
	const usage = "booster: usage: booster result -agent <name> [-session <id>] <text | ->\n"
	for name, c := range map[string]struct {
		args   []string
		answer *session.Delivery // nil when the core refuses it
		body   string            // the JSON the core gets; "" when none may reach it
		status int
		stderr string // a fault (status 1) has the time before it
	}{
		"for a session":    {[]string{"-agent", "shop", "-session", "s1", "Task x closed"}, &session.Delivery{}, `{"agent":"shop","session":"s1","text":"Task x closed"}`, 0, ""},
		"for the Agent":    {[]string{"-agent", "shop", "x"}, &session.Delivery{}, `{"agent":"shop","text":"x"}`, 0, ""},
		"an empty session": {[]string{"-agent", "shop", "-session", "", "x"}, &session.Delivery{}, `{"agent":"shop","text":"x"}`, 0, ""},
		"refused":          {[]string{"-agent", "shop", "x"}, nil, `{"agent":"shop","text":"x"}`, 1, session.ErrNoSession.Error() + "\n"},
		"no Agent":         {[]string{"x"}, nil, "", 2, usage},
		"no text":          {[]string{"-agent", "shop"}, nil, "", 2, usage},
		"a text in words":  {[]string{"-agent", "shop", "Task", "x"}, nil, "", 2, usage},
	} {
		t.Run(name, func(t *testing.T) {
			socket, bodies := promptCore(t, c.answer)
			status, stdout, stderr := booster(t, socket, append([]string{"result"}, c.args...)...)
			body := ""
			select {
			case got := <-bodies:
				body = strings.TrimPrefix(got, "/api/results ")
			default:
			}
			if status != c.status || stdout != "" || body != c.body {
				t.Errorf("status %d, stdout %q, the core got %s; want %d, none, %s", status, stdout, body, c.status, c.body)
			}
			if stderr != c.stderr && (status != 1 || !strings.HasSuffix(stderr, c.stderr)) {
				t.Errorf("stderr %q, want %q", stderr, c.stderr)
			}
		})
	}
}

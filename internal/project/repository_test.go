package project

import (
	"strings"
	"testing"
)

func TestParseKeyTakesOnlyPlainKeys(t *testing.T) {
	for _, key := range []string{"github.com/acme/harbour", "git.acme.example/team_1/a.b-c", "forge/acme/x", "10.0.0.7/acme/x"} {
		r, ok := ParseKey(key)
		if got := r.Host + "/" + r.Owner + "/" + r.Name; !ok || got != key {
			t.Errorf("ParseKey(%q) = %+v, %v", key, r, ok)
		}
	}
	for what, key := range map[string]string{
		"nothing":               "",
		"a local one":           "local/harbour",
		"a host named local":    "local/acme/harbour",
		"no owner":              "github.com/harbour",
		"a group in a group":    "gitlab.com/acme/tools/harbour",
		"an empty part":         "github.com//harbour",
		"a slash at the end":    "github.com/acme/harbour/",
		"an absolute path":      "/etc/acme/harbour",
		"a way up as name":      "github.com/acme/..",
		"a way up as owner":     "github.com/../harbour",
		"a way up as host":      "../acme/harbour",
		"git's own folder":      "github.com/acme/.git",
		"a hidden folder":       "github.com/acme/.ssh",
		"an option as name":     "github.com/acme/--upload-pack=x",
		"an option as owner":    "github.com/-o/harbour",
		"an option as host":     "-oproxycommand=x/acme/harbour",
		"a user at the host":    "git@github.com/acme/harbour",
		"a port at the host":    "github.com:22/acme/harbour",
		"a scheme":              "ext::sh/acme/harbour",
		"a space":               "github.com/acme/har bour",
		"a new line":            "github.com/acme/harbour\n",
		"an escape":             "github.com/acme/%2e%2e",
		"a shell's sign":        "github.com/acme/$(x)",
		"a question":            "github.com/acme/x?y",
		"a backslash":           `github.com/acme/..\x`,
		"capital letters":       "github.com/Acme/harbour",
		"a letter not in ASCII": "github.com/acme/hårbour",
		"a dot at the host":     "github.com./acme/harbour",
		"a very long name":      "github.com/acme/" + strings.Repeat("a", 101),
		"a very long host":      strings.Repeat("a.", 130) + "com/acme/harbour",
	} {
		if r, ok := ParseKey(key); ok {
			t.Errorf("%s: ParseKey(%q) = %+v, want it refused", what, key, r)
		}
	}
}

// TestAddressFollowsAnotherRemote: the address reaches the host as the one of
// another repository there does, has no secret of it, and names the same key.
func TestAddressFollowsAnotherRemote(t *testing.T) {
	for _, c := range []struct{ other, host, want string }{
		{"git@github.com:acme/app.git", "github.com", "git@github.com:acme/harbour.git"},
		{"github.com:acme/app", "github.com", "git@github.com:acme/harbour.git"},
		{"me@git.example:acme/app.git", "git.example", "me@git.example:acme/harbour.git"},
		{"-oProxyCommand=x@git.example:acme/app.git", "git.example", "git@git.example:acme/harbour.git"},
		{"ssh://git@git.example:2222/acme/app.git", "git.example", "ssh://git@git.example:2222/acme/harbour.git"},
		{"ssh://git.example/acme/app", "git.example", "ssh://git@git.example/acme/harbour.git"},
		{"https://github.com/acme/app.git", "github.com", "https://github.com/acme/harbour.git"},
		{"HTTPS://git.example:8443/acme/app", "git.example", "https://git.example:8443/acme/harbour.git"},
		{"https://me:s3cret@github.com/acme/app.git", "github.com", "https://github.com/acme/harbour.git"},
		{"ssh://me:s3cret@git.example/acme/app.git", "git.example", "ssh://me@git.example/acme/harbour.git"},
	} {
		m, ok := ParseRemote(c.other)
		if !ok {
			t.Errorf("ParseRemote(%q) is refused", c.other)
			continue
		}
		r := Repository{Host: c.host, Owner: "acme", Name: "harbour"}
		got := r.Address(m)
		if got != c.want {
			t.Errorf("as %q: %q, want %q", c.other, got, c.want)
		}
		if key := KeyFromRemote(got); key != c.host+"/acme/harbour" {
			t.Errorf("the key of %q is %q", got, key)
		}
	}
	for _, other := range []string{"", "/srv/git/app.git", "../app", "file:///srv/git/app.git", "http://git.example/acme/app", "git://git.example/acme/app", "ext::sh -c x"} {
		if m, ok := ParseRemote(other); ok {
			t.Errorf("ParseRemote(%q) = %+v, want it refused", other, m)
		}
	}
}

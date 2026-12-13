package results

import (
	"bytes"
	"errors"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

var (
	shopMain  = session.Info{ID: "m", Kind: session.KindClaude, KalfaAgent: "shop", KalfaRole: kalfa.RoleMain}
	shopOther = session.Info{ID: "a", Kind: session.KindClaude, KalfaAgent: "shop"}
	worker    = session.Info{ID: "w", Kind: session.KindClaude, KalfaAgent: "shop", KalfaRole: kalfa.RoleWorker}
	postMain  = session.Info{ID: "p", Kind: session.KindClaude, KalfaAgent: "post", KalfaRole: kalfa.RoleMain}
	shell     = session.Info{ID: "a", Kind: session.KindShell}
)

func open(t *testing.T, path string, onChange func()) *Store {
	t.Helper()
	s, err := Open(path, onChange)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func add(t *testing.T, s *Store, agent, session, text string) {
	t.Helper()
	if err := s.Add(agent, session, text); err != nil {
		t.Fatal(err)
	}
}

// lines gives the results that wait as "text@session", with " main" for a main
// session and "!" for one that was seen.
func lines(s *Store, live ...session.Info) []string {
	out := []string{}
	for _, w := range s.Waiting(live) {
		line := w.Text + "@" + w.Session
		if w.Main {
			line += " main"
		}
		if w.Seen {
			line += "!"
		}
		out = append(out, line)
	}
	return out
}

func expect(t *testing.T, what string, got []string, want ...string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Errorf("%s: got %q, want %q", what, got, want)
	}
}

// TestWhoGetsAResult: the session that started the work while it lives, else
// the Agent's main session, the live one or the next one.
func TestWhoGetsAResult(t *testing.T) {
	for _, c := range []struct {
		name, session string
		live          []session.Info
		want          string
	}{
		{"its session", "a", []session.Info{postMain, shopMain, shopOther}, "x@a"},
		{"its session is the main one", "m", []session.Info{shopOther, shopMain}, "x@m main"},
		{"no session", "", []session.Info{postMain, worker, shopMain}, "x@m main"},
		{"a session that ended", "gone", []session.Info{worker, shopMain}, "x@m main"},
		{"a shell", "a", []session.Info{shell, shopMain}, "x@m main"},
		{"no main session", "gone", []session.Info{postMain, worker, shopOther}, "x@ main"},
		{"nothing lives", "", nil, "x@ main"},
	} {
		s := open(t, filepath.Join(t.TempDir(), "results.json"), nil)
		add(t, s, "shop", c.session, "x")
		expect(t, c.name, lines(s, c.live...), c.want)
	}
}

func TestSeenAndGiven(t *testing.T) {
	changes := 0
	s := open(t, filepath.Join(t.TempDir(), "results.json"), func() { changes++ })
	live := []session.Info{shopMain, shopOther, postMain}
	add(t, s, "shop", "", "1")
	add(t, s, "shop", "a", "2")
	add(t, s, "post", "", "3")
	did := func(what string, err error, change bool) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		if (changes > 0) != change {
			t.Errorf("%s: %d changes were told", what, changes)
		}
		changes = 0
	}
	changes = 0
	did("a session that nothing waits for", s.Saw("w", live), false)
	did("the Operator opens a", s.Saw("a", live), true)
	did("again", s.Saw("a", live), false)
	expect(t, "seen", lines(s, live...), "1@m main", "2@a!", "3@p main")
	// The Operator saw it in a, not in the main session.
	expect(t, "a ends", lines(s, shopMain, postMain), "1@m main", "2@m main", "3@p main")

	did("a prompt in a worker", s.Given("w", live), false)
	did("a prompt in m", s.Given("m", live), true)
	expect(t, "given to m", lines(s, live...), "2@a!", "3@p main")
	did("a prompt in m, which gets what a left", s.Given("m", []session.Info{shopMain, postMain}), true)
	expect(t, "given to m again", lines(s, live...), "3@p main")
}

// TestTheNextCore: what waits is there after a restart, also that it was seen.
func TestTheNextCore(t *testing.T) {
	path := filepath.Join(t.TempDir(), "results.json")
	s := open(t, path, nil)
	live := []session.Info{shopMain, shopOther}
	add(t, s, "shop", "a", "1")
	if err := s.Saw("a", live); err != nil {
		t.Fatal(err)
	}
	add(t, s, "shop", "", "2")
	next := open(t, path, nil)
	expect(t, "the next core", lines(next, live...), "1@a!", "2@m main")
	if st, err := os.Stat(path); err != nil || st.Mode().Perm() != 0o600 {
		t.Errorf("the file: %v, %v", st, err)
	}
	next.now = func() time.Time { return time.Now().Add(keep + time.Hour) }
	expect(t, "after 30 days", lines(next, live...))
}

func TestText(t *testing.T) {
	s := open(t, filepath.Join(t.TempDir(), "results.json"), nil)
	long := strings.Repeat("č", maxText+1)
	for _, c := range []struct{ text, want string }{
		{"  Task <b>fix</b>\n\tclosed \x1b[31m& more‮ ", "Task <b>fix</b> closed [31m& more"},
		{long[:2*maxText], long[:2*maxText]},
		{long, long[:2*(maxText-1)] + "…"},
	} {
		add(t, s, "shop", "", c.text)
		all := s.Waiting(nil)
		if got := all[len(all)-1].Text; got != c.want {
			t.Errorf("%q: got %q, want %q", c.text, got, c.want)
		}
	}
	for _, c := range []struct{ agent, text string }{{"", "x"}, {"Shop", "x"}, {"../x", "x"}, {"shop", ""}, {"shop", " \n "}} {
		if err := s.Add(c.agent, "", c.text); !errors.Is(err, ErrInvalid) {
			t.Errorf("Agent %q, text %q: %v", c.agent, c.text, err)
		}
	}
	if n := len(s.Waiting(nil)); n != 3 {
		t.Errorf("%d results wait, want 3", n)
	}
}

// TestABadFile: the core starts all the same, and its log has none of the
// file's text.
func TestABadFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "results.json")
	if err := os.WriteFile(path, []byte(`{"results":[{"text":"private words"`), 0o600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	log.SetOutput(&out)
	defer log.SetOutput(os.Stderr)
	s := open(t, path, nil)
	expect(t, "a bad file", lines(s))
	add(t, s, "shop", "", "1")
	expect(t, "the next core", lines(open(t, path, nil)), "1@ main")
	if aside, _ := filepath.Glob(path + ".bad-*"); len(aside) != 1 {
		t.Errorf("kept aside: %q", aside)
	}
	if strings.Contains(out.String(), "private") || out.Len() == 0 {
		t.Errorf("the log: %s", out.String())
	}
}

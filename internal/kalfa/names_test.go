package kalfa

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// speaks is a kalfa that knows only these commands and logs each run. unknown is how
// it says that it does not know one, with the command in place of the %s.
func speaks(t *testing.T, log, unknown string, commands ...string) string {
	t.Helper()
	var cases strings.Builder
	for _, c := range commands {
		fmt.Fprintf(&cases, "  %q*) echo '{\"schema\":2}'; exit 0 ;;\n", c)
	}
	return fmt.Sprintf("echo \"$*\" >> %s\ncase \"$*\" in\n%s  *) echo \"%s\" >&2; exit 2 ;;\nesac\n", log, cases.String(), fmt.Sprintf(unknown, "$*"))
}

const (
	oldWords = "kalfa: unknown command '%s'"
	newWords = "kalfa: there is no Module '%s'"
)

// TestBothNames: each command runs with a kalfa that knows only the old names and with
// one that knows only the new ones, and the first answer is remembered for the program.
func TestBothNames(t *testing.T) {
	calls := []struct {
		now, before string
		run         func(*Client, string) error
	}{
		{"planner task list --json", "task list --json", func(c *Client, dir string) error { _, err := c.Tasks(ctx, dir); return err }},
		{"planner task show --task a --json", "task show --task a --json", func(c *Client, dir string) error { _, err := c.Closing(ctx, dir, "a"); return err }},
		{"planner plan list --all --json", "plan list --all --json", func(c *Client, dir string) error { _, _, err := c.Plans(ctx, dir); return err }},
		{"agents list --json", "agent list --json", func(c *Client, dir string) error { _, _, err := c.Agents(ctx, dir); return err }},
		{"agents request list --all --json", "request list --all --json", func(c *Client, dir string) error { _, _, err := c.Requests(ctx, dir); return err }},
		{"agents request nudge", "request nudge", func(c *Client, dir string) error { _, err := c.Nudge(ctx, dir); return err }},
		{"defer list --layer project --json", "defer list --layer project --json", func(c *Client, dir string) error { _, _, err := c.Deferred(ctx, dir, LayerProject); return err }},
		{"notes --all --json", "notes --all --json", func(c *Client, _ string) error { _, _, err := c.AllNotes(ctx); return err }},
	}
	var before, now, want []string
	for _, c := range calls {
		before, now = append(before, c.before), append(now, c.now)
	}
	for _, k := range []struct {
		name, words string
		knows       []string
		first       []string // the runs before the rest
	}{{"new", newWords, now, nil}, {"old", oldWords, before, []string{now[0]}}} {
		t.Run(k.name, func(t *testing.T) {
			log := filepath.Join(t.TempDir(), "log")
			c := fake(t, speaks(t, log, k.words, k.knows...))
			for _, call := range calls {
				if err := call.run(c, t.TempDir()); err != nil {
					t.Errorf("%s: %v", call.now, err)
				}
			}
			want = append(append([]string{}, k.first...), k.knows...)
			b, _ := os.ReadFile(log)
			if got := strings.Split(strings.TrimSpace(string(b)), "\n"); strings.Join(got, "\n") != strings.Join(want, "\n") {
				t.Errorf("it ran\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
			}
		})
	}
}

// TestAnotherKalfaIsAskedAnew: the Operator installs a newer one while the core runs.
func TestAnotherKalfaIsAskedAnew(t *testing.T) {
	log := filepath.Join(t.TempDir(), "log")
	c := fake(t, speaks(t, log, oldWords, "task list", "worker"))
	if _, err := c.Tasks(ctx, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	if got := c.Spell("agents worker"); got != "kalfa worker" {
		t.Errorf("an old kalfa: %s", got)
	}
	if err := os.WriteFile(c.Command, []byte("#!/bin/sh\n"+speaks(t, log, newWords, "planner", "agents")), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(c.Command, time.Now(), time.Now().Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	if got := c.Spell("agents worker"); got != "kalfa agents worker" {
		t.Errorf("a new kalfa: %s", got)
	}
	if _, err := c.Tasks(ctx, t.TempDir()); err != nil {
		t.Errorf("with the new one: %v", err)
	}
	if got := (&Client{Command: "no-such-kalfa"}).Spell("agents orchestrator --plan <the Plan page>"); got != "kalfa agents orchestrator --plan <the Plan page>" {
		t.Errorf("with none: %s", got)
	}
}

// TestNotesOfKalfa: the document of the Notes with its texts as they are, a kalfa that
// knows none, and what an apply can answer.
func TestNotesOfKalfa(t *testing.T) {
	list := prints(t, "planner note list --everywhere --all --json", `{"schema":2,"machine":"desk","notes":[{"id":"aa","version":"v1","layer":"project","key":"github.com/pier/harbor","shared":true,"state":"inbox","words":[{"text":"Gate","written":"2026-01-05T09:12:44.120000000Z"}],"yours":[],"made":{"at":"2026-01-05"},"booster":{"schema":1,"rank":1.50}}],"topics":[],"places":[{"layer":"machine","shared":false,"dir":"/n","form":2}],"problems":["x"]}`)
	got, err := list.ListNotes(ctx)
	if err != nil || len(got.Notes) != 1 || got.Machine != "desk" || len(got.Places) != 1 || got.Places[0].Form != FormNote || got.Places[0].Layer != LayerMachine {
		t.Fatalf("ListNotes: %+v, %v", got, err)
	}
	n := got.Notes[0]
	if n.ID != "aa" || n.Version != "v1" || n.Layer != LayerProject || !n.Shared || fmt.Sprint(n.Fields["words"], n.Fields["booster"]) != "[map[text:Gate written:2026-01-05T09:12:44.120000000Z]] map[rank:1.50 schema:1]" {
		t.Errorf("the Note: %+v", n)
	}
	for _, words := range []string{oldWords, newWords, "kalfa planner: there is no command '%s'"} {
		if _, err := fake(t, speaks(t, "/dev/null", words)).ListNotes(ctx); !errors.Is(err, ErrNoNotes) {
			t.Errorf("a kalfa without Notes: %v", err)
		}
	}
	changes := []Change{{"change": "aa", "base": "v1", "set": map[string]any{"title": "Gate"}}, {"topic": "bb", "set": map[string]any{"name": "Gates"}}}
	ends := func(code int, out, err string) error {
		_, got := fake(t, fmt.Sprintf("cat >/dev/null\ncat <<'DOC'\n%s\nDOC\necho %q >&2\nexit %d\n", out, err, code)).ApplyNotes(ctx, true, changes)
		return got
	}
	var conflict *NoteConflict
	if err := ends(3, `{"schema":2,"conflicts":[{"id":"topic-bb","why":"gone"}]}`, ""); !errors.As(err, &conflict) || strings.Join(conflict.IDs, " ") != "topic-bb" {
		t.Errorf("a conflict: %v", err)
	}
	for _, says := range []string{"kalfa planner note apply: aa: ready is the Operator's alone", "kalfa: topic-bb: another topic has this id", "changes.0: title: it is one line", "aa is in several places"} {
		if err := ends(1, "", says); !errors.Is(err, ErrRefused) {
			t.Errorf("%q is about a change: %v", says, err)
		}
	}
	for _, says := range []string{"Memory home: this change was not written, because the lock /x cannot be taken", "/home takes no Notes yet: its cards", "aab: x"} {
		if err := ends(1, "", says); err == nil || errors.Is(err, ErrRefused) {
			t.Errorf("%q is about the home: %v", says, err)
		}
	}
}

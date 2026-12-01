package agentstate

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

var t0 = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

// script drives a tracker through steps, one second apart, and checks the
// state after each. A step is "<what> => <status>"; what is a report
// ("report <event> [detail]", with +N background tasks and "sub" for a
// subagent that runs on), a title ("title ✳ x"), an input ("type <Go string>")
// or a wait ("wait 10s"). A status is "<state>[: detail][ +background]".
func script(t *testing.T, titles bool, steps ...string) {
	t.Helper()
	now := t0
	tr := newTracker(titles, func() time.Time { return now })
	last := tr.Status()
	for i, step := range steps {
		do, want, _ := strings.Cut(step, " => ")
		what, arg, _ := strings.Cut(do, " ")
		now = now.Add(time.Second)
		switch what {
		case "report":
			tr.Report(parseReport(arg))
		case "title":
			tr.Title(arg)
		case "type":
			var s string
			if _, err := fmt.Sscanf(arg, "%q", &s); err != nil {
				t.Fatal(err)
			}
			tr.Input([]byte(s))
		case "wait":
			d, err := time.ParseDuration(arg)
			if err != nil {
				t.Fatal(err)
			}
			now = now.Add(d - time.Second)
		default:
			t.Fatalf("step %q", step)
		}
		got := tr.Status()
		if show(got) != want {
			t.Fatalf("step %d, %s: got %q, want %q", i+1, do, show(got), want)
		}
		if changed := got.State != last.State; changed && !got.Since.Equal(now) || !changed && !got.Since.Equal(last.Since) {
			t.Errorf("step %d, %s: since %s (was %s), now %s", i+1, do, got.Since, last.Since, now)
		}
		last = got
	}
}

func parseReport(s string) Report {
	words := strings.Fields(s)
	r := Report{Event: Event(words[0])}
	for _, w := range words[1:] {
		switch {
		case w == "sub":
			r.Subagents = true
		case w[0] == '+':
			fmt.Sscanf(w, "+%d", &r.Background)
		default:
			r.Detail = w
		}
	}
	return r
}

func show(s Status) string {
	out := string(s.State)
	if s.Detail != "" {
		out += ": " + s.Detail
	}
	if s.Background > 0 {
		out += fmt.Sprintf(" +%d", s.Background)
	}
	return out
}

// The scripts of Claude Code follow what it did in a PTY (2.1.333).

func TestClaudeTurn(t *testing.T) {
	script(t, true,
		"report started => idle",
		"title Claude Code => idle",
		"title ✳ Claude Code => idle",
		"title ◐ Claude Code => working",
		"report prompted => working",
		"title ◑ A name => working",
		"report finished => working", // the title follows in 50 ms
		"title ✳ A name => idle",
	)
}

func TestClaudeInterrupted(t *testing.T) {
	script(t, true,
		"title ✳ x => idle", "title ◐ x => working", "report prompted => working",
		`type "\x1b" => working`, // no hook comes; the title does
		"title ✳ x => idle",
	)
}

func TestClaudePermission(t *testing.T) {
	asks := []string{"title ✳ x => idle", "title ◐ x => working", "report prompted => working", "title ✳ x => idle", "report asked Bash => waiting: Bash"}
	t.Run("yes", func(t *testing.T) {
		script(t, true, append(asks, `type "\r" => waiting: Bash`, "title ◐ x => working", "report finished => working", "title ✳ x => idle")...)
	})
	t.Run("the hook before the title", func(t *testing.T) {
		script(t, true, "title ◐ x => working", "report asked Bash => working", "title ◑ x => working", "title ✳ x => waiting: Bash", "title ◑ x => working", "title ✳ x => idle")
	})
	for _, key := range []string{`"\x1b"`, `"\x1b[27u"`, `"\x1b[27;1u"`, `"\x1b[27;1:1u"`} {
		t.Run("dismissed with "+key, func(t *testing.T) {
			script(t, true, append(asks, "type "+key+" => idle")...)
		})
	}
	t.Run("other keys", func(t *testing.T) {
		for _, key := range []string{`"\x03"`, `"\x1b[99;5u"`, `"\x1b[A"`, `"2"`, `"\x1b[27;1:3u"`, `"\x1b\x1b"`, `"a\x03"`, `"\x1bOA"`, `"\x1b[200~x\x1b[201~"`, `""`} {
			script(t, true, append(asks, "type "+key+" => waiting: Bash")...)
		}
	})
	t.Run("No by Enter, then a prompt", func(t *testing.T) {
		script(t, true, append(asks, `type "\r" => waiting: Bash`, "title ◐ x => working", "report prompted => working", "report finished => working", "title ✳ x => idle")...)
	})
	t.Run("several at once", func(t *testing.T) {
		script(t, true, append(asks, "report asked Write => waiting: Write", "title ◐ x => working", "title ✳ x => waiting: Write", "title ◑ x => working", "title ✳ x => idle")...)
	})
	t.Run("a miscount ends with the turn", func(t *testing.T) {
		script(t, true, append(asks, "report asked Bash => waiting: Bash", "title ◐ x => working", "report finished => working", "title ✳ x => idle")...)
	})
	t.Run("Esc after a miscount", func(t *testing.T) {
		script(t, true, append(asks, "report asked Bash => waiting: Bash", "title ◐ x => working", `type "\x1b" => working`, "title ✳ x => idle")...)
	})
}

func TestClaudeBackground(t *testing.T) {
	script(t, true,
		"title ◐ x => working", "report prompted => working",
		"report finished +1 => working", "title ✳ x => idle +1",
		"title ◐ x => working", "report prompted => working", // it wakes
		"report finished => working", "title ✳ x => idle",
	)
	// A turn that the Operator interrupts leaves no old count.
	script(t, true, "title ✳ x => idle", "report finished +2 => idle +2", "title ◐ x => working", "report prompted => working", "title ✳ x => idle")
}

func TestClaudeSubagentAsks(t *testing.T) {
	script(t, true,
		"title ◐ x => working", "report prompted => working",
		"report finished +1 sub => working", // the title keeps the spinner
		"report asked Bash => working", "title ✳ x => waiting: Bash",
		"title ◐ x => working", "report prompted => working", "report finished => working", "title ✳ x => idle",
	)
	// The main agent's turn ends, and a wake comes, while the question is open.
	script(t, true,
		"title ◐ x => working", "report asked Bash => working", "title ✳ x => waiting: Bash",
		"report finished +1 sub => waiting: Bash", "report prompted => waiting: Bash",
	)
}

func TestClaudeClearedAndCompacted(t *testing.T) {
	script(t, true, "title ✳ x => idle", "report finished +3 => idle +3", "report asked Bash => waiting: Bash", "report started => idle")
	script(t, true, "title ◐ x => working", "report renewed => working", "title ✳ x => idle", "report asked Bash => waiting: Bash", "report renewed => waiting: Bash")
}

func TestClaudeAtItsStart(t *testing.T) {
	script(t, true, "wait 10s => starting", "wait 1s => waiting: start", "report started => idle")
	script(t, true, "wait 11s => waiting: start", "title Claude Code => waiting: start", "title ✳ x => idle")
	script(t, true, "wait 1s => starting", "title ◐ x => working")
	script(t, true, "report asked Bash => waiting: Bash")
}

func TestClaudeWithoutGlyphs(t *testing.T) {
	script(t, true,
		"report started => idle", "title Claude Code => idle", "report prompted => working",
		"report asked Bash => waiting: Bash", "report prompted => working", "report finished => idle",
		"report prompted => working", `type "x" => working`, `type "\x1b" => idle`,
		"report prompted => working", `type "\x03" => idle`, "report prompted => working", `type "\x1b[99;5u" => idle`, "report prompted => working", `type "\x1b[99;5:1u" => idle`,
		"report prompted => working", `type "x\x03" => working`, `type "\x03x" => working`, `type "\x1b[99;5:3u" => working`,
		"report asked Bash => waiting: Bash", `type "\x03" => waiting: Bash`, "report answered => working",
		"report asked Bash => waiting: Bash", `type "\x1b" => idle`,
		"report prompted => working", "report started => idle",
	)
}

func TestPi(t *testing.T) {
	script(t, false,
		"wait 60s => starting", "report started => idle", "title π - work => idle", "title ◐ x => idle",
		"report prompted => working", "report asked Tea? => waiting: Tea?", `type "\x1b" => waiting: Tea?`, "report answered => working",
		"report finished => idle", "report asked Tea? => waiting: Tea?", "report answered => idle", "report answered => idle", "report asked Tea? => waiting: Tea?", "report answered => idle",
		"report prompted => working", "report finished => idle", "report started => idle",
	)
}

func TestGlyphs(t *testing.T) {
	for title, want := range map[string]glyph{
		"✳ Claude Code": still, "✳\uFE0F x": still, "✳": still,
		"◐ x": spinner, "◑ x": spinner, "⠂ x": spinner, "⠐ x": spinner, "✶ x": spinner, "◐": spinner,
		"Claude Code": noGlyph, "": noGlyph, "π - work": noGlyph, "~/src": noGlyph, "✳x": noGlyph, "◐◐ x": noGlyph, "\xff x": noGlyph, "- x": noGlyph, "1 x": noGlyph, "$ x": noGlyph, "~ x": noGlyph,
	} {
		if got := glyphOf(title); got != want {
			t.Errorf("glyphOf(%q) = %d, want %d", title, got, want)
		}
	}
}

func TestCheck(t *testing.T) {
	const uuid = "e939917f-a647-44b9-bce2-23c5f3a71f64"
	good := []Report{{Event: Started, Agent: uuid}, {Event: Renewed, Agent: "a_B-9"}, {Event: Prompted}, {Event: Asked}, {Event: Answered}, {Event: Finished}}
	for _, r := range good {
		if err := r.Check(); err != nil {
			t.Errorf("%+v: %v", r, err)
		}
	}
	for _, r := range []Report{{}, {Event: "x"}, {Event: Started, Agent: "--dangerously-skip-permissions"}, {Event: Started, Agent: "a b"}, {Event: Started, Agent: "-x"}, {Event: Started, Agent: strings.Repeat("a", 129)}, {Event: Started, Agent: uuid + "\n"}} {
		if r.Check() == nil {
			t.Errorf("%+v is let through", r)
		}
	}
}

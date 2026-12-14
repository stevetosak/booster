package agentstate

import (
	"encoding/base64"
	"fmt"
	"strings"
	"testing"
	"time"
)

var t0 = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

// script drives a tracker through steps, one second apart, and checks the
// state after each. A step is "<what> => <status>"; what is a report
// ("report <event> [detail]", with +N background tasks and "sub" for a
// subagent that runs on), a title ("title ✳ x"), a program status ("status
// state=idle"), an input ("type <Go string>") or a wait ("wait 10s"). A status
// is "<state>[: detail][ +background]".
func script(t *testing.T, source Source, steps ...string) {
	t.Helper()
	now := t0
	tr := newTracker(source, nil, func() time.Time { return now })
	last := tr.Status()
	for i, step := range steps {
		do, want, _ := strings.Cut(step, " => ")
		now = now.Add(time.Second)
		perform(t, tr, do, &now)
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

// perform does one step of a script.
func perform(t *testing.T, tr *Tracker, do string, now *time.Time) {
	t.Helper()
	what, arg, _ := strings.Cut(do, " ")
	switch what {
	case "report":
		tr.Report(parseReport(arg))
	case "title":
		tr.Title(arg)
	case "status":
		tr.Program(arg)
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
		*now = now.Add(d - time.Second)
	default:
		t.Fatalf("step %q", do)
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
	script(t, Titles,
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
	script(t, Titles,
		"title ✳ x => idle", "title ◐ x => working", "report prompted => working",
		`type "\x1b" => working`, // no hook comes; the title does
		"title ✳ x => idle",
	)
}

func TestClaudePermission(t *testing.T) {
	asks := []string{"title ✳ x => idle", "title ◐ x => working", "report prompted => working", "title ✳ x => idle", "report asked Bash => waiting: Bash"}
	t.Run("yes", func(t *testing.T) {
		script(t, Titles, append(asks, `type "\r" => waiting: Bash`, "title ◐ x => working", "report finished => working", "title ✳ x => idle")...)
	})
	t.Run("the hook before the title", func(t *testing.T) {
		script(t, Titles, "title ◐ x => working", "report asked Bash => working", "title ◑ x => working", "title ✳ x => waiting: Bash", "title ◑ x => working", "title ✳ x => idle")
	})
	for _, key := range []string{`"\x1b"`, `"\x1b[27u"`, `"\x1b[27;1u"`, `"\x1b[27;1:1u"`} {
		t.Run("dismissed with "+key, func(t *testing.T) {
			script(t, Titles, append(asks, "type "+key+" => idle")...)
		})
	}
	t.Run("other keys", func(t *testing.T) {
		for _, key := range []string{`"\x03"`, `"\x1b[99;5u"`, `"\x1b[A"`, `"2"`, `"\x1b[27;1:3u"`, `"\x1b\x1b"`, `"a\x03"`, `"\x1bOA"`, `"\x1b[200~x\x1b[201~"`, `""`} {
			script(t, Titles, append(asks, "type "+key+" => waiting: Bash")...)
		}
	})
	t.Run("No by Enter, then a prompt", func(t *testing.T) {
		script(t, Titles, append(asks, `type "\r" => waiting: Bash`, "title ◐ x => working", "report prompted => working", "report finished => working", "title ✳ x => idle")...)
	})
	t.Run("several at once", func(t *testing.T) {
		script(t, Titles, append(asks, "report asked Write => waiting: Write", "title ◐ x => working", "title ✳ x => waiting: Write", "title ◑ x => working", "title ✳ x => idle")...)
	})
	t.Run("a miscount ends with the turn", func(t *testing.T) {
		script(t, Titles, append(asks, "report asked Bash => waiting: Bash", "title ◐ x => working", "report finished => working", "title ✳ x => idle")...)
	})
	t.Run("Esc after a miscount", func(t *testing.T) {
		script(t, Titles, append(asks, "report asked Bash => waiting: Bash", "title ◐ x => working", `type "\x1b" => working`, "title ✳ x => idle")...)
	})
}

func TestClaudeBackground(t *testing.T) {
	script(t, Titles,
		"title ◐ x => working", "report prompted => working",
		"report finished +1 => working", "title ✳ x => idle +1",
		"title ◐ x => working", "report prompted => working", // it wakes
		"report finished => working", "title ✳ x => idle",
	)
	// A turn that the Operator interrupts leaves no old count.
	script(t, Titles, "title ✳ x => idle", "report finished +2 => idle +2", "title ◐ x => working", "report prompted => working", "title ✳ x => idle")
}

func TestClaudeSubagentAsks(t *testing.T) {
	script(t, Titles,
		"title ◐ x => working", "report prompted => working",
		"report finished +1 sub => working", // the title keeps the spinner
		"report asked Bash => working", "title ✳ x => waiting: Bash",
		"title ◐ x => working", "report prompted => working", "report finished => working", "title ✳ x => idle",
	)
	// The main agent's turn ends, and a wake comes, while the question is open.
	script(t, Titles,
		"title ◐ x => working", "report asked Bash => working", "title ✳ x => waiting: Bash",
		"report finished +1 sub => waiting: Bash", "report prompted => waiting: Bash",
	)
}

func TestClaudeClearedAndCompacted(t *testing.T) {
	script(t, Titles, "title ✳ x => idle", "report finished +3 => idle +3", "report asked Bash => waiting: Bash", "report started => idle")
	script(t, Titles, "title ◐ x => working", "report renewed => working", "title ✳ x => idle", "report asked Bash => waiting: Bash", "report renewed => waiting: Bash")
}

func TestClaudeAtItsStart(t *testing.T) {
	script(t, Titles, "wait 10s => starting", "wait 1s => waiting: start", "report started => idle")
	script(t, Titles, "wait 11s => waiting: start", "title Claude Code => waiting: start", "title ✳ x => idle")
	script(t, Titles, "wait 1s => starting", "title ◐ x => working")
	script(t, Titles, "report asked Bash => waiting: Bash")
}

func TestClaudeWithoutGlyphs(t *testing.T) {
	script(t, Titles,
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
	script(t, Reports,
		"wait 60s => starting", "report started => idle", "title π - work => idle", "title ◐ x => idle",
		"report prompted => working", "report asked Tea? => waiting: Tea?", `type "\x1b" => waiting: Tea?`, "report answered => working",
		"report finished => idle", "report asked Tea? => waiting: Tea?", "report answered => idle", "report answered => idle", "report asked Tea? => waiting: Tea?", "report answered => idle",
		"report prompted => working", "report finished => idle", "report started => idle",
	)
}

// The script of pi follows what 1.5.2 did in a PTY with pi-status's sidebar
// and rpiv-ask-user-question.
func TestPiProgramStatus(t *testing.T) {
	tea := base64.StdEncoding.EncodeToString([]byte("Tea?"))
	script(t, Programs,
		"status state=idle:app=pi => idle", "report started => idle",
		"report prompted => idle", "status state=working:app=pi => working", // the status decides, not the report
		"report finished => working", "status state=done:app=pi => idle",
		"status state=working:app=pi => working", "status state=idle:app=pi => idle", // Esc
		"status state=blocked:app=pi:kind=permission:msg="+tea+" => waiting: Tea?", `type "\x1b" => waiting: Tea?`, "title ◐ x => waiting: Tea?",
		"status state=idle:app=pi => idle",
		"status state=blocked:app=pi:kind=auth => waiting: auth", "status state=blocked => waiting", "status state=error:app=pi => idle",
	)
	// A question of rpiv-ask-user-question: the status goes on as working.
	script(t, Programs,
		"status state=working:app=pi => working", "report asked question => waiting: question", "status state=working:app=pi => waiting: question", "report answered => working",
		"report asked question => waiting: question", "report finished => working", "status state=done:app=pi => idle",
		"status state=working => working", "report asked question => waiting: question", "status state=blocked:msg="+tea+" => waiting: Tea?", "status state=working => waiting: question", "report started => working",
	)
	// With no status the reports decide, also after the status was removed.
	script(t, Programs, "report started => idle", "report prompted => working", "report finished => idle", "status state=working => working", "status state=clear => idle", "report prompted => working")
	// A status that is none says nothing.
	script(t, Programs, "wait 60s => starting", "status  => starting", "status ? => starting", "status state=paused => starting", "status app=pi => starting", "status state => starting", "status state=clear => starting", "status state=idle => idle")
	script(t, Programs, "status state=working => working", "status ? => working", "status state=paused => working")
	for _, source := range []Source{Titles, Reports} {
		script(t, source, "report started => idle", "status state=working => idle")
	}
}

func TestProgramMessage(t *testing.T) {
	for text, want := range map[string]string{
		"Tea?": "Tea?", "чај? ☕": "чај? ☕", "a:b=c": "a:b=c",
		"two\nlines": "permission", "\x1b[31mred": "permission", "\xff": "permission", "": "permission", " ": "permission", "\u0085": "permission",
		strings.Repeat("ж", 300): strings.Repeat("ж", 199) + "…", strings.Repeat("ж", 200): strings.Repeat("ж", 200),
	} {
		tr := NewTracker(Programs, nil)
		tr.Program("state=blocked:kind=permission:msg=" + base64.StdEncoding.EncodeToString([]byte(text)))
		if got := tr.Status(); got.State != Waiting || got.Detail != want {
			t.Errorf("%q: %+v, want %q", text, got, want)
		}
	}
	for _, text := range []string{"state=blocked:kind=permission:msg=%%", "state=blocked:kind=permission:msg=VGVh%%%%", "msg=VGVh:state=blocked:kind=permission:msg=%%", "state=blocked:kind=permission:future=1"} {
		tr := NewTracker(Programs, nil)
		tr.Program(text)
		if got := tr.Status(); got.State != Waiting || got.Detail != "permission" {
			t.Errorf("%q: %+v", text, got)
		}
	}
	for _, kind := range []string{"a b", "\x1b", strings.Repeat("a", 33)} {
		tr := NewTracker(Programs, nil)
		tr.Program("state=blocked:kind=" + kind)
		if got := tr.Status(); got.State != Waiting || got.Detail != "" {
			t.Errorf("kind %q: %+v", kind, got)
		}
	}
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

// TestTrackerTellsChanges: the callback fires for each change of the status,
// and not for what leaves it as it is.
func TestTrackerTellsChanges(t *testing.T) {
	changes := 0
	tr := NewTracker(Titles, func() { changes++ })
	for _, step := range []struct {
		name string
		do   func()
		want int
	}{
		{"a prompt", func() { tr.Report(Report{Event: Prompted}) }, 1},
		{"the spinner, working already", func() { tr.Title("◐ x") }, 0},
		{"the spinner's next frame", func() { tr.Title("◑ x") }, 0},
		{"still", func() { tr.Title("✳ x") }, 1},
		{"a question", func() { tr.Report(Report{Event: Asked, Detail: "Bash"}) }, 1},
		{"another question, another detail", func() { tr.Report(Report{Event: Asked, Detail: "Edit"}) }, 1},
		{"a letter", func() { tr.Input([]byte("a")) }, 0},
		{"Esc", func() { tr.Input([]byte("\x1b")) }, 1},
		{"a background task", func() { tr.Report(Report{Event: Finished, Background: 1}) }, 1},
		{"reading the status", func() { tr.Status() }, 0},
	} {
		changes = 0
		step.do()
		if changes != step.want {
			t.Errorf("%s: %d changes told, want %d", step.name, changes, step.want)
		}
	}
}

func TestLabel(t *testing.T) {
	for title, want := range map[string]string{
		"✳ Ajvar reply request": "Ajvar reply request",
		"◐ Working on it":       "Working on it",
		"✳":                     "",
		"π - booster":           "π - booster",
		"stevetosak: ~":         "stevetosak: ~",
		"":                      "",
	} {
		if got := Label(title); got != want {
			t.Errorf("Label(%q) = %q, want %q", title, got, want)
		}
	}
}

// TestActivity: Begun counts the turns and conversations begun, so a prompt
// typed shows also where the state stays idle (/clear); Last moves with each
// report, change of status and input, and not with a title that changes
// nothing.
func TestActivity(t *testing.T) {
	now := t0
	tr := newTracker(Titles, nil, func() time.Time { return now })
	step := func(what string, do func(), begun uint64, last time.Time) {
		t.Helper()
		now = now.Add(time.Second)
		do()
		if a := tr.Activity(); a.Begun != begun || !a.Last.Equal(last) {
			t.Fatalf("%s: begun %d, last %s; want %d, %s", what, a.Begun, a.Last, begun, last)
		}
	}
	step("a start", func() { tr.Report(Report{Event: Started}) }, 1, t0.Add(1*time.Second))
	step("an idle title", func() { tr.Title("✳ Claude Code") }, 1, t0.Add(1*time.Second))
	step("a turn", func() { tr.Report(Report{Event: Prompted}) }, 2, t0.Add(3*time.Second))
	step("the spinner", func() { tr.Title("◐ Claude Code") }, 2, t0.Add(4*time.Second)) // working now
	step("the end", func() { tr.Report(Report{Event: Finished}) }, 2, t0.Add(5*time.Second))
	step("the still title", func() { tr.Title("✳ Claude Code") }, 2, t0.Add(6*time.Second))
	step("a key", func() { tr.Input([]byte("a")) }, 2, t0.Add(7*time.Second))
	step("/clear", func() { tr.Report(Report{Event: Started}) }, 3, t0.Add(8*time.Second))
}

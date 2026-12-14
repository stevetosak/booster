package attention

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/results"
	"github.com/stevetosak/booster/internal/session"
)

// desktop records what was shown and withdrawn, as "+a" ("+a!" for an urgent
// one) and "-a".
type desktop struct{ log []string }

func (d *desktop) Show(n Notice) {
	mark := ""
	if n.Urgent {
		mark = "!"
	}
	d.log = append(d.log, "+"+nameOf(n.About)+mark)
}
func (d *desktop) Withdraw(about Subject) { d.log = append(d.log, "-"+nameOf(about)) }

// nameOf is "a" for the session a, "shop/a" for the results of the Agent shop
// that wait for it, and "shop/" for those that wait for its main session.
func nameOf(about Subject) string {
	if about.Agent != "" {
		return about.Agent + "/" + about.Session
	}
	return about.Session
}

// view is of sessions, "a:working", or "a:idle?Merge" for one whose last text
// asks "Merge", and of results: "1=shop/a" waits for the
// session a, "1=shop/" for a main session that does not live, "1=shop/a:main"
// for a live one, and with "!" at the end the Operator saw it.
func view(states ...string) feed.View {
	var v feed.View
	for _, s := range states {
		if id, waits, ok := strings.Cut(s, "="); ok {
			waits, seen := strings.CutSuffix(waits, "!")
			waits, main := strings.CutSuffix(waits, ":main")
			agent, session, _ := strings.Cut(waits, "/")
			v.Results = append(v.Results, results.Waiting{ID: id, Agent: agent, Session: session, Main: main || session == "", Text: "text " + id, Seen: seen})
			continue
		}
		id, state, _ := strings.Cut(s, ":")
		info := session.Info{ID: id, Kind: session.KindClaude, Dir: "/tmp"}
		if state, question, _ := strings.Cut(state, "?"); state != "shell" {
			info = withState(info, agentstate.Status{State: agentstate.State(state)}, question)
		}
		v.Sessions = append(v.Sessions, feed.Session{Info: info})
	}
	return v
}

func withState(s session.Info, status agentstate.Status, question string) session.Info {
	shown := agentstate.ShownOf(status, agentstate.Question{Text: question}, status.Background)
	s.Status, s.Shown = &status, &shown
	return s
}

// TestRules drives a watcher through steps; a step is "view a:working
// b:idle", "focus <window> <session>", "blur <window>" or "wait <duration>",
// then " => " and what the desktop was told, with "saw a" when the watcher
// said that the Operator saw the results that wait for a.
func TestRules(t *testing.T) {
	for name, steps := range map[string][]string{
		"a question, then the answer": {
			"view a:working => ", "view a:waiting => ", "wait 999ms => ", "wait 1ms => +a!", "wait 10s => ", "view a:working => -a", "wait 5s => ",
		},
		"the end of a turn": {
			"view a:working => ", "view a:idle => ", "wait 1s => +a", "view a:working => -a",
		},
		"Claude Code's title stops before its question": {
			"view a:working => ", "view a:idle => ", "wait 100ms => ", "view a:waiting => ", "wait 950ms => ", "wait 50ms => +a!",
		},
		"a state that passes": {
			"view a:working => ", "view a:waiting => ", "wait 500ms => ", "view a:working => ", "wait 5s => ",
		},
		"no turn ended": {
			"view a:starting => ", "view a:idle => ", "wait 5s => ", "view a:waiting => ", "wait 1s => +a!", "view a:idle => -a", "wait 5s => ",
		},
		"a question before the agent started": {
			"view a:starting => ", "view a:waiting => ", "wait 1s => +a!",
		},
		"an idle agent at the core's start": {
			"view a:idle => ", "wait 5s => ",
		},
		"a waiting agent at the core's start": {
			"view a:waiting => ", "wait 1s => +a!",
		},
		"the Operator looks at it": {
			"focus w a => ", "view a:working => ", "view a:waiting => ", "wait 5s => ", "blur w => ", "wait 5s => ",
		},
		"the Operator looks at another one": {
			"focus w b => ", "view a:working b:idle => ", "view a:waiting b:idle => ", "wait 1s => +a!",
		},
		"the Operator comes to it": {
			"view a:working => ", "view a:waiting => ", "wait 1s => +a!", "focus w a => -a", "blur w => ", "wait 5s => ", "view a:working => ",
		},
		"a session that comes back": {
			"view a:waiting => ", "wait 1s => +a!", "view => -a", "view a:waiting => ", "wait 1s => +a!",
		},
		"one agent after the other": {
			"view a:waiting => ", "wait 100ms => ", "view a:waiting b:waiting => ", "wait 100ms => ",
			"view a:waiting b:waiting c:waiting => ", "wait 100ms => ", "view a:waiting b:waiting c:waiting d:waiting => ", "wait 100ms => ",
			"view a:waiting b:waiting c:waiting d:waiting e:waiting => ", "wait 500ms => ", "wait 99ms => ",
			"wait 1ms => +a!", "wait 100ms => +b!", "wait 100ms => +c!", "wait 100ms => +d!", "wait 100ms => +e!",
		},
		"the Operator comes before it is told": {
			"view a:working => ", "view a:waiting => ", "focus w a => ", "blur w => ", "wait 5s => ",
		},
		"two windows": {
			"focus w a => ", "focus x b => ", "view a:working b:working => ", "view a:idle b:idle => ", "wait 1s => ",
			"blur w => ", "view a:working b:working => ", "view a:idle b:idle => ", "wait 1s => +a",
		},
		"the session ends": {
			"view a:working b:working => ", "view a:waiting b:working => ", "wait 1s => +a!", "view b:waiting => -a", "view => ", "wait 5s => ",
		},
		"a result for a main session": {
			"view m:idle 1=shop/m:main => ", "wait 1s => +shop/", "wait 5s => ", "focus w m => saw m -shop/", "view m:idle 1=shop/m:main! => ", "blur w => ", "wait 5s => ",
		},
		"a result for another session": {
			"view a:idle 1=shop/a => ", "wait 1s => +shop/a", "focus w b => ", "focus w a => saw a -shop/a", "wait 5s => ",
		},
		"a result for an Agent with no main session, which then starts": {
			"view 1=shop/ => ", "wait 1s => +shop/", "view m:starting 1=shop/m:main => ", "wait 5s => ", "focus w m => saw m -shop/",
		},
		"a second result": {
			"view a:idle 1=shop/a => ", "wait 1s => +shop/a", "view a:idle 1=shop/a 2=shop/a => ", "wait 1s => +shop/a", "view a:idle 1=shop/a 2=shop/a => ", "wait 5s => ",
			"focus w a => saw a -shop/a",
		},
		"a result after one that was seen": {
			"view a:idle 1=shop/a! 2=shop/a => ", "wait 1s => +shop/a",
		},
		"a result while the Operator looks at its session": {
			"focus w m => ", "view m:idle 1=shop/m:main => saw m", "view m:idle 1=shop/m:main => ", "view m:idle 1=shop/m:main! => ", "blur w => ", "wait 5s => ",
		},
		"the Operator comes to the session before its result is told": {
			"view m:idle 1=shop/m:main => ", "wait 500ms => ", "focus w m => saw m", "wait 5s => ",
		},
		"a view from before the Operator looked": {
			"view m:idle 1=shop/m:main => ", "wait 1s => +shop/", "focus w m => saw m -shop/", "blur w => ", "view m:idle 1=shop/m:main => ", "wait 5s => ", "view m:idle 1=shop/m:main! => ",
		},
		"the next prompt brings the result": {
			"view a:idle 1=shop/a => ", "wait 1s => +shop/a", "view a:working => -shop/a",
		},
		"the session that the result waits for ends": {
			"view a:idle 1=shop/a => ", "wait 1s => +shop/a", "view 1=shop/ => -shop/a", "wait 1s => +shop/",
		},
		"a session that the Operator saw the result in ends": {
			"focus w a => ", "view a:idle 1=shop/a => saw a", "view m:idle 1=shop/m:main => ", "wait 1s => +shop/",
		},
		"the Operator closes the session, and the window goes to the main one": {
			"focus w a => ", "view m:idle a:idle 1=shop/a => saw a", "view m:idle 1=shop/m:main => ", "wait 100ms => ", "focus w m => saw m", "wait 5s => ",
		},
		"a result beside the question of the same session": {
			"view a:working => ", "view a:waiting 1=shop/a => ", "wait 500ms => ", "view a:waiting 1=shop/a 2=post/ => ", "view a:working 1=shop/a 2=post/ => ", "wait 500ms => +shop/a", "wait 500ms => +post/",
			"view a:waiting 1=shop/a 2=post/ => ", "wait 1s => +a!", "view a:working 1=shop/a 2=post/ => -a", "view a:idle 1=shop/a 2=post/ => ", "wait 1s => +a",
			"view a:idle 2=post/ => -shop/a", "focus w a => -a",
		},
		"a seen result at the core's start": {
			"view m:idle 1=shop/m:main! => ", "wait 5s => ",
		},
		"an unseen result at the core's start": {
			"view m:starting 1=shop/m:main => ", "wait 1s => +shop/",
		},
		"a question in the last text": {
			"view a:working => ", "view a:idle?Merge => ", "wait 1s => +a!", "wait 5s => ", "view a:working => -a", "view a:idle => ", "wait 1s => +a",
		},
		"a question just after the title stops": {
			"view a:working => ", "view a:idle => ", "wait 50ms => ", "view a:idle?Merge => ", "wait 1s => +a!",
		},
		"a question just before the title stops": {
			"view a:working => ", "view a:working?Merge => ", "wait 50ms => ", "view a:idle?Merge => ", "wait 950ms => +a!",
		},
		"a look at a question, which stays open": {
			"view a:working => ", "view a:idle?Merge => ", "wait 1s => +a!", "focus w a => -a", "blur w => ", "wait 5s => ",
		},
		"a question that the Operator looks at as it comes": {
			"focus w a => ", "view a:working => ", "view a:idle?Merge => ", "wait 1s => ", "blur w => ", "wait 5s => ",
			"view a:working?Merge => ", "view a:idle?Merge => ", "wait 1s => +a",
		},
		"a turn that no answer began, with the question not seen yet": {
			"view a:working => ", "view a:idle?Merge => ", "wait 1s => +a!", "view a:working?Merge => ", "wait 5s => ", "view a:idle?Merge => ", "wait 5s => ", "view a:working => -a",
		},
		"a turn that no answer began, with the question seen": {
			"view a:working => ", "view a:idle?Merge => ", "wait 1s => +a!", "focus w a => -a", "blur w => ", "view a:working?Merge => ", "view a:idle?Merge => ", "wait 1s => +a",
		},
		"a second question": {
			"view a:working => ", "view a:idle?Merge => ", "wait 1s => +a!", "view a:working?Merge => ", "view a:idle?Start => -a", "wait 1s => +a!",
		},
		"a question that needs no answer": {
			"view a:working => ", "view a:idle?Merge => ", "wait 1s => +a!", "view a:idle => -a", "wait 5s => ",
		},
		"a permission while a question is open": {
			"view a:working => ", "view a:idle?Merge => ", "wait 1s => +a!", "view a:working?Merge => ", "view a:waiting?Merge => -a", "wait 1s => +a!",
			"view a:working?Merge => -a", "wait 5s => ", "view a:idle?Merge => ", "wait 1s => +a",
		},
		"a question from before a restart of the core, and a new one": {
			"view a:starting?Merge => ", "wait 5s => ", "view a:idle?Merge => ", "wait 5s => ", "view a:idle?Start => ", "wait 1s => +a!",
		},
		"a shell": {
			"view a:shell => ", "wait 5s => ",
		},
	} {
		t.Run(name, func(t *testing.T) {
			now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
			d := &desktop{}
			w := newWatcher(d, func(id string) { d.log = append(d.log, "saw "+id) }, func() time.Time { return now })
			for i, step := range steps {
				d.log = nil
				do, want, _ := strings.Cut(step, "=>")
				f := strings.Fields(do)
				switch f[0] {
				case "view":
					w.update(view(f[1:]...))
				case "focus":
					w.Focus(f[1], f[2])
				case "blur":
					w.Focus(f[1], "")
				case "wait":
					d, err := time.ParseDuration(f[1])
					if err != nil {
						t.Fatal(err)
					}
					now = now.Add(d)
				}
				wait, more := w.tell()
				next := 2 * Settle
				for _, p := range w.pending {
					next = min(next, p.due.Sub(now))
				}
				if more != (len(w.pending) > 0) || more && wait != next {
					t.Errorf("step %d, %s: the next look in %v, %v, want %v", i+1, do, wait, more, next)
				}
				if got := strings.Join(d.log, " "); got != strings.TrimSpace(want) {
					t.Fatalf("step %d, %s: told %q, want %q", i+1, do, got, strings.TrimSpace(want))
				}
			}
		})
	}
}

func TestNotices(t *testing.T) {
	for _, c := range []struct {
		s        session.Info
		project  string
		status   agentstate.Status
		question string
		want     Notice
	}{
		{session.Info{ID: "1", Kind: session.KindClaude, Title: "Fix it", Dir: "/p/app"}, "app", agentstate.Status{State: agentstate.Waiting, Detail: "Bash"}, "",
			Notice{Subject{Session: "1"}, "app · Fix it", "Claude Code waits: Bash", true}},
		{session.Info{ID: "2", Kind: session.KindPi, Name: "mine", Title: "π", Dir: "/home/me/Downloads"}, "", agentstate.Status{State: agentstate.Waiting}, "",
			Notice{Subject{Session: "2"}, "Downloads · mine", "pi waits", true}},
		{session.Info{ID: "3", Kind: session.KindClaude, Dir: "/p/app"}, "app", agentstate.Status{State: agentstate.Idle, Background: 2}, "",
			Notice{Subject{Session: "3"}, "app", "Claude Code ended its turn, 2 in the background", false}},
		{session.Info{ID: "4", Kind: session.KindPi, Dir: "/p/app"}, "app", agentstate.Status{State: agentstate.Idle}, "",
			Notice{Subject{Session: "4"}, "app", "pi ended its turn", false}},
		{session.Info{ID: "5", Kind: session.KindClaude, Dir: "/p/app"}, "app", agentstate.Status{State: agentstate.Idle, Background: 1}, "Shall I merge it?",
			Notice{Subject{Session: "5"}, "app", "Claude Code asks: Shall I merge it?", true}},
	} {
		if got := noticeOf(feed.Session{Info: withState(c.s, c.status, c.question), Project: c.project}, c.want.Urgent); !reflect.DeepEqual(got, c.want) {
			t.Errorf("got %+v, want %+v", got, c.want)
		}
	}
}

func TestNotDelivered(t *testing.T) {
	for _, c := range []struct {
		s    session.Info
		want Notice
	}{
		{session.Info{ID: "1", Kind: session.KindClaude, Title: "Fix it", Dir: "/p/app", Waiting: &session.Waiting{Count: 1, First: "look at the log"}},
			Notice{Subject{}, "Fix it", "Claude Code ended; a prompt was not delivered: look at the log", true}},
		{session.Info{ID: "2", Kind: session.KindPi, Dir: "/p/app", Waiting: &session.Waiting{Count: 3, First: "one"}},
			Notice{Subject{}, "app", "pi ended; 3 prompts were not delivered, the first: one", true}},
	} {
		if got := NotDelivered(c.s); got != c.want {
			t.Errorf("got %+v, want %+v", got, c.want)
		}
	}
}

func TestResultsNotice(t *testing.T) {
	sessions := []feed.Session{{Info: session.Info{ID: "a", Name: "the shop's orders", Dir: "/p/app"}, Project: "app"}}
	one := results.Waiting{Agent: "shop", Text: "Task fix-cart closed"}
	for _, c := range []struct {
		about   Subject
		waiting []results.Waiting
		want    Notice
	}{
		{Subject{Agent: "shop"}, []results.Waiting{one},
			Notice{Subject{Agent: "shop"}, "shop · main session", "A result waits: Task fix-cart closed", false}},
		{Subject{Session: "a", Agent: "shop"}, []results.Waiting{one, {Agent: "shop", Text: "Task add-tax closed"}},
			Notice{Subject{Session: "a", Agent: "shop"}, "app · the shop's orders", "2 results wait, the last: Task add-tax closed", false}},
	} {
		if got := resultsNotice(c.about, c.waiting, sessions); got != c.want {
			t.Errorf("got %+v, want %+v", got, c.want)
		}
	}
}

// chanDesktop hands what it is told to the test.
type chanDesktop chan string

func (d chanDesktop) Show(n Notice)          { d <- "+" + nameOf(n.About) }
func (d chanDesktop) Withdraw(about Subject) { d <- "-" + nameOf(about) }

// TestRun: the watcher tells what is due by itself.
func TestRun(t *testing.T) {
	d := make(chanDesktop, 4)
	w := New(d, func(string) {})
	views := make(chan feed.View)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); w.Run(ctx, views) }()
	views <- view("a:working")
	views <- view("a:waiting")
	expect := func(want string) {
		t.Helper()
		select {
		case got := <-d:
			if got != want {
				t.Fatalf("told %q, want %q", got, want)
			}
		case <-time.After(Settle + 4*time.Second):
			t.Fatalf("%q was not told", want)
		}
	}
	expect("+a")
	w.Focus("w", "a")
	expect("-a")
	cancel()
	<-done
}

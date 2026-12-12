package attention

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/session"
)

// desktop records what was shown and withdrawn, as "+a! title | body" ("!" for
// an urgent one) and "-a".
type desktop struct{ log []string }

func (d *desktop) Show(n Notice) {
	mark := ""
	if n.Urgent {
		mark = "!"
	}
	d.log = append(d.log, "+"+n.Session+mark)
}
func (d *desktop) Withdraw(id string) { d.log = append(d.log, "-"+id) }

func view(states ...string) feed.View {
	var v feed.View
	for _, s := range states {
		id, state, _ := strings.Cut(s, ":")
		info := session.Info{ID: id, Kind: session.KindClaude, Dir: "/tmp"}
		if state != "shell" {
			info.Status = &agentstate.Status{State: agentstate.State(state)}
		}
		v.Sessions = append(v.Sessions, feed.Session{Info: info})
	}
	return v
}

// TestRules drives a watcher through steps; a step is "view a:working
// b:idle", "focus <window> <session>", "blur <window>" or "wait <duration>",
// then " => " and what the desktop was told.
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
		"a shell": {
			"view a:shell => ", "wait 5s => ",
		},
	} {
		t.Run(name, func(t *testing.T) {
			now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
			d := &desktop{}
			w := newWatcher(d, func() time.Time { return now })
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
	status := func(s agentstate.State, detail string, background int) *agentstate.Status {
		return &agentstate.Status{State: s, Detail: detail, Background: background}
	}
	for _, c := range []struct {
		s    feed.Session
		want Notice
	}{
		{feed.Session{Info: session.Info{ID: "1", Kind: session.KindClaude, Title: "Fix it", Dir: "/p/app", Status: status(agentstate.Waiting, "Bash", 0)}, Project: "app"},
			Notice{"1", "app · Fix it", "Claude Code waits: Bash", true}},
		{feed.Session{Info: session.Info{ID: "2", Kind: session.KindPi, Name: "mine", Title: "π", Dir: "/home/me/Downloads", Status: status(agentstate.Waiting, "", 0)}},
			Notice{"2", "Downloads · mine", "pi waits", true}},
		{feed.Session{Info: session.Info{ID: "3", Kind: session.KindClaude, Dir: "/p/app", Status: status(agentstate.Idle, "", 2)}, Project: "app"},
			Notice{"3", "app", "Claude Code ended its turn, 2 in the background", false}},
		{feed.Session{Info: session.Info{ID: "4", Kind: session.KindPi, Dir: "/p/app", Status: status(agentstate.Idle, "", 0)}, Project: "app"},
			Notice{"4", "app", "pi ended its turn", false}},
	} {
		if got := noticeOf(c.s); !reflect.DeepEqual(got, c.want) {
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
			Notice{"", "Fix it", "Claude Code ended; a prompt was not delivered: look at the log", true}},
		{session.Info{ID: "2", Kind: session.KindPi, Dir: "/p/app", Waiting: &session.Waiting{Count: 3, First: "one"}},
			Notice{"", "app", "pi ended; 3 prompts were not delivered, the first: one", true}},
	} {
		if got := NotDelivered(c.s); got != c.want {
			t.Errorf("got %+v, want %+v", got, c.want)
		}
	}
}

// chanDesktop hands what it is told to the test.
type chanDesktop chan string

func (d chanDesktop) Show(n Notice)      { d <- "+" + n.Session }
func (d chanDesktop) Withdraw(id string) { d <- "-" + id }

// TestRun: the watcher tells what is due by itself.
func TestRun(t *testing.T) {
	d := make(chanDesktop, 4)
	w := New(d)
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

package activity

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

// shop is a session of the Agent shop.
func shop(id, role, startedBy string) session.Info {
	return session.Info{ID: id, Kind: session.KindClaude, KalfaAgent: "shop", KalfaRole: role, StartedBy: startedBy}
}

// finished is s once its work is done.
func finished(s session.Info) session.Info {
	s.Finished = &session.Finish{Task: "task-" + s.ID, Text: "merged"}
	return s
}

// rows are the rows that stay, as "row→the session that got its result".
func rows(l *Log, live ...session.Info) (out string) {
	for _, r := range l.Finished(live) {
		out += r.ID + "→" + r.For + " "
	}
	return out
}

func check(t *testing.T, what, got, want string) {
	t.Helper()
	if got != want {
		t.Errorf("%s: %q, want %q", what, got, want)
	}
}

var (
	shopMain         = shop("m", kalfa.RoleMain, "")
	shopYours        = shop("y", "", "")
	shopOrchestrator = shop("o", kalfa.RoleOrchestrator, "m")
	shopRequest      = shop("q", kalfa.RoleRequest, "")
)

// later moves the log's clock on.
func later(l *Log, d time.Duration) {
	now := l.Now().Add(d)
	l.Now = func() time.Time { return now }
}

func TestARowStaysUntilTheOperatorSawTheResult(t *testing.T) {
	changes := 0
	l := open(t, filepath.Join(t.TempDir(), "activity.json"))
	l.OnChange = func() { changes++ }
	live := []session.Info{shopMain, shopYours, shopOrchestrator}
	l.Ended(shop("closed", kalfa.RoleWorker, "m")) // not finished: no row
	if changes != 0 {
		t.Errorf("a session that only ended told %d changes", changes)
	}
	l.Ended(finished(shop("w", kalfa.RoleWorker, "m")))
	l.Ended(finished(shop("w2", kalfa.RoleWorker, "y")))
	l.Ended(finished(shop("w3", kalfa.RoleWorker, "o")))
	check(t, "at the end", rows(l, live...), "w→m w2→y w3→o ")
	if r := l.Finished(live)[0]; !r.Ended.Equal(noon) || *r.Finished != (session.Finish{Task: "task-w", Text: "merged"}) {
		t.Errorf("the row: %+v", r)
	}

	l.Looked("m", live)
	check(t, "a window that moved on by itself", rows(l, live...), "w→m w2→y w3→o ")
	later(l, time.Minute)
	l.Looked("w9", live)
	l.Looked("gone", live)
	check(t, "another session", rows(l, live...), "w→m w2→y w3→o ")
	busy := shopMain
	busy.Waiting = &session.Waiting{Count: 1}
	l.Looked("m", []session.Info{busy, shopYours, shopOrchestrator})
	check(t, "before the result came in", rows(l, live...), "w→m w2→y w3→o ")
	changes = 0
	l.Looked("m", live)
	check(t, "the session that got it", rows(l, live...), "w2→y w3→o ")
	l.Looked("m", live)
	if changes != 1 {
		t.Errorf("%d changes were told, want 1", changes)
	}
	l.Looked("o", live)
	check(t, "the orchestrator that got it", rows(l, live...), "w2→y ")
	l.TakeAway("w2")
	l.TakeAway("w2")
	check(t, "taken away by hand", rows(l, live...), "")
	if n := len(l.Sessions()); n != 4 {
		t.Errorf("the log has %d sessions, want 4", n)
	}
}

// TestWhoseRowsGoWithTheSessionThatGotTheResult: the Operator may never open a
// request session or an orchestrator, so its rows go when it ends. A session
// they talk to leaves its rows to the Agent's main session.
func TestWhoseRowsGoWithTheSessionThatGotTheResult(t *testing.T) {
	for _, c := range []struct {
		starter session.Info
		want    string
	}{
		{shopRequest, ""},
		{shopOrchestrator, ""},
		{finished(shopOrchestrator), "o→m "},
		{shopYours, "w→m "},
		{shop("m1", kalfa.RoleMain, ""), "w→m "},
	} {
		l := open(t, "")
		l.Ended(finished(shop("w", kalfa.RoleWorker, c.starter.ID)))
		l.Ended(c.starter)
		check(t, c.starter.KalfaRole+" "+c.starter.ID, rows(l, shopMain), c.want)
	}
}

func TestARowWaitsForAMainSession(t *testing.T) {
	l := open(t, "")
	l.Ended(finished(shop("w", kalfa.RoleWorker, "gone")))
	later(l, time.Minute)
	check(t, "no main session", rows(l, shopRequest), "w→ ")
	l.Looked("q", []session.Info{shopRequest})
	check(t, "another session of the Agent", rows(l, shopRequest), "w→ ")
	l.Looked("m", []session.Info{shopMain})
	check(t, "the next main session", rows(l, shopMain), "")
}

func TestARowOutlivesTheCoreButNotAWeek(t *testing.T) {
	path := filepath.Join(t.TempDir(), "activity.json")
	l := open(t, path)
	for _, id := range []string{"w", "seen"} {
		l.Ended(finished(shop(id, kalfa.RoleWorker, "m")))
	}
	l.TakeAway("seen")
	changes := 0
	l.OnChange = func() { changes++ }
	last := session.Brief{Task: "Draw the shop", Status: "All is drawn", At: noon} // its last words come after its end
	l.SetBrief("w", &last)
	l.SetBrief("none", &last)
	if changes != 1 {
		t.Errorf("%d changes told of one brief", changes)
	}
	l = open(t, path)
	check(t, "the next core", rows(l, shopMain), "w→m ")
	if got := l.Finished([]session.Info{shopMain})[0].Brief; got == nil || *got != last {
		t.Errorf("its row says %+v", got)
	}
	later(l, keepRow-time.Second)
	check(t, "in the week", rows(l, shopMain), "w→m ")
	later(l, time.Second)
	check(t, "after a week", rows(l, shopMain), "")
}

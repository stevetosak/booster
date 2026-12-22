package overview

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// told writes an event in short: its time or day, its kind, the session and
// what it says.
func told(e Event) string {
	when := e.Day
	if e.At != nil {
		when = e.At.Local().Format("02 15:04")
	}
	who := "-"
	if e.Session != nil {
		who = e.Session.ID
	}
	parts := []string{when, string(e.Kind), who}
	switch e.Kind {
	case EventStart:
		if e.By != nil {
			parts = append(parts, "by "+e.By.ID)
		}
		parts = append(parts, "in "+e.Place)
	case EventSection:
		parts = append(parts, e.Section)
	case EventThread:
		parts = append(parts, e.Thread.By+" "+e.Thread.Verb)
	}
	return strings.TrimSpace(strings.Join(parts, " "))
}

func (w *world) activity(t *testing.T, agent string) []string {
	t.Helper()
	tree := w.tree(t)
	events := tree.Activity
	for _, g := range tree.Agents {
		if g.Name == agent {
			events = g.Activity
		}
	}
	out := []string{}
	for _, e := range events {
		out = append(out, told(e))
	}
	return out
}

func expect(t *testing.T, got []string, want ...string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Errorf("the activity:\n got %s\nwant %s", strings.Join(got, "\n     "), strings.Join(want, "\n     "))
	}
}

func at(h, m int) *time.Time {
	v := time.Date(2026, 12, 1, h, m, 0, 0, time.Local)
	return &v
}

func TestStartsNameTheirStarterAlsoOfAnEndedSession(t *testing.T) {
	// They start at 12:00, 12:01 and so on.
	w := treeWorld(of("m", kalfa.RoleMain, ""), in(of("w", kalfa.RoleWorker, "m"), "/src/booster-feat"), session.Info{ID: "sh", Kind: session.KindShell, Dir: "/src/kalfa"}, session.Info{ID: "f", Dir: "/tmp/elsewhere"})
	w.now = noon.Add(time.Hour)
	w.src.Activity.Ended(session.Info{ID: "gone", Kind: session.KindClaude, Title: "The nudge's wording", Dir: "/src/kalfa", KalfaAgent: "kalfa", KalfaRole: kalfa.RoleWorker, StartedBy: "m", Started: *at(12, 30)})
	w.src.Activity.Ended(session.Info{ID: "old shell", Kind: session.KindShell, Dir: "/src/kalfa", Started: *at(12, 31)})
	expect(t, w.activity(t, "kalfa"), "01 12:30 start gone by m in kalfa", "01 12:01 start w by m in booster", "01 12:00 start m in kalfa")
	expect(t, w.activity(t, "infra"))
	expect(t, w.activity(t, "none"), "01 12:03 start f in elsewhere")
	if e := w.tree(t).Agents[1].Activity[0]; e.Session.Name != "The nudge's wording" || e.Session.Role != kalfa.RoleWorker || e.By.Role != kalfa.RoleMain || e.By.Agent != "kalfa" {
		t.Errorf("the start of the ended session: %+v by %+v", e.Session, e.By)
	}
}

// work is what kalfa says of booster's Tasks; the sessions are there from noon.
func (w *world) work(tasks ...kalfa.Task) {
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/booster": tasks}
}

func TestASessionThatCameBackStartedOnce(t *testing.T) {
	w := treeWorld(of("m", kalfa.RoleMain, ""), in(of("w", kalfa.RoleWorker, "m"), "/src/booster-feat"))
	w.now = noon.Add(time.Hour)
	before := w.activity(t, "booster")
	w.src.Activity.Ended(w.sessions[1])
	w.src.Activity.Ended(w.sessions[1])
	expect(t, w.activity(t, "booster"), before...)
}

func TestSectionsAndTheCloseOfATask(t *testing.T) {
	w := treeWorld(of("m", kalfa.RoleMain, ""), in(of("w", kalfa.RoleWorker, "m"), "/src/booster-feat"))
	w.now = noon.Add(8 * time.Hour)
	w.work(kalfa.Task{
		ID: "t", Goal: "The room\nand more", Branch: "feat", Status: kalfa.StatusClosed, Started: "2026-12-01", Closed: "2026-12-01", Starter: booster("m"),
		SectionTitles: []string{"One", "Two"}, SectionTimes: []*time.Time{at(12, 40), at(13, 10)}, ClosedAt: at(13, 20),
	})
	expect(t, w.activity(t, "kalfa"), "01 13:20 task w", "01 13:10 section w Two", "01 12:40 section w One", "01 12:01 start w by m in booster", "01 12:00 start m in kalfa")
	if e := w.tree(t).Agents[1].Activity[0]; e.Task != "The room" {
		t.Errorf("the goal %q", e.Task)
	}

	// An older kalfa says only the days: they come after the day's others.
	w = treeWorld(of("m", kalfa.RoleMain, ""), in(of("w", kalfa.RoleWorker, "m"), "/src/booster-feat"))
	w.now = noon.Add(8 * time.Hour)
	w.work(kalfa.Task{ID: "t", Branch: "feat", Status: kalfa.StatusClosed, Started: "2026-12-01", Closed: "2026-12-01", SectionTitles: []string{"One", "Two"}})
	expect(t, w.activity(t, "kalfa"), "01 12:01 start w by m in booster", "01 12:00 start m in kalfa", "2026-12-01 task w", "2026-12-01 section w Two", "2026-12-01 section w One")
}

func TestNoTimeIsMadeUp(t *testing.T) {
	day := func(d int) time.Time { return time.Date(2026, 11, d, 15, 0, 0, 0, time.Local) }
	moment := func(d int) *time.Time { v := day(d); return &v }
	titles := []string{"a", "b", "c"}
	for _, c := range []struct {
		name string
		task kalfa.Task
		want string // each Section's, then the close's
	}{
		{"one day", kalfa.Task{Status: "closed", Started: "2026-11-20", Closed: "2026-11-20"}, "20 20 20 20"},
		{"several days", kalfa.Task{Status: "closed", Started: "2026-11-20", Closed: "2026-11-22"}, "? ? ? 22"},
		{"open, written last on its first day", kalfa.Task{Status: "open", Started: "2026-11-20", Updated: day(20)}, "20 20 20 ?"},
		{"open, written later", kalfa.Task{Status: "open", Started: "2026-11-20", Updated: day(21)}, "? ? ? ?"},
		{"between known ones", kalfa.Task{Status: "closed", Started: "2026-11-20", Closed: "2026-11-23", SectionTimes: []*time.Time{moment(21), nil, moment(21)}}, "21+ 21 21+ 23"},
		{"after the last known one", kalfa.Task{Status: "closed", Started: "2026-11-20", Closed: "2026-11-22", ClosedAt: moment(22), SectionTimes: []*time.Time{nil, moment(22)}}, "? 22+ 22 22+"},
		{"more times than titles", kalfa.Task{Status: "open", Started: "2026-11-20", Updated: day(21), SectionTimes: []*time.Time{nil, nil, nil, moment(21)}}, "? ? ? ?"},
	} {
		c.task.SectionTitles = titles
		sections, closed := momentsOf(c.task)
		var got []string
		for _, m := range append(sections, closed) {
			s := "?"
			if m.day != "" {
				s = m.day[8:]
			}
			if m.at != nil {
				s += "+"
			}
			got = append(got, s)
		}
		if g := strings.Join(got, " "); g != c.want {
			t.Errorf("%s: %s, want %s", c.name, g, c.want)
		}
	}
}

func TestAnEventOpensTheSessionThatDidIt(t *testing.T) {
	section := func(task kalfa.Task, when *time.Time) kalfa.Task {
		task.ID, task.Branch, task.Status, task.Started, task.Updated = "t", "feat", kalfa.StatusOpen, "2026-12-01", noon
		task.SectionTitles, task.SectionTimes = []string{"One"}, []*time.Time{when}
		return task
	}
	there := func(id, role string) session.Info { return in(of(id, role, ""), "/src/booster-feat") }
	for _, c := range []struct {
		name     string
		sessions []session.Info
		ended    []session.Info
		task     kalfa.Task
		want     string
	}{
		{"a worker's Task is the worker's, not a later session's beside it", []session.Info{there("w", kalfa.RoleWorker), there("y", "")}, nil, section(kalfa.Task{Starter: booster("m")}, at(13, 0)), "w"},
		{"the last one that had started", []session.Info{there("a", ""), there("b", ""), {ID: "x", Dir: "/src/infra"}, there("late", "")}, nil, section(kalfa.Task{}, at(12, 2)), "b"},
		{"one that started after it did not do it", []session.Info{there("late", "")}, nil, section(kalfa.Task{}, at(11, 0)), "-"},
		{"a worker that ended keeps it, though another one works there now", []session.Info{{ID: "x", Dir: "/src/infra"}, there("w2", kalfa.RoleWorker)}, []session.Info{there("w", kalfa.RoleWorker)}, section(kalfa.Task{Thread: "r"}, at(12, 0)), "w"},
		{"no session in the checkout", []session.Info{{ID: "x", Dir: "/src/booster"}}, nil, section(kalfa.Task{}, at(12, 30)), "-"},
	} {
		t.Run(c.name, func(t *testing.T) {
			w := treeWorld(c.sessions...)
			w.now = noon.Add(time.Hour)
			for _, s := range c.ended {
				s.Kind, s.Started = session.KindClaude, noon.Add(-time.Hour)
				w.src.Activity.Ended(s)
			}
			w.work(c.task)
			for _, line := range w.activity(t, "kalfa") {
				if strings.Contains(line, " section ") {
					if want := " section " + c.want + " One"; !strings.HasSuffix(line, want) {
						t.Errorf("%q, want %q", line, want)
					}
					return
				}
			}
			t.Error("the Section is not there")
		})
	}
}

// TestAnOrchestratorsTaskIsTheWorkOfTheSessionItNames: kalfa names the last
// session that had it, so what came before that one, or at no known time, is of
// no session; and the orchestrator never did the work of the main branch's Task.
func TestAnOrchestratorsTaskIsTheWorkOfTheSessionItNames(t *testing.T) {
	// m starts at 12:00, o at 12:01, and gone ran from 11:00 to 11:30.
	tell := func(t *testing.T, tasks ...kalfa.Task) []string {
		w := treeWorld(of("m", kalfa.RoleMain, ""), of("o", kalfa.RoleOrchestrator, "m"))
		w.now = *at(11, 30)
		w.src.Activity.Ended(session.Info{ID: "gone", Kind: session.KindClaude, Dir: "/src/kalfa", KalfaAgent: "kalfa", KalfaRole: kalfa.RoleOrchestrator, StartedBy: "m", Started: *at(11, 0)})
		w.now = noon.Add(8 * time.Hour)
		w.kalfa.tasks = map[string][]kalfa.Task{"/src/kalfa": tasks}
		return slices.DeleteFunc(w.activity(t, "kalfa"), func(line string) bool { return strings.Contains(line, " start ") })
	}
	task := func(s *kalfa.HostSession, times ...*time.Time) kalfa.Task {
		return kalfa.Task{
			ID: "t", Goal: "The whole", Status: kalfa.StatusClosed, Started: "2026-12-01", Closed: "2026-12-01", Starter: booster("m"), Session: s,
			SectionTitles: []string{"One", "Two"}, SectionTimes: times, ClosedAt: at(13, 0),
		}
	}
	expect(t, tell(t, task(booster("o"), at(11, 10), at(12, 30))), "01 13:00 task o", "01 12:30 section o Two", "01 11:10 section - One")
	expect(t, tell(t, task(booster("o"), nil, at(12, 30))), "01 13:00 task o", "01 12:30 section o Two", "2026-12-01 section - One")
	// Another session may close the Task for the one that ended.
	expect(t, tell(t, task(booster("gone"), at(11, 10), at(11, 20))), "01 13:00 task -", "01 11:20 section gone Two", "01 11:10 section gone One")
	// An older kalfa, another host, and a session that no one remembers.
	for _, s := range []*kalfa.HostSession{nil, {Host: "herdr", ID: "o"}, booster("long ago")} {
		expect(t, tell(t, task(s, at(12, 20), at(12, 30))), "01 13:00 task -", "01 12:30 section - Two", "01 12:20 section - One")
	}
	// The last that started in the checkout is the orchestrator, but the branch is not its own.
	expect(t, tell(t, kalfa.Task{ID: "t", Branch: "main", Status: kalfa.StatusOpen, Started: "2026-12-01", Updated: noon, SectionTitles: []string{"One"}, SectionTimes: []*time.Time{at(12, 30)}}), "01 12:30 section m One")
}

// TestAWorkerWithNoBranchDidItsOwnTaskOnly: several share the main checkout, and
// none of them did the work of its branch's Task, also the last that started.
func TestAWorkerWithNoBranchDidItsOwnTaskOnly(t *testing.T) {
	w := treeWorld(of("m", kalfa.RoleMain, ""), of("w1", kalfa.RoleWorker, "m"), of("w2", kalfa.RoleWorker, "m"))
	w.now = noon.Add(8 * time.Hour)
	task := func(id, branch string, s *kalfa.HostSession, section string, when *time.Time) kalfa.Task {
		return kalfa.Task{ID: id, Branch: branch, Session: s, Status: kalfa.StatusOpen, Started: "2026-12-01", Updated: noon, SectionTitles: []string{section}, SectionTimes: []*time.Time{when}}
	}
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/kalfa": {
		task("look", "", booster("w1"), "Read", at(12, 30)), task("measure", "", booster("w2"), "Count", at(12, 40)), task("on-main", "main", nil, "Talk", at(12, 50)),
	}}
	got := slices.DeleteFunc(w.activity(t, "kalfa"), func(line string) bool { return strings.Contains(line, " start ") })
	expect(t, got, "01 12:50 section m Talk", "01 12:40 section w2 Count", "01 12:30 section w1 Read")
}

func TestTheMovesOfAThreadShowUnderBothAgents(t *testing.T) {
	w := treeWorld(of("m", kalfa.RoleMain, ""), of("q", kalfa.RoleRequest, ""), session.Info{ID: "i", Dir: "/src/infra", KalfaAgent: "infra", KalfaRole: kalfa.RoleMain})
	w.now = noon.Add(4 * time.Hour)
	r := thread("r-1", "infra", "kalfa", nil, nil, nil)
	r.Summary, r.Created = "raise the limit", *at(13, 0)
	r.Last.Verb, r.Last.By, r.Last.At = "request", "infra", *at(13, 0)
	w.kalfa.requests = []kalfa.Request{r}
	w.tree(t)
	r = thread("r-1", "infra", "kalfa", booster("q"), nil, nil)
	r.Summary, r.Created, r.Status = "raise the limit", *at(13, 0), "taken"
	r.Last.Verb, r.Last.By, r.Last.At = "take", "kalfa", *at(13, 5)
	w.kalfa.requests = []kalfa.Request{r}
	w.now = w.now.Add(2 * MaxAge)
	w.tree(t)
	// kalfa then lists only its last move, and the thread is no live one.
	r.Status, r.Last.Verb, r.Last.By, r.Last.At = "done", "done", "infra", *at(14, 0)
	w.kalfa.requests = []kalfa.Request{r}
	w.now = w.now.Add(2 * MaxAge)
	if tree := w.tree(t); len(tree.Agents[1].Threads) != 0 {
		t.Errorf("a finished thread is in the tree: %+v", tree.Agents[1].Threads)
	}
	expect(t, w.activity(t, "kalfa"), "01 14:00 thread q infra done", "01 13:05 thread q kalfa take", "01 13:00 thread q infra request", "01 12:01 start q in kalfa", "01 12:00 start m in kalfa")
	expect(t, w.activity(t, "infra"), "01 14:00 thread i infra done", "01 13:05 thread i kalfa take", "01 13:00 thread i infra request", "01 12:02 start i in infra")
	if v := w.view(t, false); len(v.Agents.Threads) != 0 {
		t.Errorf("a finished thread is on the Overview: %+v", v.Agents.Threads)
	}
}

func TestTheActivityIsCutAndDropsTheOld(t *testing.T) {
	w := treeWorld(of("m", kalfa.RoleMain, ""))
	w.now = noon.Add(activity.Kept + time.Hour)
	expect(t, w.activity(t, "kalfa"))
	w = treeWorld()
	for i := range maxEvents + 1 {
		w.src.Activity.Ended(session.Info{ID: fmt.Sprint("s", i), Kind: session.KindPi, Dir: "/src/kalfa", Started: noon})
	}
	if n := len(w.activity(t, "kalfa")); n != maxEvents {
		t.Errorf("%d events, want %d", n, maxEvents)
	}
}

func TestTheActivityOfNoAgentIsCutForEachProjectAndNamesIt(t *testing.T) {
	w := newWorld(detail("app", project.Worktree{Dir: "/src/app"}), detail("lib", project.Worktree{Dir: "/src/lib"}))
	w.src.Activity.Ended(session.Info{ID: "a", Kind: session.KindPi, Dir: "/src/app", Started: noon.Add(-time.Hour)})
	w.src.Activity.Ended(session.Info{ID: "f", Kind: session.KindPi, Dir: "/tmp/draft", Started: noon.Add(-time.Hour)})
	for i := range maxEvents + 1 {
		w.src.Activity.Ended(session.Info{ID: fmt.Sprint("l", i), Kind: session.KindPi, Dir: "/src/lib", Started: noon})
	}
	got := map[string]int{}
	for _, e := range w.tree(t).Activity {
		got[e.Project]++
	}
	if want := map[string]int{"app": 1, "lib": maxEvents, "": 1}; !maps.Equal(got, want) {
		t.Errorf("events by Project %v, want %v", got, want)
	}
}

func TestTheActivityReadsKalfaNoMoreThanTheTree(t *testing.T) {
	w := treeWorld(of("m", kalfa.RoleMain, ""))
	w.tree(t)
	// Three runs for each of the three Projects, the personal items, the
	// registry and the threads.
	if n := w.kalfa.runs.Load(); n != 12 {
		t.Errorf("%d runs of kalfa, want 12", n)
	}
	w.tree(t)
	if n := w.kalfa.runs.Load(); n != 12 {
		t.Errorf("%d runs after a second read within MaxAge, want 12", n)
	}
}

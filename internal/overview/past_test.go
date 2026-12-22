package overview

import (
	"errors"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/past"
	"github.com/stevetosak/booster/internal/session"
)

// ago is a past session of the Agent kalfa that ran for an hour and ended some
// time ago.
func ago(id, role, startedBy string, ended time.Duration, set ...func(*past.Session)) past.Session {
	s := past.Of(of(id, role, startedBy), noon.Add(-ended))
	s.Kind, s.Started = session.KindClaude, s.Ended.Add(-time.Hour)
	for _, f := range set {
		f(&s)
	}
	return s
}

func inDir(dir string) func(*past.Session) { return func(s *past.Session) { s.Dir = dir } }

// pastWorld is treeWorld with past sessions.
func pastWorld(t *testing.T, live []session.Info, ended ...past.Session) *world {
	t.Helper()
	w := treeWorld(live...)
	w.src.Past = past.Open("")
	for _, s := range ended {
		w.src.Past.Add(s)
	}
	return w
}

// labels are the past sessions of a list by their names.
func labels(all []PastSession) string {
	var out []string
	for _, s := range all {
		out = append(out, s.Label)
	}
	return strings.Join(out, ", ")
}

func (w *world) past(t *testing.T, q PastQuery) PastList {
	t.Helper()
	if q.Limit == 0 {
		q.Limit = 100
	}
	v, err := w.Past(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func closed(id, branch, day string) kalfa.Task {
	return kalfa.Task{ID: id, Goal: "The goal of " + id, Branch: branch, Status: kalfa.StatusClosed, Started: day, Closed: day}
}

// TestAPastSessionHasItsTask: by what was kept at its end, and for a session
// from before that by what its folder and kalfa say of it, never by a guess.
func TestAPastSessionHasItsTask(t *testing.T) {
	const worker, request, main, orchestrator = kalfa.RoleWorker, kalfa.RoleRequest, kalfa.RoleMain, kalfa.RoleOrchestrator
	whole := closed("whole", "", "2026-11-30")
	whole.Session = booster("o")
	branchless := closed("look-round", "", "2026-11-30")
	branchless.Session = booster("wn")
	onMain := func(s *past.Session) { s.Place = past.Place{Project: "kalfa", Branch: "main"} }
	tasks := map[string][]kalfa.Task{
		"/src/infra":   {closed("feat-cart", "feat/cart", "2026-11-30")},
		"/src/kalfa":   {closed("others", "main", "2026-12-01"), branchless, whole, closed("kept", "fix/kept", "2026-11-30")},
		"/src/booster": {closed("feat-cart-2", "feat/cart", "2026-12-20"), closed("feat-cart", "feat/cart", "2026-11-30"), closed("cart-old", "feat/cart", "2026-11-01")},
	}
	for _, c := range []struct {
		name                          string
		s                             past.Session
		project, task, label, summary string
	}{
		{"a worker of a worktree that is gone", ago("w", worker, "m", time.Hour, inDir("/src/booster.worktrees/feat-cart")), "booster", "feat-cart", "Cart", ""},
		{"in a folder below it", ago("w", worker, "m", time.Hour, inDir("/src/booster.worktrees/feat-cart/frontend")), "booster", "feat-cart", "Cart", ""},
		{"a worker whose branch was kept", ago("w", worker, "m", time.Hour, inDir("/elsewhere"), func(s *past.Session) { s.Place = past.Place{Project: "booster", Branch: "feat/cart"} }), "booster", "feat-cart", "Cart", ""},
		{"a worker whose Task was kept", ago("w", worker, "m", time.Hour, inDir("/elsewhere"), func(s *past.Session) { s.Task = "feat-cart" }), "", "feat-cart", "Cart", ""},
		{"a Task that kalfa does not have", ago("w", worker, "m", time.Hour, inDir("/src/booster.worktrees/feat-shelf")), "booster", "", "feat-shelf", ""},
		{"a worker with no branch, whose Task names it", ago("wn", worker, "m", time.Hour, onMain), "kalfa", "look-round", "Look round", ""},
		{"another one in the main checkout, whose branch is not its own", ago("w", worker, "m", time.Hour, onMain), "kalfa", "", "kalfa", ""},
		{"a worktree of no Project", ago("w", worker, "m", time.Hour, inDir("/src/boosters.worktrees/feat-cart")), "", "", "feat-cart", ""},
		{"an orchestrator", ago("o", orchestrator, "m", time.Hour), "kalfa", "whole", "Whole", ""},
		{"another orchestrator", ago("o2", orchestrator, "m", time.Hour), "kalfa", "", "kalfa", ""},
		{"a request session", ago("q", request, "", time.Hour), "kalfa", "", "a thread", "a thread"},
		{"the Operator's own, by its title", ago("y", "", "", time.Hour, func(s *past.Session) { s.Title, s.Task = "A look around", "kept" }), "kalfa", "kept", "A look around", ""},
		{"a main session with a name", ago("m0", main, "", time.Hour, func(s *past.Session) { s.Name, s.Title = "Plans", "A look around" }), "kalfa", "", "Plans", ""},
		{"a main session by the work that it did last", ago("m0", main, "", time.Hour, func(s *past.Session) { s.WorkName, s.Title = "Lost mail", "A look around" }), "kalfa", "", "Lost mail", ""},
		{"a worker by its card", ago("w", worker, "m", time.Hour, inDir("/src/booster.worktrees/feat-cart"), func(s *past.Session) { s.WorkName = "Carts for all" }), "booster", "feat-cart", "Carts for all", ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			w := pastWorld(t, nil, c.s)
			w.kalfa.tasks = tasks
			r := thread("r", "infra", "kalfa", nil, nil, booster("q"))
			r.Status, r.Summary = "done", "a thread"
			w.kalfa.requests = []kalfa.Request{r}
			all := w.past(t, PastQuery{}).Sessions
			if len(all) != 1 {
				t.Fatalf("%d sessions, want 1", len(all))
			}
			s, task, summary := all[0], "", ""
			if s.Task != nil {
				task = s.Task.ID
			}
			if s.Thread != nil {
				summary = s.Thread.Summary
			}
			if s.Agent != "kalfa" || s.Project != c.project || task != c.task || s.Label != c.label || summary != c.summary {
				t.Errorf("Agent %q, Project %q, Task %q, label %q, thread %q; want kalfa, %q, %q, %q, %q", s.Agent, s.Project, task, s.Label, summary, c.project, c.task, c.label, c.summary)
			}
		})
	}
}

// TestTheListOfPastSessions: the last ended first, none that lives, no shell;
// the counts say what another Agent would have.
func TestTheListOfPastSessions(t *testing.T) {
	titled := func(title string) func(*past.Session) { return func(s *past.Session) { s.Title = title } }
	of := func(agent string) func(*past.Session) { return func(s *past.Session) { s.KalfaAgent = agent } }
	w := pastWorld(t, treeWorld(session.Info{ID: "again", Dir: "/src/kalfa", KalfaAgent: "kalfa", KalfaRole: kalfa.RoleMain}).sessions,
		ago("old", "", "", 400*24*time.Hour, titled("Cart, the first")),
		ago("a", "", "", 3*time.Hour, titled("The shelf")),
		ago("b", "", "", 2*time.Hour, titled("Paint the CART red"), of("infra")),
		ago("c", "", "", time.Hour, titled("A cart of an Agent that is gone"), of("wheels")),
		ago("d", "", "", time.Hour/2, titled("Cart in no repository"), of(""), inDir("/tmp/x")),
		ago("again", kalfa.RoleMain, "", time.Minute, titled("cart")),
		ago("sh", "", "", time.Minute, titled("cart"), func(s *past.Session) { s.Kind = session.KindShell }),
	)
	for _, c := range []struct {
		q     PastQuery
		want  string
		found int
	}{
		{PastQuery{}, "Cart in no repository, A cart of an Agent that is gone, Paint the CART red, The shelf, Cart, the first", 5},
		{PastQuery{Limit: 2}, "Cart in no repository, A cart of an Agent that is gone", 5},
		{PastQuery{Text: " cart "}, "Cart in no repository, A cart of an Agent that is gone, Paint the CART red, Cart, the first", 4},
		{PastQuery{Text: "red cart infra"}, "Paint the CART red", 1},
		{PastQuery{Text: "blue cart"}, "", 0},
		{PastQuery{Agent: "kalfa"}, "The shelf, Cart, the first", 2},
		{PastQuery{Agent: "kalfa", Text: "cart"}, "Cart, the first", 1},
		{PastQuery{Agent: NoAgent}, "Cart in no repository", 1},
	} {
		got := w.past(t, c.q)
		if s := labels(got.Sessions); s != c.want || got.Found != c.found {
			t.Errorf("%+v: %d, %q; want %d, %q", c.q, got.Found, s, c.found, c.want)
		}
	}
	if got, want := w.past(t, PastQuery{Text: "cart", Agent: "kalfa"}).Agents, []PastCount{{"infra", 1}, {"kalfa", 1}, {"wheels", 1}, {"", 1}}; !reflect.DeepEqual(got, want) {
		t.Errorf("the counts: %v, want %v", got, want)
	}
}

func TestOnePastSession(t *testing.T) {
	dir := t.TempDir()
	w := pastWorld(t, []session.Info{of("m", kalfa.RoleMain, "")},
		ago("w", kalfa.RoleWorker, "o", time.Hour, inDir("/src/booster.worktrees/feat-cart"), func(s *past.Session) { s.Agent = "c" }),
		ago("o", kalfa.RoleOrchestrator, "m", time.Hour, inDir(dir)),
		ago("y", "", "", time.Hour, func(s *past.Session) { s.Project, s.Task = "booster", "feat-cart" }),
		ago("sh", "", "", time.Hour, func(s *past.Session) { s.Kind = session.KindShell }),
	)
	task := closed("feat-cart", "feat/cart", "2026-11-30")
	task.DoneWhen = "The cart rolls."
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/booster": {task}}
	w.kalfa.closings = map[string][]kalfa.Part{"/src/booster feat-cart": {{Name: "Done", Text: "- wheels"}, {Name: "Done when", Text: "holds — it rolls"}}}
	one := func(id string) PastDetail {
		t.Helper()
		v, err := w.PastOne(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	if v := one("w"); v.DoneWhen != "The cart rolls." || v.Verdict != kalfa.Holds || v.Proof != "it rolls" || v.Done != "- wheels" || v.Fault != "" || !v.DirGone || !v.Conversation || v.Starter == nil || v.Starter.Role != kalfa.RoleOrchestrator {
		t.Errorf("the worker: %+v, its starter %+v", v, v.Starter)
	}
	if v := one("o"); v.Task != nil || v.Verdict != "" || v.DirGone || v.Conversation || v.Starter == nil || v.Starter.ID != "m" {
		t.Errorf("the orchestrator: %+v, its starter %+v", v, v.Starter)
	}
	// The Task of the checkout, which someone else closed.
	if v := one("y"); v.Task == nil || v.Verdict != "" || v.Done != "" {
		t.Errorf("the Operator's own: %+v", v)
	}
	for _, id := range []string{"sh", "none", "m"} {
		if _, err := w.PastOne(ctx, id); !errors.Is(err, session.ErrNoSession) {
			t.Errorf("%s: %v, want %v", id, err, session.ErrNoSession)
		}
	}
	w.kalfa.errs = map[string]error{"closing /src/booster feat-cart": os.ErrDeadlineExceeded}
	if v := one("w"); v.Task == nil || v.Fault == "" {
		t.Errorf("with a kalfa that fails: %+v", v)
	}
}

// TestSettlePast: what came of a past worker's Task is read once, and only after
// its close.
func TestSettlePast(t *testing.T) {
	w := pastWorld(t, nil,
		ago("w", kalfa.RoleWorker, "", time.Hour, inDir("/src/booster.worktrees/feat-cart")),
		ago("open", kalfa.RoleWorker, "", time.Hour, inDir("/src/booster.worktrees/feat-shelf")),
		ago("y", "", "", time.Hour, func(s *past.Session) { s.Project, s.Task = "booster", "feat-cart" }),
	)
	shelf := closed("feat-shelf", "feat/shelf", "2026-11-30")
	shelf.Status = kalfa.StatusOpen
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/booster": {closed("feat-cart", "feat/cart", "2026-11-30"), shelf}}
	w.kalfa.closings = map[string][]kalfa.Part{"/src/booster feat-cart": {{Name: "Done when", Text: "not met —\nno\nwheels"}}}
	w.SettlePast(ctx)
	runs := w.kalfa.runs.Load()
	w.SettlePast(ctx)
	if n := w.kalfa.runs.Load(); n != runs {
		t.Errorf("%d more runs of kalfa for what is known", n-runs)
	}
	for id, want := range map[string]string{"w": "not met no wheels", "open": " ", "y": " "} {
		if one, _ := w.src.Past.Find(id); string(one.Verdict)+" "+one.Result != want {
			t.Errorf("%s: %q %q, want %q", id, one.Verdict, one.Result, want)
		}
	}
}

// TestTheTreeHasTheRecentPastSessions: only when they are asked for, a few of
// each Agent, each under what started it while that stands, and none twice.
func TestTheTreeHasTheRecentPastSessions(t *testing.T) {
	const worker, request, main, orchestrator = kalfa.RoleWorker, kalfa.RoleRequest, kalfa.RoleMain, kalfa.RoleOrchestrator
	w := pastWorld(t, []session.Info{of("m", main, ""), of("o", orchestrator, "m"), of("q", request, ""), of("y", "", ""), of("row", worker, "m")},
		ago("too-old", worker, "m", recentFor),
		ago("sixth", worker, "m", 6*time.Hour),
		ago("of-y", worker, "y", 5*time.Hour),
		ago("of-q", worker, "q", 4*time.Hour),
		ago("of-o", worker, "o", 3*time.Hour),
		ago("alone", orchestrator, "gone", 2*time.Hour),
		ago("of-m", worker, "m", time.Hour),
		ago("own", "", "", time.Minute),
		ago("m0", main, "", time.Minute),
		ago("o", orchestrator, "m", time.Minute), // it runs again
	)
	w.kalfa.requests = []kalfa.Request{thread("r-1", "infra", "kalfa", nil, nil, booster("q"))}
	w.finish(t, "row", "t")
	w.src.Past.Add(ago("row", worker, "m", 0))

	if g := w.tree(t).Agents[1]; g.Past != nil {
		t.Errorf("not asked for: %+v", g.Past)
	}
	v, err := w.Tree(ctx, false, true)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, s := range v.Agents[1].Past.Sessions {
		got = append(got, s.ID+"<"+s.Under)
	}
	if want := "of-m<m alone< of-o<o of-q<r-1 of-y<y"; strings.Join(got, " ") != want {
		t.Errorf("got %q, want %q", strings.Join(got, " "), want)
	}
	if all := v.Agents[1].Past.All; all != 10 {
		t.Errorf("the Agent has %d in all, want 10", all)
	}
	if v.Agents[0].Past != nil {
		t.Errorf("an Agent with none: %+v", v.Agents[0].Past)
	}
}

// TestThePlaceOfASession is what is kept at its end, with no run of kalfa.
func TestThePlaceOfASession(t *testing.T) {
	w := treeWorld()
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/booster": {{ID: "feat", Branch: "feat", Status: kalfa.StatusOpen}}}
	w.view(t, false)
	settled := w.kalfa.runs.Load()
	for dir, want := range map[string]past.Place{
		"/src/booster-feat/frontend": {Project: "booster", Branch: "feat", Task: "feat"},
		"/src/booster":               {Project: "booster", Branch: "main"},
		"/tmp":                       {},
	} {
		if got := w.placeOf(in(of("w", kalfa.RoleWorker, "m"), dir)); got != want {
			t.Errorf("%s: %+v, want %+v", dir, got, want)
		}
	}
	if n := w.kalfa.runs.Load(); n != settled {
		t.Errorf("%d runs of kalfa", n-settled)
	}
}

// TestTheEndOfASessionIsKept: at once with what it says itself, then with where
// it worked and what came of it.
func TestTheEndOfASessionIsKept(t *testing.T) {
	w := pastWorld(t, nil)
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/booster": {closed("feat", "feat", "2026-11-30")}}
	w.kalfa.closings = map[string][]kalfa.Part{"/src/booster feat": {{Name: "Done when", Text: "holds — it rolls"}}}
	w.view(t, false)
	s := in(of("w", kalfa.RoleWorker, "m"), "/src/booster-feat")
	s.Agent = "c"
	w.Ended(s, noon)
	one, _ := w.src.Past.Find("w")
	if one.Agent != "c" || !one.Ended.Equal(noon) {
		t.Errorf("at once: %+v", one)
	}
	for until := time.Now().Add(5 * time.Second); one.Result == "" && time.Now().Before(until); time.Sleep(time.Millisecond) {
		one, _ = w.src.Past.Find("w")
	}
	if want := (past.Place{Project: "booster", Branch: "feat", Task: "feat"}); one.Place != want || one.Agent != "c" || one.Verdict != kalfa.Holds || one.Result != "it rolls" {
		t.Errorf("then: %+v", one)
	}
	s.ID, s.Finished = "w2", &session.Finish{Task: "another", Text: "merged"}
	w.Ended(s, noon)
	for until := time.Now().Add(5 * time.Second); one.ID != "w2" || one.Project == "" && time.Now().Before(until); time.Sleep(time.Millisecond) {
		one, _ = w.src.Past.Find("w2")
	}
	if one.Task != "another" || one.Result != "merged" || one.Branch != "feat" {
		t.Errorf("one that its close ended: %+v", one)
	}
}

func TestASecondEndKeepsThePlaceThatGitLostSince(t *testing.T) {
	w := pastWorld(t, nil)
	w.view(t, false)
	s := in(of("w", kalfa.RoleWorker, "m"), "/src/booster-feat")
	known := past.Place{Project: "booster", Branch: "feat", Task: "feat"}
	ends := func(at time.Time) {
		t.Helper()
		w.Ended(s, at)
		one, _ := w.src.Past.Find("w")
		if one.Project != known.Project || one.Branch != known.Branch {
			t.Errorf("at once: %+v", one)
		}
		for until := time.Now().Add(5 * time.Second); one.Place != known && time.Now().Before(until); time.Sleep(time.Millisecond) {
			one, _ = w.src.Past.Find("w")
		}
		if one.Place != known || !one.Ended.Equal(at) {
			t.Errorf("after the end at %v: %+v", at, one)
		}
	}
	w.src.Past.Add(past.Session{ID: "w", Kind: session.KindClaude, Dir: s.Dir, Ended: noon.Add(-time.Hour), Place: known})
	ends(noon)
	s.Dir = "/tmp/its checkout is gone"
	ends(noon.Add(time.Hour))
}

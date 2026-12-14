package overview

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

var (
	ctx  = context.Background()
	noon = time.Date(2026, 12, 1, 12, 0, 0, 0, time.Local)
)

// fakeKalfa answers from tables, by folder, and counts the runs.
type fakeKalfa struct {
	tasks    map[string][]kalfa.Task
	plans    map[string][]kalfa.Plan
	deferred map[string][]kalfa.Deferred // by folder and layer, "dir layer"
	problems map[string][]string
	agents   []kalfa.Agent
	requests []kalfa.Request
	closings map[string][]kalfa.Part // by folder and Task, "dir id"
	errs     map[string]error        // by what is read and the folder, "tasks dir"
	gate     chan struct{}           // when set, each run waits for it

	runs, now, most atomic.Int32

	mu  sync.Mutex
	ran []string // what each run read, in order
}

func (f *fakeKalfa) run(what, dir string) error {
	f.mu.Lock()
	f.ran = append(f.ran, what)
	f.mu.Unlock()
	f.runs.Add(1)
	n := f.now.Add(1)
	defer f.now.Add(-1)
	for m := f.most.Load(); n > m && !f.most.CompareAndSwap(m, n); m = f.most.Load() {
	}
	if f.gate != nil {
		<-f.gate
	}
	return f.errs[what+" "+dir]
}

func (f *fakeKalfa) Tasks(_ context.Context, dir string) ([]kalfa.Task, error) {
	return slices.Clone(f.tasks[dir]), f.run("tasks", dir)
}

func (f *fakeKalfa) Closing(_ context.Context, dir, id string) ([]kalfa.Part, error) {
	return f.closings[dir+" "+id], f.run("closing", dir+" "+id)
}

func (f *fakeKalfa) Plans(_ context.Context, dir string) ([]kalfa.Plan, []string, error) {
	return f.plans[dir], f.problems["plans "+dir], f.run("plans", dir)
}

func (f *fakeKalfa) Deferred(_ context.Context, dir string, layer kalfa.Layer) ([]kalfa.Deferred, []string, error) {
	key := dir + " " + string(layer)
	return f.deferred[key], f.problems["deferred "+key], f.run("deferred", key)
}

func (f *fakeKalfa) Agents(_ context.Context, dir string) ([]kalfa.Agent, []string, error) {
	return f.agents, f.problems["agents "+dir], f.run("agents", dir)
}

func (f *fakeKalfa) Requests(_ context.Context, dir string) ([]kalfa.Request, []string, error) {
	return f.requests, f.problems["requests "+dir], f.run("requests", dir)
}

func (f *fakeKalfa) Nudge(_ context.Context, dir string) (string, error) {
	return "", f.run("nudge", dir)
}

// runsOf counts the runs that read what.
func (f *fakeKalfa) runsOf(what string) (n int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, r := range f.ran {
		if r == what {
			n++
		}
	}
	return n
}

// world is an Overview over tables that a test changes.
type world struct {
	kalfa    *fakeKalfa
	projects []project.Detail
	sessions []session.Info
	now      time.Time
	*Overview
}

func newWorld(projects ...project.Detail) *world {
	w := &world{kalfa: &fakeKalfa{}, projects: projects, now: noon}
	w.Overview = New(Sources{
		Kalfa:    w.kalfa,
		Projects: func() (project.Overview, error) { return project.Overview{Projects: w.projects}, nil },
		Sessions: func() []session.Info { return w.sessions },
		Home:     "/home/op",
		Past:     &activity.Log{Now: func() time.Time { return w.now }},
	})
	w.Overview.now = func() time.Time { return w.now }
	return w
}

func (w *world) view(t *testing.T, force bool) View {
	t.Helper()
	v, err := w.View(ctx, force)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func detail(name string, worktrees ...project.Worktree) project.Detail {
	return project.Detail{Project: project.Project{Name: name, Dir: "/src/" + name}, Worktrees: worktrees}
}

func ids(tasks []Task) (out []string) {
	for _, t := range tasks {
		out = append(out, t.ID)
	}
	return out
}

func TestViewHoldsEveryProjectsWork(t *testing.T) {
	w := newWorld(detail("app"), detail("lib"))
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/app": {{ID: "a", Status: "open"}}, "/src/lib": {{ID: "l", Status: "open"}}}
	w.kalfa.plans = map[string][]kalfa.Plan{"/src/app": {{Path: "docs/plan.md", Status: "active"}}}
	w.kalfa.deferred = map[string][]kalfa.Deferred{"/src/lib project": {{ID: "later"}}, "/home/op personal": {{ID: "quiz"}}}
	w.kalfa.problems = map[string][]string{"plans /src/app": {"p.md: broken"}, "deferred /src/app project": {"x.md: broken"}, "deferred /home/op personal": {"y.md: broken"}}

	got := w.view(t, false)
	want := View{
		Projects: []Project{
			{Name: "app", Dir: "/src/app", Tasks: []Task{{Task: kalfa.Task{ID: "a", Status: "open"}}}, Plans: []kalfa.Plan{{Path: "docs/plan.md", Status: "active"}}, Finished: []FinishedPlan{}, Deferred: []kalfa.Deferred{}, Sessions: []Session{},
				Reading: Reading{ReadAt: noon, Problems: []string{"p.md: broken", "x.md: broken"}, Errors: []string{}}},
			{Name: "lib", Dir: "/src/lib", Tasks: []Task{{Task: kalfa.Task{ID: "l", Status: "open"}}}, Plans: []kalfa.Plan{}, Finished: []FinishedPlan{}, Deferred: []kalfa.Deferred{{ID: "later"}}, Sessions: []Session{},
				Reading: Reading{ReadAt: noon, Problems: []string{}, Errors: []string{}}},
		},
		Personal: Personal{Deferred: []kalfa.Deferred{{ID: "quiz"}}, Reading: Reading{ReadAt: noon, Problems: []string{"y.md: broken"}, Errors: []string{}}},
		Folders:  []Session{},
		Agents:   Agents{Agents: []Agent{}, Threads: []kalfa.Request{}, Reading: Reading{ReadAt: noon, Problems: []string{}, Errors: []string{}}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("View:\n got %+v\nwant %+v", got, want)
	}
	if n := w.kalfa.runs.Load(); n != 9 {
		t.Errorf("%d kalfa runs, want 9: three per Project, the personal layer once, the Agents and their threads once each", n)
	}
}

func TestAnEmptyOverviewHasNoNullInJSON(t *testing.T) {
	for _, w := range []*world{newWorld(), newWorld(detail("app"))} {
		b, err := json.Marshal(w.view(t, false))
		if err != nil || strings.Contains(string(b), "null") {
			t.Errorf("%s, %v", b, err)
		}
	}
}

func TestTasksShownAndTheirOrder(t *testing.T) {
	at := func(h int) time.Time { return noon.Add(time.Duration(h) * time.Hour) }
	w := newWorld(detail("app"))
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/app": {
		{ID: "closed-today", Status: "closed", Closed: "2026-12-01", Updated: at(-1)},
		{ID: "closed-at-the-limit", Status: "closed", Closed: "2026-11-17", Updated: at(-2)},
		{ID: "closed-long-ago", Status: "closed", Closed: "2026-11-16", Updated: at(9)},
		{ID: "open-old", Status: "open", Updated: at(-900)},
		{ID: "open-new-b", Status: "open", Updated: at(-3)},
		{ID: "open-new-a", Status: "open", Updated: at(-3)},
	}}
	want := []string{"open-new-a", "open-new-b", "open-old", "closed-today", "closed-at-the-limit"}
	if got := ids(w.view(t, false).Projects[0].Tasks); !slices.Equal(got, want) {
		t.Fatalf("got %q\nwant %q", got, want)
	}
}

func TestAFinishedPlanStaysWhileAClosedTaskOfItDoes(t *testing.T) {
	plan := func(path, status string) kalfa.Plan {
		return kalfa.Plan{Path: path, Title: "Title of " + path, Status: status, Progress: kalfa.Progress{Done: 2, Total: 2}}
	}
	w := newWorld(detail("app"))
	w.kalfa.plans = map[string][]kalfa.Plan{"/src/app": {
		plan("ended.md", "done"), plan("open.md", "active"), plan("ended-long-ago.md", "done"), plan("left.md", "abandoned"),
		plan("still-worked-on.md", "done"), plan("nearly.md", "proposed"),
	}}
	closed := func(id, plan, day string) kalfa.Task {
		return kalfa.Task{ID: id, Status: "closed", Closed: day, Plan: plan}
	}
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/app": {
		closed("a", "ended.md", "2026-11-30"), closed("b", "ended.md", "2026-11-29"), closed("c", "ended-long-ago.md", "2026-11-01"),
		closed("d", "left.md", "2026-11-30"), closed("e", "open.md", "2026-11-30"), {ID: "f", Status: "open", Plan: "still-worked-on.md"},
	}}
	app := w.view(t, false).Projects[0]
	if want := []FinishedPlan{{Path: "ended.md", Title: "Title of ended.md"}}; !slices.Equal(app.Finished, want) {
		t.Errorf("finished: %+v, want %+v", app.Finished, want)
	}
	if want := []kalfa.Plan{plan("open.md", "active"), plan("nearly.md", "proposed")}; !reflect.DeepEqual(app.Plans, want) {
		t.Errorf("open: %+v, want %+v", app.Plans, want)
	}

	// Once its last Task leaves the Overview, the Plan does too.
	w.now = noon.AddDate(0, 0, 14)
	if got := w.view(t, false).Projects[0].Finished; len(got) != 0 {
		t.Errorf("two weeks later: %+v", got)
	}
}

func TestAnOpenTaskNamesItsWorktreeAndSessions(t *testing.T) {
	w := newWorld(detail("app",
		project.Worktree{Dir: "/src/app", Branch: "main"},
		project.Worktree{Dir: "/src/app/.trees/nested", Branch: "feat/nested"},
		project.Worktree{Dir: "/src/app-feature", Branch: "feat/side"},
		project.Worktree{Dir: "/src/gone", Branch: "feat/gone", Prunable: true},
		project.Worktree{Dir: "/src/detached", Detached: true},
	))
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/app": {
		{ID: "1-main", Status: "open", Branch: "main"},
		{ID: "2-nested", Status: "open", Branch: "feat/nested"},
		{ID: "3-side", Status: "open", Branch: "feat/side"},
		{ID: "4-gone", Status: "open", Branch: "feat/gone"},
		{ID: "5-none", Status: "open", Branch: "feat/none"},
		{ID: "6-no-branch", Status: "open"},
		{ID: "7-closed", Status: "closed", Branch: "main", Closed: "2026-12-01"},
		{ID: "8-named", Status: "open", Session: booster("s-sub")},
		{ID: "9-ended", Status: "open", Session: booster("s-gone")},
	}}
	for id, dir := range map[string]string{"s-main": "/src/app", "s-sub": "/src/app/internal", "s-nested": "/src/app/.trees/nested/x", "s-side": "/src/app-feature", "s-else": "/src/app-other", "s-up": "/src"} {
		w.sessions = append(w.sessions, session.Info{ID: id, Dir: dir})
	}
	slices.SortFunc(w.sessions, func(a, b session.Info) int { return strings.Compare(a.ID, b.ID) })

	type where struct {
		worktree string
		sessions []string
	}
	want := map[string]where{
		"1-main":   {"/src/app", []string{"s-main", "s-sub"}},
		"2-nested": {"/src/app/.trees/nested", []string{"s-nested"}},
		"3-side":   {"/src/app-feature", []string{"s-side"}},
		"4-gone":   {}, "5-none": {}, "6-no-branch": {}, "7-closed": {},
		"8-named": {"", []string{"s-sub"}}, "9-ended": {},
	}
	for _, task := range w.view(t, false).Projects[0].Tasks {
		if got := (where{task.Worktree, task.Sessions}); !reflect.DeepEqual(got, want[task.ID]) {
			t.Errorf("%s: got %+v, want %+v", task.ID, got, want[task.ID])
		}
	}

	// The place is of this moment, also when the Tasks come from the cache.
	runs := w.kalfa.runs.Load()
	w.sessions = []session.Info{{ID: "s-new", Dir: "/src/app-feature"}}
	w.projects[0].Worktrees[0].Branch = "feat/none"
	got := w.view(t, false).Projects[0].Tasks
	if got[0].Worktree != "" || !slices.Equal(got[2].Sessions, []string{"s-new"}) || got[4].Worktree != "/src/app" {
		t.Errorf("after the sessions and worktrees changed: %+v", got)
	}
	if w.kalfa.runs.Load() != runs {
		t.Error("the join read kalfa again")
	}
}

func TestSessionsByPlace(t *testing.T) {
	waiting, shown := &agentstate.Status{State: agentstate.Waiting, Detail: "Bash"}, &agentstate.Shown{State: agentstate.Waiting, Detail: "Bash"}
	w := newWorld(
		detail("app", project.Worktree{Dir: "/src/app", Branch: "main"}, project.Worktree{Dir: "/src/app-side", Branch: "side"}),
		detail("lib", project.Worktree{Dir: "/src/app/vendor/lib", Branch: "main"}),
	)
	w.sessions = []session.Info{
		{ID: "side", Kind: session.KindPi, Dir: "/src/app-side"},
		{ID: "main", Kind: session.KindClaude, Dir: "/src/app", Status: waiting, Shown: shown},
		{ID: "lib", Kind: session.KindShell, Dir: "/src/app/vendor/lib"}, // another Project's worktree, inside app's
		{ID: "home", Kind: session.KindShell, Dir: "/home/op"},
	}
	v := w.view(t, false)
	want := [][]Session{
		{{ID: "main", Kind: session.KindClaude, Dir: "/src/app", Status: waiting, Shown: shown}, {ID: "side", Kind: session.KindPi, Dir: "/src/app-side"}},
		{{ID: "lib", Kind: session.KindShell, Dir: "/src/app/vendor/lib"}},
		{{ID: "home", Kind: session.KindShell, Dir: "/home/op"}},
	}
	if got := [][]Session{v.Projects[0].Sessions, v.Projects[1].Sessions, v.Folders}; !reflect.DeepEqual(got, want) {
		t.Errorf("got  %+v\nwant %+v", got, want)
	}
}

func TestASessionBehindASymbolicLink(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	dir, link := filepath.Join(root, "app"), filepath.Join(root, "link")
	if err := errors.Join(os.Mkdir(dir, 0o755), os.Symlink(dir, link)); err != nil {
		t.Fatal(err)
	}
	w := newWorld(project.Detail{Project: project.Project{Name: "app", Dir: dir}, Worktrees: []project.Worktree{{Dir: dir, Branch: "main"}}})
	w.kalfa.tasks = map[string][]kalfa.Task{dir: {{ID: "a", Status: "open", Branch: "main"}}}
	w.sessions = []session.Info{{ID: "s", Dir: link}}
	if got := w.view(t, false).Projects[0].Tasks[0].Sessions; !slices.Equal(got, []string{"s"}) {
		t.Errorf("sessions %q", got)
	}
}

func TestReadsAgainOnlyWhenOldOrForced(t *testing.T) {
	w := newWorld(detail("app"))
	runs := func(what string, want int32) {
		t.Helper()
		if n := w.kalfa.runs.Swap(0); n != want {
			t.Errorf("%s: %d kalfa runs, want %d", what, n, want)
		}
	}
	w.view(t, false)
	runs("the first view", 6)
	w.now = noon.Add(MaxAge)
	w.view(t, false)
	runs("at MaxAge", 0)
	w.now = noon.Add(MaxAge + time.Second)
	if got := w.view(t, false); !got.Projects[0].ReadAt.Equal(w.now) || !got.Personal.ReadAt.Equal(w.now) || !got.Agents.ReadAt.Equal(w.now) {
		t.Errorf("the view does not say when it was read: %+v", got)
	}
	runs("past MaxAge", 6)
	w.view(t, true)
	runs("forced", 6)
	w.projects = append(w.projects, detail("new"))
	w.view(t, false)
	runs("a new Project", 3)
	w.projects = w.projects[:1]
	w.view(t, false)
	w.projects = append(w.projects, detail("new"))
	runs("a Project off the list", 0)
	w.view(t, false)
	runs("a Project on the list again", 3)
}

func TestClientsShareARead(t *testing.T) {
	w := newWorld(detail("app"))
	w.kalfa.gate = make(chan struct{})
	var wg sync.WaitGroup
	for i := range 10 {
		wg.Go(func() { w.view(t, i%2 == 0) })
	}
	// The first client's reads wait at the gate; give the others time to ask.
	for w.kalfa.now.Load() < 4 {
		time.Sleep(time.Millisecond)
	}
	time.Sleep(50 * time.Millisecond)
	close(w.kalfa.gate)
	wg.Wait()
	if n := w.kalfa.runs.Load(); n != 6 {
		t.Errorf("%d kalfa runs for ten clients, want 6", n)
	}
}

func TestAtMostFourKalfaAtOnce(t *testing.T) {
	var details []project.Detail
	for _, n := range []string{"a", "b", "c", "d", "e", "f"} {
		details = append(details, detail(n))
	}
	w := newWorld(details...)
	w.kalfa.gate = make(chan struct{})
	done := make(chan struct{})
	go func() { defer close(done); w.view(t, false) }()
	time.Sleep(50 * time.Millisecond)
	close(w.kalfa.gate)
	<-done
	if runs, most := w.kalfa.runs.Load(), w.kalfa.most.Load(); runs != 21 || most != 4 {
		t.Errorf("%d runs, at most %d at once; want 21 and 4", runs, most)
	}
}

func TestAClientThatLeavesDoesNotEndTheRead(t *testing.T) {
	w := newWorld(detail("app"))
	w.kalfa.gate = make(chan struct{})
	gone, leave := context.WithCancel(ctx)
	go func() {
		for w.kalfa.now.Load() < 4 {
			time.Sleep(time.Millisecond)
		}
		leave()
	}()
	if _, err := w.View(gone, false); !errors.Is(err, context.Canceled) {
		t.Fatalf("View: %v", err)
	}
	close(w.kalfa.gate)
	w.view(t, false)
	if n := w.kalfa.runs.Load(); n != 6 {
		t.Errorf("%d kalfa runs, want 6: the next client takes the read that ran", n)
	}
}

func TestAFaultHidesNothingElse(t *testing.T) {
	w := newWorld(detail("app"), detail("lib"), project.Detail{Project: project.Project{Name: "gone", Dir: "/src/gone"}, Error: "git: no such folder"})
	w.kalfa.tasks = map[string][]kalfa.Task{"/src/lib": {{ID: "l", Status: "open"}}}
	w.kalfa.plans = map[string][]kalfa.Plan{"/src/app": {{Path: "docs/plan.md", Status: "proposed"}}}
	w.kalfa.errs = map[string]error{
		"tasks /src/app": errors.New("a record is broken"), "deferred /src/app project": errors.New("the plans Module is off"),
		"deferred /home/op personal": errors.New("no home"),
	}
	v := w.view(t, false)
	app, lib, gone := v.Projects[0], v.Projects[1], v.Projects[2]
	if !slices.Equal(app.Errors, []string{"a record is broken", "the plans Module is off"}) || len(app.Plans) != 1 {
		t.Errorf("app: %+v", app)
	}
	if len(lib.Errors) != 0 || !slices.Equal(ids(lib.Tasks), []string{"l"}) {
		t.Errorf("lib: %+v", lib)
	}
	if !slices.Equal(gone.Errors, []string{"git: no such folder"}) {
		t.Errorf("gone: %+v", gone)
	}
	if !slices.Equal(v.Personal.Errors, []string{"no home"}) {
		t.Errorf("personal: %+v", v.Personal)
	}
	if n := w.kalfa.runs.Load(); n != 9 {
		t.Errorf("%d kalfa runs, want 9: none in a checkout git cannot read", n)
	}

	w.src.Projects = func() (project.Overview, error) { return project.Overview{}, errors.New("projects.json is broken") }
	if _, err := w.View(ctx, false); err == nil || err.Error() != "projects.json is broken" {
		t.Errorf("View with a broken registry: %v", err)
	}
}

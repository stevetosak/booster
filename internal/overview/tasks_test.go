package overview

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// tasksWorld is an Overview of two Projects whose reads, when Changed asks for
// them, come at once; each end of one goes to the channel.
func tasksWorld(t *testing.T) (*world, chan struct{}) {
	t.Helper()
	w := newWorld(
		detail("app", project.Worktree{Dir: "/src/app", Branch: "main", Key: "o/app"}, project.Worktree{Dir: "/src/app-gate", Branch: "feat/gate", Key: "o/app"}),
		detail("lib", project.Worktree{Dir: "/src/lib", Branch: "main", Key: "o/lib"}),
	)
	w.kalfa.tasks = map[string][]kalfa.Task{}
	w.kalfa.errs = map[string]error{}
	w.kalfa.closings = map[string][]kalfa.Part{}
	w.settle, w.gap = time.Millisecond, time.Millisecond
	read := make(chan struct{}, 8)
	w.src.OnTasks = func() { read <- struct{}{} }
	return w, read
}

// changed asks for a read of a Project's Tasks and waits for its end.
func (w *world) changed(t *testing.T, name string, read <-chan struct{}) {
	t.Helper()
	w.Changed(name)
	select {
	case <-read:
	case <-time.After(5 * time.Second):
		t.Fatalf("no read of the Tasks of %s", name)
	}
}

func (w *world) joined() Tasks { return w.Tasks(w.sessions, w.projects) }

func agent(id, dir, role string, state agentstate.State, after int) session.Info {
	return session.Info{ID: id, Kind: session.KindClaude, Dir: dir, KalfaRole: role, Started: noon.Add(time.Duration(after) * time.Minute), Status: &agentstate.Status{State: state}, Shown: &agentstate.Shown{State: state}}
}

func TestChangedReadsTheTasksOfOneProject(t *testing.T) {
	w, read := tasksWorld(t)
	if _, err := w.joined().Find("app", "feat-gate"); err == nil || errors.Is(err, ErrNoTask) {
		t.Errorf("before the first read: %v, want that it was not read", err)
	}
	w.kalfa.tasks["/src/app"] = []kalfa.Task{{ID: "feat-gate", Status: "open", Branch: "feat/gate"}}
	w.changed(t, "APP", read)
	if got := w.kalfa.ran; !slices.Equal(got, []string{"tasks"}) {
		t.Errorf("the runs: %q, want the one list", got)
	}
	got, err := w.joined().Find("App", "feat-gate")
	if err != nil || got.Project != "app" || got.Checkout != "/src/app-gate" || got.Session != nil || got.Closing != nil {
		t.Errorf("Find: %+v, %v", got, err)
	}
	for _, c := range []struct{ project, id string }{{"app", "feat-none"}, {"gone", "feat-gate"}} {
		if _, err := w.joined().Find(c.project, c.id); !errors.Is(err, ErrNoTask) {
			t.Errorf("%+v: %v, want ErrNoTask", c, err)
		}
	}

	// The Overview takes the same read, and reads only the rest.
	w.view(t, false)
	if n := w.kalfa.runsOf("tasks"); n != 2 {
		t.Errorf("%d reads of Tasks, want app's and then lib's", n)
	}
}

// TestSignsThatComeTogetherMakeOneRead: and a sign that comes during a read
// makes another one after it, since the read may have begun before the change.
func TestSignsThatComeTogetherMakeOneRead(t *testing.T) {
	w, read := tasksWorld(t)
	w.settle = 20 * time.Millisecond
	w.kalfa.gate = make(chan struct{})
	for range 10 {
		w.Changed("app")
	}
	until(t, func() bool { return w.kalfa.runs.Load() == 1 })
	for range 10 {
		w.Changed("app")
	}
	time.Sleep(3 * w.settle)
	if n := w.kalfa.runs.Load(); n != 1 {
		t.Errorf("%d runs side by side for one Project", n)
	}
	close(w.kalfa.gate)
	<-read
	<-read
	if n := w.kalfa.runs.Load(); n != 2 {
		t.Errorf("%d runs, want 2", n)
	}
}

func TestReadsOfOneProjectKeepTheirDistance(t *testing.T) {
	w, read := tasksWorld(t)
	w.gap = 150 * time.Millisecond
	w.changed(t, "app", read)
	start := time.Now()
	w.changed(t, "app", read)
	if d := time.Since(start); d < 100*time.Millisecond {
		t.Errorf("the second read came after %v", d)
	}
}

func until(t *testing.T, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); !ok(); time.Sleep(time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("it did not come")
		}
	}
}

// TestALinkedTaskIsReadOnceItIsClosed: how it was closed comes with the list
// that says so, is read once, and again where kalfa failed.
func TestALinkedTaskIsReadOnceItIsClosed(t *testing.T) {
	w, read := tasksWorld(t)
	linked := []string{"feat-gate", "feat-open", "feat-old"}
	w.src.Linked = func(project string) []string {
		if project != "app" {
			return nil
		}
		return linked
	}
	w.kalfa.tasks["/src/app"] = []kalfa.Task{
		{ID: "feat-gate", Status: "closed", Closed: "2026-12-01", Branch: "feat/gate"},
		{ID: "feat-old", Status: "closed", Closed: "2026-03-01"},
		{ID: "feat-open", Status: "open"},
		{ID: "feat-other", Status: "closed", Closed: "2026-12-01"},
	}
	w.kalfa.closings["/src/app feat-gate"] = []kalfa.Part{{Name: kalfa.PartDoneWhen, Text: "holds — PR #4"}}
	w.kalfa.errs["closing /src/app feat-old"] = errors.New("the record is broken")
	w.changed(t, "app", read)

	got, err := w.joined().Find("app", "feat-gate")
	if err != nil || got.Closing == nil || got.Closing.Text(kalfa.PartDoneWhen) != "holds — PR #4" || got.Closing.Text(kalfa.PartDone) != "" {
		t.Fatalf("a closed Task: %+v, %v", got, err)
	}
	if old, err := w.joined().Find("app", "feat-old"); err != nil || old.Closing == nil || !strings.Contains(old.Closing.Err, "broken") {
		t.Errorf("one that the Overview shows no more, and that kalfa cannot read: %+v, %v", old, err)
	}
	for _, id := range []string{"feat-open", "feat-other"} {
		if got, err := w.joined().Find("app", id); err != nil || got.Closing != nil {
			t.Errorf("%s: %+v, %v", id, got, err)
		}
	}
	if n := w.kalfa.runsOf("closing"); n != 2 {
		t.Errorf("%d closes read, want the 2 that are linked and closed", n)
	}

	delete(w.kalfa.errs, "closing /src/app feat-old")
	w.changed(t, "app", read)
	w.changed(t, "app", read)
	if n := w.kalfa.runsOf("closing"); n != 3 {
		t.Errorf("%d closes read, want one more, for the one that failed", n)
	}
	w.kalfa.tasks["/src/app"][0].Closed = "2026-12-02"
	w.changed(t, "app", read)
	if n := w.kalfa.runsOf("closing"); n != 4 {
		t.Errorf("%d closes read, want one more, for the Task that was closed again", n)
	}
	linked = nil
	w.changed(t, "app", read)
	if got, _ := w.joined().Find("app", "feat-gate"); got.Closing != nil {
		t.Errorf("a close that no card waits for is kept: %+v", got)
	}
}

func TestAFailedReadTakesNoTaskAway(t *testing.T) {
	w, read := tasksWorld(t)
	w.kalfa.errs["tasks /src/app"] = errors.New("kalfa is away")
	w.changed(t, "app", read)
	if _, err := w.joined().Find("app", "feat-gate"); err == nil || errors.Is(err, ErrNoTask) || !strings.Contains(err.Error(), "kalfa is away") {
		t.Errorf("no good read yet: %v", err)
	}
	delete(w.kalfa.errs, "tasks /src/app")
	w.kalfa.tasks["/src/app"] = []kalfa.Task{{ID: "feat-gate", Status: "open"}}
	w.changed(t, "app", read)
	w.kalfa.errs["tasks /src/app"] = errors.New("kalfa is away")
	w.changed(t, "app", read)
	if got, err := w.joined().Find("app", "feat-gate"); err != nil || got.Fault != "kalfa is away" {
		t.Errorf("after a good one: %+v, %v", got, err)
	}
}

// TestALaterReadStays: the results of a list are read after it, so the list of an
// earlier read can be ready after a later one.
func TestALaterReadStays(t *testing.T) {
	w, _ := tasksWorld(t)
	r := w.readsOf("/src/app")
	list := func(id string, at time.Time) taskList {
		return taskList{all: []kalfa.Task{{ID: id}}, Reading: Reading{ReadAt: at}}
	}
	w.keep(w.projects[0], r, list("later", noon.Add(time.Second)))
	w.keep(w.projects[0], r, list("earlier", noon))
	if _, err := w.joined().Find("app", "later"); err != nil {
		t.Errorf("the earlier read took its place: %v", err)
	}
}

// TestTheSessionOfATask: the one that the Agents tree gives the Task to, and of
// several the one that waits, else the last that started.
func TestTheSessionOfATask(t *testing.T) {
	w, read := tasksWorld(t)
	w.kalfa.tasks["/src/app"] = []kalfa.Task{
		{ID: "feat-gate", Status: "open", Branch: "feat/gate", Updated: noon},
		{ID: "main", Status: "open", Branch: "main", Updated: noon.Add(-time.Hour)},
		{ID: "whole", Status: "open", Session: booster("o1"), Updated: noon.Add(-2 * time.Hour)},
		{ID: "idle", Status: "open", Branch: "feat/idle", Updated: noon.Add(-3 * time.Hour)},
		{ID: "look", Status: "open", Session: booster("w1"), Updated: noon.Add(-4 * time.Hour)},
		{ID: "measure", Status: "open", Session: booster("w2"), Updated: noon.Add(-5 * time.Hour)},
	}
	w.changed(t, "app", read)
	const worker = kalfa.RoleWorker
	for name, c := range map[string]struct {
		sessions []session.Info
		want     string // "task:session", of each live one
	}{
		"none":         {nil, ""},
		"one":          {[]session.Info{agent("w", "/src/app-gate/sub", worker, agentstate.Working, 1)}, "feat-gate:w"},
		"the last":     {[]session.Info{agent("b", "/src/app-gate", "", agentstate.Idle, 2), agent("a", "/src/app-gate", worker, agentstate.Working, 1)}, "feat-gate:b"},
		"the waiting":  {[]session.Info{agent("a", "/src/app-gate", worker, agentstate.Waiting, 1), agent("b", "/src/app-gate", "", agentstate.Working, 2)}, "feat-gate:a"},
		"orchestrator": {[]session.Info{agent("o1", "/src/app", kalfa.RoleOrchestrator, agentstate.Working, 1)}, "whole:o1"},
		"main":         {[]session.Info{agent("m", "/src/app", kalfa.RoleMain, agentstate.Idle, 1)}, "main:m"},
		"no branch": {[]session.Info{
			agent("m", "/src/app", kalfa.RoleMain, agentstate.Idle, 1), agent("o1", "/src/app", kalfa.RoleOrchestrator, agentstate.Working, 2),
			agent("w1", "/src/app", worker, agentstate.Waiting, 3), agent("w2", "/src/app", worker, agentstate.Working, 4), agent("w", "/src/app-gate", worker, agentstate.Working, 5),
		}, "feat-gate:w main:m whole:o1 look:w1 measure:w2"},
		"a shell": {[]session.Info{{ID: "sh", Kind: session.KindShell, Dir: "/src/app-gate"}}, ""},
	} {
		w.sessions = c.sessions
		var got []string
		for _, task := range w.joined().Live() {
			got = append(got, task.ID+":"+task.Session.ID)
		}
		if s := strings.Join(got, " "); s != c.want {
			t.Errorf("%s: %q, want %q", name, s, c.want)
		}
	}
	w.sessions = nil
	for _, id := range []string{"whole", "look"} {
		if got, err := w.joined().Find("app", id); err != nil || got.Checkout != "/src/app" {
			t.Errorf("a Task with no branch has the main checkout: %+v, %v", got, err)
		}
	}
	if got, err := w.joined().Find("app", "idle"); err != nil || got.Checkout != "" {
		t.Errorf("a branch that no checkout has: %+v, %v", got, err)
	}
}

// TestTheSessionOfAnOldTask: the cards find the session of a Task that the
// Overview shows no more; the tree and the names do not, and a Task that is shown
// comes first.
func TestTheSessionOfAnOldTask(t *testing.T) {
	w, read := tasksWorld(t)
	old := noon.AddDate(0, 0, -ClosedDays-1).Format(time.DateOnly)
	w.kalfa.tasks["/src/app"] = []kalfa.Task{
		{ID: "first", Status: "closed", Closed: old, Branch: "feat/gate", Updated: noon.Add(-time.Hour)},
		{ID: "second", Status: "closed", Closed: old, Branch: "feat/gate", Updated: noon},
		{ID: "look", Status: "closed", Closed: old, Session: booster("w1")},
	}
	w.sessions = []session.Info{agent("w", "/src/app-gate", kalfa.RoleWorker, agentstate.Idle, 1), agent("w1", "/src/app", kalfa.RoleWorker, agentstate.Idle, 2)}
	check := func(want map[string]string) {
		t.Helper()
		w.changed(t, "app", read)
		for id, session := range want {
			got, err := w.joined().Find("app", id)
			if err != nil || (got.Session == nil) != (session == "") || got.Session != nil && got.Session.ID != session {
				t.Errorf("the session of %s: %+v, %v, want %q", id, got.Session, err, session)
			}
		}
	}
	check(map[string]string{"first": "", "second": "w", "look": "w1"})
	for _, s := range w.sessions {
		if got, ok := w.joined().Of(s); ok {
			t.Errorf("the tree gives %s the old Task %s", s.ID, got.ID)
		}
	}
	w.kalfa.tasks["/src/app"] = append(w.kalfa.tasks["/src/app"], kalfa.Task{ID: "next", Status: "open", Branch: "feat/gate"})
	check(map[string]string{"second": "", "next": "w", "look": "w1"})
}

func TestTheOwnerOfAProject(t *testing.T) {
	w, read := tasksWorld(t)
	w.kalfa.agents = []kalfa.Agent{{Name: "harbour", Store: "o/app", Repositories: []string{"o/app"}}}
	w.ChangedBy("harbour") // nothing was read of the Agents yet
	if got, ok := w.KnownOwner("app"); ok {
		t.Errorf("KnownOwner before the registry was read: %q", got)
	}
	if got, err := w.Owner(ctx, "APP"); err != nil || got != "harbour" {
		t.Errorf("Owner: %q, %v", got, err)
	}
	for _, name := range []string{"lib", "gone"} {
		if got, err := w.Owner(ctx, name); err == nil {
			t.Errorf("the owner of %s: %q", name, got)
		}
	}
	if n := w.kalfa.runsOf("agents"); n != 2 {
		t.Errorf("%d reads of the Agents, want 2: one more where the first names no owner, and none for a Project that booster has not", n)
	}
	for name, want := range map[string]string{"App": "harbour", "lib": "", "gone": ""} {
		if got, ok := w.KnownOwner(name); got != want || ok != (want != "") {
			t.Errorf("KnownOwner of %s: %q, %v", name, got, ok)
		}
	}
	w.kalfa.agents = append(w.kalfa.agents, kalfa.Agent{Name: "shelf", Store: "o/lib", Repositories: []string{"o/lib"}})
	if got, err := w.Owner(ctx, "lib"); err != nil || got != "shelf" {
		t.Errorf("an Agent that came a moment ago: %q, %v", got, err)
	}
	if n := w.kalfa.runsOf("tasks"); n != 0 {
		t.Errorf("%d reads of Tasks before the registry was read", n)
	}

	w.ChangedBy("harbour")
	<-read
	w.ChangedIn("/src/app-gate/sub")
	<-read
	w.ChangedIn("/elsewhere")
	w.ChangedBy("nobody")
	time.Sleep(50 * time.Millisecond)
	if n := w.kalfa.runsOf("tasks"); n != 2 {
		t.Errorf("%d reads of Tasks, want one for each sign of app", n)
	}
}

// TestThreadOf: a request session has the thread that kalfa started it for, or
// that it took, on either side; the threads stay while kalfa does not answer.
func TestThreadOf(t *testing.T) {
	w, _ := tasksWorld(t)
	at := func(id string) *kalfa.HostSession { return &kalfa.HostSession{Host: kalfa.HostBooster, ID: id} }
	thread := func(id string) kalfa.Request {
		return kalfa.Request{ID: id, Summary: "About " + id, Status: "taken", To: "app"}
	}
	started, taken := thread("r1"), thread("r2")
	started.Sessions = &struct {
		Asker    *kalfa.HostSession `json:"asker,omitempty"`
		Receiver *kalfa.HostSession `json:"receiver,omitempty"`
	}{Asker: at("asks"), Receiver: at("answers")}
	taken.Taker = at("takes")
	w.kalfa.requests = []kalfa.Request{started, taken}
	w.view(t, true)
	check := func(when string) {
		t.Helper()
		for id, want := range map[string]string{"asks": "r1", "answers": "r1", "takes": "r2", "other": ""} {
			got, ok := w.joined().ThreadOf(agent(id, "/src/app", kalfa.RoleRequest, agentstate.Idle, 0))
			if got.ID != want || ok != (want != "") {
				t.Errorf("%s: session %s has the thread %q, want %q", when, id, got.ID, want)
			}
		}
		if _, ok := w.joined().ThreadOf(agent("takes", "/src/app", kalfa.RoleMain, agentstate.Idle, 0)); ok {
			t.Errorf("%s: a main session that took a thread is named by it", when)
		}
	}
	check("read")
	w.kalfa.errs["requests /home/op"] = errors.New("no answer")
	w.kalfa.requests = nil
	w.view(t, true)
	check("with kalfa gone")
}

// TestATaskThatWentOnElsewhere stays with the session here that had it, by which its row
// says so, and that session works on it no more: no card stands for it, or asks for it.
func TestATaskThatWentOnElsewhere(t *testing.T) {
	w, read := tasksWorld(t)
	moved := func(session string) *kalfa.Moved {
		return &kalfa.Moved{To: "macbook", Session: kalfa.HostSession{Host: kalfa.HostBooster, ID: session}}
	}
	there := &kalfa.HostSession{Host: kalfa.HostBooster, ID: "there"}
	w.kalfa.tasks["/src/app"] = []kalfa.Task{
		{ID: "feat-gate", Status: "open", Branch: "feat/gate", Starter: there, Moved: moved("w")},
		{ID: "winter", Status: "open", Session: there, Moved: moved("o")}, // with no branch, the mark alone names it
	}
	w.sessions = []session.Info{
		agent("w", "/src/app-gate", kalfa.RoleWorker, agentstate.Waiting, 0),
		agent("o", "/src/app", kalfa.RoleOrchestrator, agentstate.Idle, 1),
	}
	w.changed(t, "app", read)
	tasks := w.joined()
	for i, id := range []string{"feat-gate", "winter"} {
		s := w.sessions[i]
		if got, ok := tasks.Of(s); !ok || got.ID != id || got.Moved == nil || got.Moved.To != "macbook" || got.Session != nil {
			t.Errorf("the Task of %s: %+v, %v", s.ID, got, ok)
		}
	}
	if live := tasks.Live(); len(live) != 0 {
		t.Errorf("worked on here: %+v", live)
	}
	// Another session on the branch works there now.
	w.sessions = append(w.sessions, agent("mine", "/src/app-gate", "", agentstate.Working, 2))
	if got, err := w.joined().Find("app", "feat-gate"); err != nil || got.Session == nil || got.Session.ID != "mine" {
		t.Errorf("with another session on its branch: %+v, %v", got, err)
	}
}

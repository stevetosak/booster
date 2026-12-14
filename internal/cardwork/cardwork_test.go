package cardwork

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

var noon = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

func at(minutes int) *time.Time { return new(noon.Add(time.Duration(minutes) * time.Minute)) }

// fakeKalfa answers with the Tasks of the Project harbor, or fails.
type fakeKalfa struct {
	tasks []kalfa.Task
	close map[string][]kalfa.Part
	err   error
}

func (f *fakeKalfa) Tasks(_ context.Context, dir string) ([]kalfa.Task, error) {
	if dir != "/src/harbor" {
		return nil, nil
	}
	return slices.Clone(f.tasks), f.err
}
func (f *fakeKalfa) Closing(_ context.Context, _, id string) ([]kalfa.Part, error) {
	return f.close[id], nil
}
func (f *fakeKalfa) Plans(context.Context, string) ([]kalfa.Plan, []string, error) {
	return nil, nil, nil
}
func (f *fakeKalfa) Deferred(context.Context, string, kalfa.Layer) ([]kalfa.Deferred, []string, error) {
	return nil, nil, nil
}
func (f *fakeKalfa) Agents(context.Context, string) ([]kalfa.Agent, []string, error) {
	return nil, nil, nil
}
func (f *fakeKalfa) Requests(context.Context, string) ([]kalfa.Request, []string, error) {
	return nil, nil, nil
}
func (f *fakeKalfa) Nudge(context.Context, string) (string, error) { return "", nil }

// world is a Deck over a stand-in for kalfa and sessions that a test changes.
type world struct {
	t        *testing.T
	kalfa    *fakeKalfa
	overview *overview.Overview
	read     chan struct{}
	sessions []session.Info
	projects []project.Detail
	dir      string // of the store
	*Deck
}

func newWorld(t *testing.T) *world {
	t.Helper()
	tree := func(dir, branch string) project.Worktree { return project.Worktree{Dir: dir, Branch: branch} }
	w := &world{t: t, kalfa: &fakeKalfa{close: map[string][]kalfa.Part{}}, read: make(chan struct{}, 8), projects: []project.Detail{
		{Project: project.Project{Name: "harbor", Dir: "/src/harbor"}, Worktrees: []project.Worktree{tree("/src/harbor", "main"), tree("/src/harbor-gate", "feat/gate")}},
		{Project: project.Project{Name: "ledger", Dir: "/src/ledger"}, Worktrees: []project.Worktree{tree("/src/ledger", "main")}},
	}}
	w.dir = t.TempDir()
	store := cards.New(w.dir, nil, nil)
	if err := store.Load(); err != nil {
		t.Fatal(err)
	}
	projects := func() (project.Overview, error) { return project.Overview{Projects: w.projects}, nil }
	sessions := func() []session.Info { return w.sessions }
	w.overview = overview.New(overview.Sources{Kalfa: w.kalfa, Projects: projects, Sessions: sessions, Linked: store.Linked, OnTasks: func() { w.read <- struct{}{} }})
	w.Deck = New(store, Sources{Sessions: sessions, Projects: projects, Tasks: w.overview.Tasks})
	return w
}

// reread reads the Tasks of both Projects.
func (w *world) reread() {
	w.t.Helper()
	if _, err := w.overview.View(context.Background(), true); err != nil {
		w.t.Fatal(err)
	}
	<-w.read
	<-w.read
}

// card adds a card of harbor that stands in Ready, tied to a Task.
func (w *world) card(title, task string) string {
	w.t.Helper()
	c, err := w.Add(cards.Draft{Project: "harbor", Title: title})
	if err != nil {
		w.t.Fatal(err)
	}
	if _, err := w.Place(c.ID, cards.Place{Column: new(cards.Ready)}); err != nil {
		w.t.Fatal(err)
	}
	if task != "" {
		w.link(c.ID, task)
	}
	return c.ID
}

func (w *world) link(id, task string) {
	w.t.Helper()
	if _, err := w.Link(id, cards.Links{Task: &cards.Task{ID: task}}); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) get(id string) Card {
	w.t.Helper()
	c, err := w.Get(id)
	if err != nil {
		w.t.Fatal(err)
	}
	return c
}

func worker(id string, state agentstate.State, detail string) session.Info {
	return inState(session.Info{ID: id, Kind: session.KindClaude, Dir: "/src/harbor-gate", KalfaRole: kalfa.RoleWorker, Started: noon}, agentstate.Status{State: state, Detail: detail, Since: noon}, agentstate.Question{})
}

func inState(s session.Info, status agentstate.Status, asks agentstate.Question) session.Info {
	shown := agentstate.ShownOf(status, asks, status.Background)
	s.Status, s.Shown = &status, &shown
	return s
}

func gate(status string) kalfa.Task {
	t := kalfa.Task{ID: "feat-gate", Goal: "Open the gate", DoneWhen: "It opens", Status: status, Branch: "feat/gate", Record: "/src/harbor/.kalfa/tasks/feat-gate.md", StartedAt: at(0), Started: "2026-12-01", Starter: &kalfa.HostSession{Host: kalfa.HostBooster, ID: "m"}}
	if status == kalfa.StatusClosed {
		t.Closed, t.ClosedAt = "2026-12-01", at(60)
	}
	return t
}

func (w *world) closeGate() {
	w.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusClosed)}
	w.kalfa.close["feat-gate"] = []kalfa.Part{{Name: "Done when", Text: "holds — PR #4"}, {Name: "Done", Text: "The gate opens."}}
	w.reread()
}

// TestACardStandsWhereItsWorkDoes is the way of one card, with no call that
// sets a column.
func TestACardStandsWhereItsWorkDoes(t *testing.T) {
	w := newWorld(t)
	id := w.card("The gate", "")
	if c := w.get(id); c.Column != cards.Ready || c.Work != nil {
		t.Fatalf("with no Task: %+v", c)
	}
	w.link(id, "feat-gate")
	if c := w.get(id); c.Column != InWork || !strings.Contains(c.Work.Problem, "not read yet") {
		t.Errorf("before kalfa was read: %s, %+v", c.Column, c.Work)
	}

	w.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}
	w.reread()
	c := w.get(id)
	if want := (Work{Name: "Gate", Status: "open", Branch: "feat/gate", Record: "/src/harbor/.kalfa/tasks/feat-gate.md", Started: *at(0), Checkout: "/src/harbor-gate", Starter: "m"}); c.Column != InWork || *c.Work != want {
		t.Errorf("with no session: %s, %+v", c.Column, c.Work)
	}

	w.sessions = []session.Info{worker("w", agentstate.Working, "")}
	if c = w.get(id); c.Column != InWork || c.Work.Session != "w" || c.Work.Question != nil {
		t.Errorf("at work: %s, %+v", c.Column, c.Work)
	}
	w.sessions[0] = worker("w", agentstate.Waiting, "AskUserQuestion")
	w.sessions[0].Tool = &agentwork.Tool{Name: "AskUserQuestion", Detail: "Which gate?"}
	if c = w.get(id); c.Column != ForYou || c.Work.Question == nil || c.Work.Question.Text() != "asks: Which gate?" || c.Work.Result != nil {
		t.Errorf("at a question: %s, %+v", c.Column, c.Work)
	}
	w.sessions[0] = worker("w", agentstate.Idle, "")
	if c = w.get(id); c.Column != InWork {
		t.Errorf("once it is answered: %s", c.Column)
	}
	asks := agentstate.Question{Text: "Open the gate now?", Asked: noon}
	w.sessions[0] = inState(w.sessions[0], agentstate.Status{State: agentstate.Idle}, asks)
	if c = w.get(id); c.Column != ForYou || c.Work.Question == nil || c.Work.Question.Text() != "asks: Open the gate now?" {
		t.Errorf("at a question in its last text: %s, %+v", c.Column, c.Work)
	}
	w.sessions[0] = inState(w.sessions[0], agentstate.Status{State: agentstate.Idle, Background: 1}, agentstate.Question{})
	if c = w.get(id); c.Column != InWork {
		t.Errorf("with a background task: %s", c.Column)
	}
	w.sessions[0] = worker("w", agentstate.Idle, "")

	w.closeGate()
	c = w.get(id)
	if want := (Result{At: *at(60), Result: cards.Result{Verdict: "holds", Proof: "PR #4", Done: "The gate opens."}}); c.Column != ForYou || c.Work.Result == nil || *c.Work.Result != want {
		t.Errorf("at the close: %s, %+v", c.Column, c.Work)
	}
	if stored, _ := w.Store.Get(id); stored.Column != cards.Ready {
		t.Errorf("the stored column changed: %s", stored.Column)
	}

	c, err := w.Close(id, cards.Closing{How: cards.Accepted, Result: "other words"})
	if err != nil || c.Column != cards.Done || c.Closed.Result != "PR #4" || c.Closed.Verdict != "holds" || c.Closed.Done != "The gate opens." || c.Work != nil {
		t.Errorf("accepted: %+v, %v", c, err)
	}
}

func TestTheStoredColumnComesBackWithTheLinkGone(t *testing.T) {
	w := newWorld(t)
	w.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}
	id := w.card("The gate", "feat-gate")
	w.reread()
	if c, err := w.Link(id, cards.Links{Task: &cards.Task{}}); err != nil || c.Column != cards.Ready || c.Work != nil {
		t.Errorf("with the link gone: %+v, %v", c, err)
	}
	// A Task that kalfa does not know hides nothing and holds nothing.
	w.link(id, "feat-nothing")
	if c := w.get(id); c.Column != cards.Ready || c.Work == nil || !strings.Contains(c.Work.Problem, "no Task feat-nothing") {
		t.Errorf("tied to a Task that is gone: %+v", c)
	}
	if c, err := w.Place(id, cards.Place{Column: new(cards.Inbox)}); err != nil || c.Column != cards.Inbox {
		t.Errorf("moved then: %+v, %v", c, err)
	}
}

// TestAClosedTaskWaitsForItsResult: how a Task was closed is read once a card is
// tied to it, so for a moment the close is known and the result is not.
func TestAClosedTaskWaitsForItsResult(t *testing.T) {
	w := newWorld(t)
	w.closeGate()
	id := w.card("The gate", "feat-gate")
	if c := w.get(id); c.Column != InWork || c.Work.Result != nil || !strings.Contains(c.Work.Problem, "result is not read yet") {
		t.Errorf("before the result was read: %s, %+v", c.Column, c.Work)
	}
	w.reread()
	if c := w.get(id); c.Column != ForYou || c.Work.Result == nil || c.Work.Problem != "" {
		t.Errorf("after it: %s, %+v", c.Column, c.Work)
	}
}

func TestAKalfaThatFailsTakesNoCardOutOfWork(t *testing.T) {
	w := newWorld(t)
	w.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}
	id := w.card("The gate", "feat-gate")
	w.reread()
	w.kalfa.err = errors.New("kalfa is away")
	w.reread()
	if c := w.get(id); c.Column != InWork || c.Work.Name != "Gate" || !strings.Contains(c.Work.Problem, "kalfa is away") {
		t.Errorf("%s, %+v", c.Column, c.Work)
	}
}

// TestWhatACardInWorkRefuses: each call that belongs to a card that nobody
// works on, in each state of the work.
func TestWhatACardInWorkRefuses(t *testing.T) {
	w := newWorld(t)
	id := w.card("The gate", "feat-gate")
	states := []struct {
		name, reason string
		set          func()
	}{
		{"not read", "its Task is open", func() {}},
		{"no session", "its Task is open", func() { w.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}; w.reread() }},
		{"at work", "its session says", func() { w.sessions = []session.Info{worker("w", agentstate.Working, "")} }},
		{"a question", "waits for an answer", func() { w.sessions = []session.Info{worker("w", agentstate.Waiting, "Bash")} }},
		{"a result", "accept its result", w.closeGate},
	}
	for _, state := range states {
		state.set()
		before := jsonOf(t, w.get(id))
		for name, err := range map[string]error{
			"place": second(w.Place(id, cards.Place{Column: new(cards.Inbox)})),
			"edit":  second(w.Edit(id, cards.Edit{Title: new("Another")})),
			"done":  second(w.Close(id, cards.Closing{})),
			"mark":  second(w.Shape(id, cards.Shape{Mark: &cards.Mark{Kind: cards.Built, Reason: "r", Proof: "p"}})),
			"later": second(w.Shape(id, cards.Shape{Later: new(true)})),
			"send":  second(w.Send([]string{id}, func([]cards.Card) (cards.Session, error) { t.Error("sent"); return cards.Session{}, nil })),
		} {
			if !errors.Is(err, ErrBegun) || !strings.Contains(err.Error(), state.reason) {
				t.Errorf("%s, %s: %v, want %q", state.name, name, err, state.reason)
			}
		}
		if state.name != "a result" {
			for name, err := range map[string]error{
				"accept":    second(w.Close(id, cards.Closing{How: cards.Accepted})),
				"send back": second(w.SendBack(id, "more", nil)),
			} {
				if !errors.Is(err, ErrNoResult) {
					t.Errorf("%s, %s: %v", state.name, name, err)
				}
			}
		}
		if after := jsonOf(t, w.get(id)); after != before {
			t.Errorf("%s: a refused call changed the card:\n%s\n%s", state.name, before, after)
		}
	}
	// What an agent still gives it.
	if c, err := w.Shape(id, cards.Shape{Goal: new("Open it")}); err != nil || c.Goal != "Open it" || c.Column != ForYou {
		t.Errorf("a goal: %+v, %v", c, err)
	}
	if err := w.Delete(id); err != nil {
		t.Errorf("the Operator deletes it: %v", err)
	}
}

func second[T any](_ T, err error) error { return err }

func jsonOf(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// TestSendBack: the words go out once, and the card is in work with them until
// a newer result.
func TestSendBack(t *testing.T) {
	w := newWorld(t)
	id := w.card("The gate", "feat-gate")
	w.closeGate()
	if _, err := w.SendBack(id, " \n", nil); !errors.Is(err, cards.ErrInvalid) {
		t.Errorf("with no words: %v", err)
	}
	away := errors.New("no session")
	if _, err := w.SendBack(id, "it squeaks", func(Card, string) (cards.Session, error) { return cards.Session{}, away }); !errors.Is(err, away) {
		t.Errorf("not delivered: %v", err)
	}
	if c := w.get(id); c.Column != ForYou || c.SentBack != nil {
		t.Errorf("after a failed delivery: %+v", c)
	}

	var prompt string
	c, err := w.SendBack(id, " it squeaks ", func(c Card, p string) (cards.Session, error) {
		prompt = p
		if c.Work.Session != "" || c.Work.Starter != "m" {
			t.Errorf("what the delivery goes by: %+v", c.Work)
		}
		return cards.Session{ID: "m", Title: "main"}, nil
	})
	if err != nil || c.Column != InWork || c.SentBack == nil || c.SentBack.Words != "it squeaks" || c.SentBack.Session.ID != "m" || c.Work.Result != nil || c.Work.Session != "" {
		t.Fatalf("sent back: %+v, %+v, %v", c, c.Work, err)
	}
	for _, want := range []string{"it squeaks", id + " “The gate”", "Task feat-gate of the Project harbor", "holds — PR #4", "booster card link -task <the new Task> " + id} {
		if !strings.Contains(prompt, want) {
			t.Errorf("no %q in the prompt:\n%s", want, prompt)
		}
	}
	if _, err := w.SendBack(id, "again", nil); !errors.Is(err, ErrNoResult) {
		t.Errorf("a second click: %v", err)
	}
	if err := second(w.Place(id, cards.Place{Column: new(cards.Inbox)})); !errors.Is(err, ErrBegun) || !strings.Contains(err.Error(), "sent back") {
		t.Errorf("moved then: %v", err)
	}

	// The session with the words shows as the one that works on it, and its own
	// questions are not the card's.
	main := worker("m", agentstate.Waiting, "Bash")
	main.Dir, main.KalfaRole = "/src/harbor", kalfa.RoleMain
	w.sessions = []session.Info{main}
	if c = w.get(id); c.Column != InWork || c.Work.Session != "m" || c.Work.Question != nil {
		t.Errorf("with the session that got the words: %s, %+v", c.Column, c.Work)
	}

	// A new Task goes on with it, and its result is a newer one.
	squeak := kalfa.Task{ID: "fix-squeak", Goal: "No squeak", Status: kalfa.StatusOpen, Branch: "fix/squeak", StartedAt: at(90)}
	w.kalfa.tasks = append(w.kalfa.tasks, squeak)
	w.link(id, "fix-squeak")
	w.reread()
	if c = w.get(id); c.Column != InWork || c.SentBack == nil || c.Work.Name != "Squeak" || c.Work.Session != "" {
		t.Errorf("with the new Task: %s, %+v", c.Column, c.Work)
	}
	w.kalfa.tasks[1].Status, w.kalfa.tasks[1].ClosedAt = kalfa.StatusClosed, at(120)
	w.kalfa.close["fix-squeak"] = []kalfa.Part{{Name: "Done when", Text: "not met — it still squeaks"}}
	w.reread()
	if c = w.get(id); c.Column != ForYou || c.SentBack != nil || c.Work.Result == nil || c.Work.Result.Verdict != "not met" || c.Work.Result.Proof != "it still squeaks" {
		t.Errorf("with its result: %s, %+v", c.Column, c.Work)
	}
}

// TestTwoClicksSendTheWordsOnce, also when the second comes while the words go
// out.
func TestTwoClicksSendTheWordsOnce(t *testing.T) {
	w := newWorld(t)
	id := w.card("The gate", "feat-gate")
	w.closeGate()
	var sent atomic.Int32
	var clicks sync.WaitGroup
	for range 2 {
		clicks.Go(func() {
			_, _ = w.SendBack(id, "it squeaks", func(Card, string) (cards.Session, error) {
				sent.Add(1)
				time.Sleep(50 * time.Millisecond)
				return cards.Session{ID: "m"}, nil
			})
		})
	}
	clicks.Wait()
	if n := sent.Load(); n != 1 {
		t.Errorf("the words went out %d times", n)
	}
}

// TestALaterCloseOfTheSameTaskIsANewerResult: kalfa closes a Task once today,
// so this holds the rule and no case of it.
func TestALaterCloseOfTheSameTaskIsANewerResult(t *testing.T) {
	w := newWorld(t)
	id := w.card("The gate", "feat-gate")
	w.closeGate()
	if _, err := w.SendBack(id, "it squeaks", func(Card, string) (cards.Session, error) { return cards.Session{ID: "gone"}, nil }); err != nil {
		t.Fatal(err)
	}
	if c := w.get(id); c.Column != InWork || c.Work.Session != "" {
		t.Errorf("sent back to a session that ended since: %s, %+v", c.Column, c.Work)
	}
	w.kalfa.tasks[0].ClosedAt = new(time.Now().Add(time.Minute))
	w.reread()
	if c := w.get(id); c.Column != ForYou || c.Work.Result == nil {
		t.Errorf("closed again: %s, %+v", c.Column, c.Work)
	}
}

// TestATaskWithNoCardShowsAsOne while a session works on it, and takes no
// change.
func TestATaskWithNoCardShowsAsOne(t *testing.T) {
	w := newWorld(t)
	w.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen), {ID: "feat-idle", Status: kalfa.StatusOpen, Branch: "feat/idle"}}
	w.reread()
	list := func() []Card {
		t.Helper()
		list, err := w.List()
		if err != nil {
			t.Fatal(err)
		}
		return list
	}
	if got := list(); len(got) != 0 {
		t.Fatalf("with no session: %+v", got)
	}
	w.sessions = []session.Info{worker("w", agentstate.Working, "")}
	got := list()
	if len(got) != 1 {
		t.Fatalf("with a session: %+v", got)
	}
	c := got[0]
	if c.ID != "task:harbor:feat-gate" || !c.Made || c.Column != InWork || c.Title != "Gate" || c.Goal != "Open the gate" || c.DoneWhen != "It opens" || c.Project != "harbor" || c.Work.Session != "w" {
		t.Errorf("the card: %+v, %+v", c, c.Work)
	}
	if text := jsonOf(t, c); !strings.Contains(text, `"column":"work"`) || !strings.Contains(text, `"notes":[]`) || strings.Count(text, `"column"`) != 1 {
		t.Errorf("as JSON: %s", text)
	}
	if one := w.get(c.ID); jsonOf(t, one) != jsonOf(t, c) {
		t.Errorf("Get: %+v", one)
	}
	for name, err := range map[string]error{
		"place":       second(w.Place(c.ID, cards.Place{Column: new(cards.Inbox)})),
		"edit":        second(w.Edit(c.ID, cards.Edit{})),
		"shape":       second(w.Shape(c.ID, cards.Shape{Title: new("x")})),
		"link":        second(w.Link(c.ID, cards.Links{})),
		"close":       second(w.Close(c.ID, cards.Closing{})),
		"accept":      second(w.Close(c.ID, cards.Closing{How: cards.Accepted})),
		"send back":   second(w.SendBack(c.ID, "more", nil)),
		"put back":    second(w.PutBack(c.ID, cards.Back{})),
		"refuse mark": second(w.RefuseMark(c.ID)),
		"delete":      w.Delete(c.ID),
		"send":        second(w.Send([]string{c.ID}, nil)),
	} {
		if !errors.Is(err, ErrMade) {
			t.Errorf("%s: %v", name, err)
		}
	}

	w.sessions[0] = worker("w", agentstate.Waiting, "")
	if got := list(); len(got) != 1 || got[0].Column != ForYou {
		t.Errorf("at a question: %+v", got)
	}
	// A card that is tied to it takes its place; a closed one does not.
	id := w.card("The gate", "feat-gate")
	if got := list(); len(got) != 1 || got[0].ID != id {
		t.Errorf("with a card: %+v", got)
	}
	w.link(id, "")
	if _, err := w.Close(id, cards.Closing{}); err != nil {
		t.Fatal(err)
	}
	w.link(id, "feat-gate")
	if got := list(); len(got) != 2 || !got[0].Made || got[1].ID != id || got[1].Column != cards.Done {
		t.Errorf("with a closed card: %+v", got)
	}
	w.sessions = nil
	if got := list(); len(got) != 1 {
		t.Errorf("its session ended: %+v", got)
	}
	if _, err := w.Get(c.ID); !errors.Is(err, cards.ErrNotFound) {
		t.Errorf("Get then: %v", err)
	}
}

func TestTheOrderOfTheColumns(t *testing.T) {
	closed := func(id string, when int) kalfa.Task {
		return kalfa.Task{ID: id, Status: kalfa.StatusClosed, StartedAt: at(0), ClosedAt: at(when)}
	}
	w := newWorld(t)
	w.kalfa.tasks = []kalfa.Task{
		{ID: "first", Status: kalfa.StatusOpen, StartedAt: at(1)}, {ID: "last", Status: kalfa.StatusOpen, StartedAt: at(2)},
		closed("old", 10), closed("new", 20),
		{ID: "asks", Status: kalfa.StatusOpen, Branch: "feat/gate", StartedAt: at(3)}, {ID: "asks-long", Status: kalfa.StatusOpen, Session: &kalfa.HostSession{Host: kalfa.HostBooster, ID: "l"}, StartedAt: at(3)},
	}
	long := worker("l", agentstate.Waiting, "") // a worker with no branch
	long.Dir, long.Shown.Since = "/src/harbor", noon.Add(-time.Hour)
	w.sessions = []session.Info{worker("w", agentstate.Waiting, ""), long}
	for _, task := range []string{"old", "first", "asks", "new", "", "asks-long", "last"} {
		w.card("card "+task, task)
	}
	if _, err := w.Add(cards.Draft{Project: "harbor", Title: "card inbox"}); err != nil {
		t.Fatal(err)
	}
	done := w.card("card done", "")
	if _, err := w.Close(done, cards.Closing{}); err != nil {
		t.Fatal(err)
	}
	w.reread()
	list, err := w.List()
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, c := range list {
		got = append(got, string(c.Column)+":"+strings.TrimPrefix(c.Title, "card"))
	}
	want := "inbox: inbox, ready:, work: last, work: first, you: asks-long, you: asks, you: new, you: old, done: done"
	if s := strings.Join(got, ", "); s != want {
		t.Errorf("the order:\n got %s\nwant %s", s, want)
	}
	if seen := w.Cards(w.sessions, w.projects); jsonOf(t, seen) != jsonOf(t, list) {
		t.Errorf("the feed's cards differ: %s", jsonOf(t, seen))
	}
}

func TestTheWordsOfAQuestion(t *testing.T) {
	for _, c := range []struct {
		detail string
		tool   *agentwork.Tool
		want   string
		code   bool
	}{
		{"AskUserQuestion", &agentwork.Tool{Name: "AskUserQuestion", Detail: "Which gate?"}, "asks: Which gate?", false},
		{"AskUserQuestion", nil, "asks you a question", false},
		{"Bash", &agentwork.Tool{Name: "Bash", Detail: "git push"}, "asks to run git push", true},
		{"Bash", nil, "waits for you: Bash", false},
		{"Write", &agentwork.Tool{Name: "Write", Detail: "/src/harbor-gate/a/b.go"}, "asks to use Write a/b.go", true},
		{"mcp__drive__search", &agentwork.Tool{Name: "mcp__drive__search"}, "asks to use drive search", true},
		{"Agent", &agentwork.Tool{Name: "Agent", Detail: "look at the gate"}, "asks to use a subagent look at the gate", false},
		{"Write", &agentwork.Tool{Name: "Bash", Detail: "ls"}, "waits for you: Write", false},
		{agentstate.AtStart, nil, "waits for you at its start", false},
		{"", nil, "waits for you", false},
	} {
		s := worker("w", agentstate.Waiting, c.detail)
		s.Tool = c.tool
		if q := questionOf(s, "/src/harbor-gate"); q.Text() != c.want || q.Code != c.code || !q.Since.Equal(noon) {
			t.Errorf("%q with %+v: %q, code %v, want %q", c.detail, c.tool, q.Text(), q.Code, c.want)
		}
	}
	asked := noon.Add(time.Minute)
	s := inState(worker("w", "", ""), agentstate.Status{State: agentstate.Working, Since: noon.Add(time.Hour)}, agentstate.Question{Text: "Open the gate?", Asked: asked})
	if q := questionOf(s, ""); *q != (Question{Words: "asks:", What: "Open the gate?", Since: asked}) {
		t.Errorf("the question of a last text: %+v", q)
	}
}

// TestWorkNames: the title of the card that is tied to a session's Task comes
// before the Task's own name; a main session and a shell have neither.
func TestWorkNames(t *testing.T) {
	w := newWorld(t)
	w.sessions = []session.Info{
		worker("s1", agentstate.Working, ""),
		{ID: "m", Kind: session.KindClaude, Dir: "/src/harbor", KalfaRole: kalfa.RoleMain, Started: noon},
		{ID: "sh", Kind: session.KindShell, Dir: "/src/harbor-gate", Started: noon},
	}
	names := func() map[string]string { return w.WorkNames(w.sessions, w.projects) }
	if got := names(); len(got) != 0 {
		t.Errorf("before kalfa was read: %q, want none", got)
	}
	w.kalfa.tasks = []kalfa.Task{gate(kalfa.StatusOpen)}
	w.reread()
	if got := names(); !maps.Equal(got, map[string]string{"s1": "Gate"}) {
		t.Errorf("a worker with no card: %q, want its Task's name", got)
	}
	w.card("Open the gate by itself", "feat-gate")
	if got := names(); !maps.Equal(got, map[string]string{"s1": "Open the gate by itself"}) {
		t.Errorf("a worker with a card: %q, want the card's title", got)
	}
	// A kalfa that does not answer takes no name away.
	w.kalfa.err = errors.New("no answer")
	w.reread()
	if got := names(); got["s1"] != "Open the gate by itself" {
		t.Errorf("with kalfa gone: %q", got)
	}
}

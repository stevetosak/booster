package core

import (
	"context"
	"maps"
	"net/http"
	"net/url"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/keeper"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/session"
)

// workCore is a core whose Project app, of the Agent harbour, has a checkout of
// feat/gate beside main.
func workCore(t *testing.T) (p Paths, app, gate string) {
	t.Helper()
	gittest.Isolate(t)
	app = gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	gate = gittest.Worktree(t, app, app+"-gate", "feat/gate")
	p, _, _ = startCoreAt(t, coreDir(t), func(any, string) {}, func(cfg *Config) {
		cfg.Keeper = keeper.New(keeper.Sources{
			Agents: func(context.Context) ([]kalfa.Agent, error) {
				o, err := cfg.Projects.Overview()
				return []kalfa.Agent{{Name: "harbour", Store: o.Projects[0].Worktrees[0].Key}}, err
			},
			Projects: cfg.Projects.Overview, Sessions: cfg.Backend.List, Start: cfg.Backend.Create,
		}, keeper.Options{})
	})
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	var projects struct {
		Projects []struct{ Worktrees []struct{ Key string } }
	}
	if code := call(t, p, "GET", "/api/projects", nil, &projects); code != http.StatusOK {
		t.Fatalf("the Projects: %d", code)
	}
	kalfaSays(t, p, "agent-list", map[string]any{"schema": 1, "agents": []map[string]any{{"name": "harbour", "repositories": []string{projects.Projects[0].Worktrees[0].Key}, "systems": []string{}}}})
	kalfaSays(t, p, "task-show", map[string]any{"schema": 2, "task": map[string]any{"close": []kalfa.Part{{Name: "Done when", Text: "holds — PR #4"}, {Name: "Done", Text: "The gate opens."}}}})
	return p, app, gate
}

// theTasks are what the stand-in for kalfa lists: feat-gate with that status,
// started by a session; a closed one was closed an hour ago.
func theTasks(t *testing.T, p Paths, status, starter string) {
	t.Helper()
	theTasksOf(t, p, status, starter, time.Now().Add(-time.Hour))
}

// theTasksOf is theTasks with the moment at which feat-gate was started and, if
// it is closed, closed. The core has the real clock, so the moment is one that
// counts from now.
func theTasksOf(t *testing.T, p Paths, status, starter string, at time.Time) {
	t.Helper()
	day := at.Format(time.DateOnly)
	task := kalfa.Task{ID: "feat-gate", Goal: "Open the gate", Status: status, Branch: "feat/gate", Started: day, Record: "/r", Starter: &kalfa.HostSession{Host: kalfa.HostBooster, ID: starter}}
	if status == kalfa.StatusClosed {
		task.Closed, task.ClosedAt = day, &at
	}
	kalfaSays(t, p, "task-list", map[string]any{"schema": 1, "tasks": []kalfa.Task{task}})
}

// waitCard asks for a card until ok holds for it.
func waitCard(t *testing.T, p Paths, id, what string, ok func(cardwork.Card) bool) cardwork.Card {
	t.Helper()
	for end := time.Now().Add(10 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		c, err := NewClient(p).Card(id)
		if err == nil && ok(c) {
			return c
		}
		if time.Now().After(end) {
			t.Fatalf("%s: the card is %+v, %+v, %v", what, c, c.Work, err)
		}
	}
}

func stands(column cards.Column) func(cardwork.Card) bool {
	return func(c cardwork.Card) bool { return c.Column == column && (c.Work == nil || c.Work.Problem == "") }
}

// TestACardFollowsItsTask: from the link to the result, with the signs alone:
// nothing asks for the Board, and no call sets a column.
func TestACardFollowsItsTask(t *testing.T) {
	p, _, gate := workCore(t)
	c := NewClient(p)
	card := addCard(t, p, addCardRequest{Project: "app", Title: "The gate"})
	theTasks(t, p, kalfa.StatusOpen, "gone")
	if got, err := c.LinkCard(card.ID, cards.Links{Task: &cards.Task{ID: "feat-gate"}}); err != nil || got.Column != cardwork.InWork {
		t.Fatalf("link: %+v, %v", got, err)
	}
	if got := waitCard(t, p, card.ID, "an open Task", stands(cardwork.InWork)); got.Work.Session != "" || got.Work.Checkout != gate {
		t.Errorf("with no session: %+v", got.Work)
	}

	worker, err := c.Create(session.Spec{Kind: "agent", Dir: gate})
	if err != nil {
		t.Fatal(err)
	}
	state := func(event agentstate.Event, detail string) {
		t.Helper()
		if err := c.Report(context.Background(), worker.ID, agentstate.Report{Event: event, Detail: detail}); err != nil {
			t.Fatal(err)
		}
	}
	state(agentstate.Prompted, "")
	waitCard(t, p, card.ID, "a session on it", func(c cardwork.Card) bool { return c.Column == cardwork.InWork && c.Work.Session == worker.ID })
	state(agentstate.Asked, "Bash")
	waitCard(t, p, card.ID, "its question", func(c cardwork.Card) bool { return c.Column == cardwork.ForYou && c.Work.Question != nil })
	if code := callAsWindow(t, p, "POST", "/api/cards/"+card.ID+"/place", map[string]string{"column": "inbox"}, nil); code != http.StatusConflict {
		t.Errorf("a card in work was moved: %d, want 409", code)
	}
	state(agentstate.Answered, "")
	waitCard(t, p, card.ID, "the answer", stands(cardwork.InWork))

	theTasks(t, p, kalfa.StatusClosed, "gone")
	state(agentstate.Finished, "") // the sign: its turn ended
	got := waitCard(t, p, card.ID, "the close", stands(cardwork.ForYou))
	if r := got.Work.Result; r == nil || r.Verdict != "holds" || r.Proof != "PR #4" || r.Done != "The gate opens." {
		t.Errorf("the result: %+v", r)
	}
	var accepted cardwork.Card
	if code := callAsWindow(t, p, "POST", "/api/cards/"+card.ID+"/close", map[string]string{"how": "accepted"}, &accepted); code != http.StatusOK || accepted.Column != cards.Done || accepted.Closed.Result != "PR #4" {
		t.Errorf("accept: %d, %+v", code, accepted)
	}
	if code := callAsWindow(t, p, "POST", "/api/cards/"+card.ID+"/sendback", map[string]string{"words": "more"}, nil); code != http.StatusConflict {
		t.Errorf("a card of Done was sent back: %d, want 409", code)
	}
}

// TestAnOldResultWaitsForTheOperator: a Task that the Overview shows no more
// leaves its card in For you, with the result to accept.
func TestAnOldResultWaitsForTheOperator(t *testing.T) {
	p, _, _ := workCore(t)
	card := addCard(t, p, addCardRequest{Project: "app", Title: "The gate"})
	theTasksOf(t, p, kalfa.StatusClosed, "gone", time.Now().AddDate(0, 0, -overview.ClosedDays-1))
	if _, err := NewClient(p).LinkCard(card.ID, cards.Links{Task: &cards.Task{ID: "feat-gate"}}); err != nil {
		t.Fatal(err)
	}
	got := waitCard(t, p, card.ID, "the old result", stands(cardwork.ForYou))
	if r := got.Work.Result; r == nil || r.Verdict != "holds" || r.Proof != "PR #4" || r.Done != "The gate opens." {
		t.Errorf("the result: %+v", r)
	}
	if v, err := NewClient(p).Overview(context.Background(), true); err != nil || len(v.Projects[0].Tasks) != 0 {
		t.Errorf("the Overview shows the old Task: %+v, %v", v.Projects, err)
	}
	var accepted cardwork.Card
	if code := callAsWindow(t, p, "POST", "/api/cards/"+card.ID+"/close", map[string]string{"how": "accepted"}, &accepted); code != http.StatusOK || accepted.Column != cards.Done || accepted.Closed.Result != "PR #4" {
		t.Errorf("accept: %d, %+v", code, accepted)
	}
}

// TestWhatKalfaReportsIsASign: a close that says its work is done, and a result
// that comes. The session is in its turn all the while, so that nothing else in
// the feed says it.
func TestWhatKalfaReportsIsASign(t *testing.T) {
	for name, report := range map[string]func(c *Client, worker string) error{
		"a close": func(c *Client, worker string) error {
			_, err := c.CloseWhenIdle(worker, &session.Finish{Task: "feat-gate", Text: "PR #4"})
			return err
		},
		"a result": func(c *Client, _ string) error {
			return c.do(http.MethodPost, "/api/results", resultRequest{Agent: "harbour", Text: "Task feat-gate closed"}, nil)
		},
	} {
		t.Run(name, func(t *testing.T) {
			p, _, gate := workCore(t)
			c := NewClient(p)
			theTasks(t, p, kalfa.StatusOpen, "gone")
			worker, err := c.Create(session.Spec{Kind: "agent", Dir: gate})
			if err != nil {
				t.Fatal(err)
			}
			if err := c.Report(context.Background(), worker.ID, agentstate.Report{Event: agentstate.Prompted}); err != nil {
				t.Fatal(err)
			}
			card := addCard(t, p, addCardRequest{Project: "app", Title: "The gate"})
			if _, err := c.LinkCard(card.ID, cards.Links{Task: &cards.Task{ID: "feat-gate"}}); err != nil {
				t.Fatal(err)
			}
			if _, err := c.Overview(context.Background(), true); err != nil { // who owns what is known then
				t.Fatal(err)
			}
			time.Sleep(4 * time.Second) // the reads of the start and the link are over
			theTasks(t, p, kalfa.StatusClosed, "gone")
			if err := report(c, worker.ID); err != nil {
				t.Fatal(err)
			}
			waitCard(t, p, card.ID, "the result", stands(cardwork.ForYou))
		})
	}
}

// TestSendBackFindsTheSession: the Task's own, then the one that started the
// Task, then the main session of the Agent that owns the Project. The Task's own
// gets the words also when the Overview shows the Task no more.
func TestSendBackFindsTheSession(t *testing.T) {
	for _, name := range []string{"the Task's", "an old Task's", "the starter", "the main session", "no shell"} {
		t.Run(name, func(t *testing.T) {
			p, app, gate := workCore(t)
			c := NewClient(p)
			start := func(dir, role string) session.Info {
				t.Helper()
				info, err := c.Create(session.Spec{Kind: "agent", Dir: dir, KalfaAgent: "harbour", KalfaRole: role})
				if err != nil {
					t.Fatal(err)
				}
				// It works, so that the prompt waits where the test can see it.
				if err := c.Report(context.Background(), info.ID, agentstate.Report{Event: agentstate.Prompted}); err != nil {
					t.Fatal(err)
				}
				return info
			}
			want, starter := "", "gone"
			switch name {
			case "no shell": // it would run the words as commands
				shell, err := c.Create(session.Spec{Kind: session.KindShell, Dir: app})
				if err != nil {
					t.Fatal(err)
				}
				starter = shell.ID
			case "the Task's", "an old Task's", "the starter":
				starter = start(app, "").ID
				want = starter
			}
			if name == "the Task's" || name == "an old Task's" {
				want = start(gate, kalfa.RoleWorker).ID
				// Its work was called done, so it was to close after its turn.
				if _, err := c.CloseWhenIdle(want, &session.Finish{Task: "feat-gate", Text: "PR #4"}); err != nil {
					t.Fatal(err)
				}
			}
			card := addCard(t, p, addCardRequest{Project: "app", Title: "The gate"})
			closed := time.Now().Add(-time.Hour)
			if name == "an old Task's" {
				closed = closed.AddDate(0, 0, -overview.ClosedDays-1)
			}
			theTasksOf(t, p, kalfa.StatusClosed, starter, closed)
			if _, err := c.LinkCard(card.ID, cards.Links{Task: &cards.Task{ID: "feat-gate"}}); err != nil {
				t.Fatal(err)
			}
			waitCard(t, p, card.ID, "the result", stands(cardwork.ForYou))

			path := "/api/cards/" + card.ID + "/sendback"
			words := map[string]any{"words": "it squeaks", "size": session.Size{Cols: 90, Rows: 20}}
			if code := call(t, p, "POST", path, words, nil); code != http.StatusForbidden {
				t.Errorf("an agent sent it back: %d, want 403", code)
			}
			if code := callAsWindow(t, p, "POST", path, map[string]string{"words": " "}, nil); code != http.StatusBadRequest {
				t.Errorf("with no words: %d, want 400", code)
			}
			var got cardwork.Card
			if code := callAsWindow(t, p, "POST", path, words, &got); code != http.StatusOK || got.Column != cardwork.InWork || got.SentBack == nil || got.SentBack.Words != "it squeaks" {
				t.Fatalf("send back: %d, %+v", code, got)
			}
			list, err := c.List()
			if err != nil {
				t.Fatal(err)
			}
			for _, s := range list {
				if want == "" && s.KalfaRole == kalfa.RoleMain && s.Size.Cols == 90 {
					want = s.ID
				}
				if gets := s.Waiting != nil && strings.HasPrefix(s.Waiting.First, "The Operator sends a card"); gets != (s.ID == want) {
					t.Errorf("session %s (%s) has the words: %v, want them in %q", s.ID, s.KalfaRole, gets, want)
				}
			}
			if got.SentBack.Session.ID != want || got.Work.Session != want {
				t.Errorf("the card says %s and %s, want %s", got.SentBack.Session.ID, got.Work.Session, want)
			}
		})
	}
}

// TestAMadeCardOverHTTP: its id holds a colon and a Project's name may hold a
// space, so the window escapes it.
func TestAMadeCardOverHTTP(t *testing.T) {
	p, _, gate := workCore(t)
	theTasks(t, p, kalfa.StatusOpen, "gone")
	if _, err := NewClient(p).Create(session.Spec{Kind: "agent", Dir: gate}); err != nil {
		t.Fatal(err)
	}
	got := waitCard(t, p, "task:app:feat-gate", "a Task with no card", stands(cardwork.InWork))
	if !got.Made || got.Title != "Gate" {
		t.Errorf("the card: %+v", got)
	}
	path := "/api/cards/" + url.PathEscape("task:app:feat-gate")
	for _, r := range []struct{ method, path string }{{"GET", path}, {"PUT", path}, {"DELETE", path}, {"POST", path + "/place"}, {"POST", path + "/close"}, {"POST", path + "/back"}, {"POST", path + "/shape"}, {"POST", path + "/links"}, {"DELETE", path + "/mark"}} {
		want := http.StatusConflict
		if r.method == "GET" {
			want = http.StatusOK
		}
		if code := callAsWindow(t, p, r.method, r.path, map[string]string{}, nil); code != want {
			t.Errorf("%s %s: %d, want %d", r.method, r.path, code, want)
		}
	}
}

// TestTheSignsOfAChangedTask: what has the core read kalfa again, and what does
// not.
func TestTheSignsOfAChangedTask(t *testing.T) {
	agent := func(id, project string, state agentstate.State, command string) feed.Session {
		s := feed.Session{Project: project}
		s.ID, s.Status = id, &agentstate.Status{State: state}
		if command != "" {
			s.Tool = &agentwork.Tool{Name: "Bash", Detail: command}
		}
		return s
	}
	card := func(task, project string) cardwork.Card {
		return cardwork.Card{Card: cards.Card{Task: &cards.Task{Project: project, ID: task}}}
	}
	sessions := func(list ...feed.Session) feed.View { return feed.View{Sessions: list} }
	waits := func(id string) feed.View {
		return feed.View{Cards: []cardwork.Card{{Start: &cardwork.Start{State: cardwork.StartWaits, For: id}}}}
	}
	const idle, working, waiting = agentstate.Idle, agentstate.Working, agentstate.Waiting
	shell := feed.Session{Project: "app"}
	closed, made := card("a", "app"), card("a", "app")
	closed.Closed, made.Made = &cards.Closed{}, true
	for name, c := range map[string]struct {
		before, after feed.View
		want          string
	}{
		"nothing":             {sessions(agent("a", "app", idle, "")), sessions(agent("a", "app", idle, "")), ""},
		"a start":             {sessions(), sessions(agent("a", "app", agentstate.Starting, "")), "app"},
		"an end":              {sessions(agent("a", "app", idle, ""), agent("b", "lib", idle, "")), sessions(agent("a", "app", idle, "")), "lib"},
		"a turn that ends":    {sessions(agent("a", "app", working, "")), sessions(agent("a", "app", idle, "")), "app"},
		"a question":          {sessions(agent("a", "app", working, "")), sessions(agent("a", "app", waiting, "")), "app"},
		"an answer":           {sessions(agent("a", "app", waiting, "")), sessions(agent("a", "app", working, "")), ""},
		"a turn that begins":  {sessions(agent("a", "app", idle, "")), sessions(agent("a", "app", working, "")), ""},
		"a command of kalfa":  {sessions(agent("a", "app", working, "cd x && kalfa task start \"g\"")), sessions(agent("a", "app", working, "")), "app"},
		"that still runs":     {sessions(agent("a", "app", working, "")), sessions(agent("a", "app", working, "kalfa task close")), ""},
		"another command":     {sessions(agent("a", "app", working, "kalfa memory search x")), sessions(agent("a", "app", working, "")), ""},
		"in no Project":       {sessions(), sessions(agent("a", "", idle, "")), ""},
		"a shell":             {sessions(), sessions(shell), ""},
		"a link":              {feed.View{}, feed.View{Cards: []cardwork.Card{card("a", "app"), closed, made}}, "app"},
		"the same link":       {feed.View{Cards: []cardwork.Card{card("a", "app")}}, feed.View{Cards: []cardwork.Card{card("a", "app")}}, ""},
		"a wait for a Task":   {feed.View{}, waits("task:lib:a"), "lib"},
		"a wait for a card":   {feed.View{}, waits("c1"), ""},
		"a closed card":       {feed.View{}, feed.View{Cards: []cardwork.Card{closed}}, ""},
		"a card that is made": {feed.View{}, feed.View{Cards: []cardwork.Card{made}}, ""},
	} {
		got := slices.Sorted(maps.Keys(signsOf(c.after).changedSince(signsOf(c.before))))
		if s := strings.Join(got, " "); s != c.want {
			t.Errorf("%s: %q, want %q", name, s, c.want)
		}
	}
}

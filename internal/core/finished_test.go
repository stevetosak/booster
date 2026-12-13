package core

import (
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

// TestFinishedSessions: a worker whose close says that its work is done is
// among the finished ones, also in the next core, until the Operator looks at
// the session that got its result or takes the row away.
func TestFinishedSessions(t *testing.T) {
	dir, noFocus := coreDir(t), func(any, string) {}
	p, srv, info := startCoreAt(t, dir, noFocus)
	c := NewClient(p)
	start := func(role, by string) string {
		t.Helper()
		s, err := c.Create(session.Spec{Kind: session.KindClaude, Dir: dir, KalfaAgent: "shop", KalfaRole: role, StartedBy: by})
		if err != nil {
			t.Fatal(err)
		}
		return s.ID
	}
	main := start(kalfa.RoleMain, "")
	windows := listen(t, info)
	rows := func(want ...string) func(event) bool {
		return func(e event) bool {
			var got []string
			for _, f := range e.Finished {
				got = append(got, f.Finished.Text+"→"+f.For)
			}
			return e.Type == "feed" && slices.Equal(got, want)
		}
	}
	// end closes a worker in its turn, which ends then.
	end := func(id string, finished *session.Finish) {
		t.Helper()
		if err := c.Report(t.Context(), id, agentstate.Report{Event: agentstate.Prompted}); err != nil {
			t.Fatal(err)
		}
		if d, err := c.CloseWhenIdle(id, finished); err != nil || !d.Queued {
			t.Fatalf("the close: %+v, %v", d, err)
		}
		if err := c.Report(t.Context(), id, agentstate.Report{Event: agentstate.Finished}); err != nil {
			t.Fatal(err)
		}
	}
	gone := func(id string) func(event) bool {
		return func(e event) bool {
			return e.Type == "feed" && !slices.ContainsFunc(e.Sessions, func(s struct {
				ID, Name, Project, Branch string
				Status                    *agentstate.Status
			}) bool {
				return s.ID == id
			})
		}
	}

	old := start(kalfa.RoleWorker, main)
	end(old, nil)
	if e := windows.until("the end of a worker that says nothing", gone(old)); len(e.Finished) != 0 {
		t.Errorf("it has a row: %+v", e.Finished)
	}
	worker := start(kalfa.RoleWorker, main)
	if _, err := c.CloseWhenIdle(worker, &session.Finish{Task: "cart"}); err == nil || !strings.Contains(err.Error(), "bad finish") {
		t.Errorf("a finish with no text: %v", err)
	}
	end(worker, &session.Finish{Task: "cart", Text: "cart merged"})
	windows.until("the row", rows("cart merged→"+main))
	srv.Stop()

	p, _, info = startCoreAt(t, dir, noFocus)
	c = NewClient(p)
	main = start(kalfa.RoleMain, "") // this host keeps no session list
	windows = listen(t, info)
	windows.until("the row in the next core", rows("cart merged→"+main))
	time.Sleep(1100 * time.Millisecond) // a look in the first second is the window's own
	windows.send(`{"type":"focus","session":"` + main + `","again":true}`)
	other := start(kalfa.RoleWorker, main)
	end(other, &session.Finish{Task: "shelf", Text: "shelf merged"})
	windows.until("both rows, with the window that had the focus before", rows("cart merged→"+main, "shelf merged→"+main))

	windows.send(`{"type":"focus","session":""}`)
	windows.send(`{"type":"focus","session":"` + main + `"}`)
	windows.until("the row that is too new for a look", rows("shelf merged→"+main))
	for range 2 { // the second finds none
		req, _ := http.NewRequest(http.MethodDelete, "http://"+info.Addr+"/api/finished/"+other+"?token="+info.Token, nil)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("take away: %s", resp.Status)
		}
	}
	windows.until("no row", rows())
}

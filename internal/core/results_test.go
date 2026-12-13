package core

import (
	"bytes"
	"log"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/results"
	"github.com/stevetosak/booster/internal/session"
)

// logged is the log of a core that runs on.
type logged struct {
	mu  sync.Mutex
	out bytes.Buffer
}

func (l *logged) Write(b []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.out.Write(b)
}

func (l *logged) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.out.String()
}

// TestResults: what kalfa leaves reaches the windows with the session that it
// waits for, the next core has it, and the next prompt there takes it away.
func TestResults(t *testing.T) {
	var out logged
	log.SetOutput(&out)
	defer log.SetOutput(os.Stderr)
	dir, noFocus := coreDir(t), func(any, string) {}
	p, srv, info := startCoreAt(t, dir, noFocus)
	c := NewClient(p)
	for _, bad := range [][3]string{{"", "", "private words"}, {"No Agent", "", "private words"}, {"shop", "", "  "}} {
		if err := c.Result(bad[0], bad[1], bad[2]); err == nil || !strings.Contains(err.Error(), "invalid result") {
			t.Errorf("%q: %v", bad, err)
		}
	}
	if err := c.Result("shop", "gone", "private words:\nTask fix-cart closed"); err != nil {
		t.Fatal(err)
	}
	one := func(want results.Waiting) func(event) bool {
		return func(e event) bool {
			if e.Type != "feed" || len(e.Results) != 1 {
				return false
			}
			got := e.Results[0]
			got.ID = ""
			return got == want
		}
	}
	want := results.Waiting{Agent: "shop", Main: true, Text: "private words: Task fix-cart closed"}
	listen(t, info).until("the result", one(want))
	srv.Stop()

	p, _, info = startCoreAt(t, dir, noFocus)
	c = NewClient(p)
	windows := listen(t, info)
	windows.until("the result in the next core", one(want))
	main, err := c.Create(session.Spec{Kind: session.KindClaude, Dir: dir, KalfaAgent: "shop", KalfaRole: kalfa.RoleMain})
	if err != nil {
		t.Fatal(err)
	}
	want.Session = main.ID
	windows.until("the main session that gets it", one(want))
	if err := c.Report(t.Context(), main.ID, agentstate.Report{Event: agentstate.Prompted}); err != nil {
		t.Fatal(err)
	}
	windows.until("no result after the prompt", func(e event) bool { return e.Type == "feed" && len(e.Results) == 0 })
	if strings.Contains(out.String(), "private") {
		t.Errorf("the log has the text: %s", out.String())
	}
}

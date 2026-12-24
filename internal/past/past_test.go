package past

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

var noon = time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)

func worker(id string) session.Info {
	return session.Info{ID: id, Kind: session.KindClaude, Dir: "/src/shop.worktrees/" + id, KalfaAgent: "shop", KalfaRole: kalfa.RoleWorker, StartedBy: "m", Started: noon.Add(-time.Hour)}
}

// ids are the sessions of the Store, each with the agent's own id that it has.
func ids(s *Store) string {
	var out []string
	for _, one := range s.All() {
		out = append(out, one.ID+":"+one.Agent)
	}
	return strings.Join(out, " ")
}

func check(t *testing.T, what, got, want string) {
	t.Helper()
	if got != want {
		t.Errorf("%s: %q, want %q", what, got, want)
	}
}

// TestTheStoreTakesOverTheActivityLog: the first start has every row of the old
// log, a later one those that an older booster added, and the log stays as it
// was, so that an older booster reads it as before.
func TestTheStoreTakesOverTheActivityLog(t *testing.T) {
	dir := t.TempDir()
	logFile, file := filepath.Join(dir, "activity.json"), filepath.Join(dir, "past-sessions.jsonl")
	old, err := activity.Open(logFile)
	if err != nil {
		t.Fatal(err)
	}
	const rows = 150
	for i := range rows {
		old.Now = func() time.Time { return noon.Add(time.Duration(i) * time.Minute) }
		old.Ended(worker("w" + strconv.Itoa(i)))
	}
	done := worker("done")
	done.Finished = &session.Finish{Task: "cart", Text: "merged"}
	old.Ended(done)
	before, err := os.ReadFile(logFile)
	if err != nil {
		t.Fatal(err)
	}

	conversation := func(s Session) string {
		switch s.ID {
		case "w1":
			return "c1"
		case "w2", "w3": // no one knows whose it is
			return "c2"
		}
		return ""
	}
	if added, known := Open(file).TakeOver(old.Sessions(), conversation); added != rows+1 || known != 1 {
		t.Errorf("took over %d, %d known; want %d and 1", added, known, rows+1)
	}
	s := Open(file)
	if n := len(s.All()); n != rows+1 {
		t.Fatalf("%d sessions, want %d", n, rows+1)
	}
	for id, want := range map[string]string{"w1": "c1", "w2": "", "w3": ""} {
		if one, _ := s.Find(id); one.Agent != want {
			t.Errorf("the conversation of %s: %q, want %q", id, one.Agent, want)
		}
	}
	for _, r := range old.Sessions() {
		one, ok := s.Find(r.ID)
		if !ok || one.Dir != r.Dir || one.KalfaAgent != r.KalfaAgent || one.KalfaRole != r.KalfaRole || one.StartedBy != r.StartedBy || !one.Started.Equal(r.Started) || !one.Ended.Equal(r.Ended) {
			t.Errorf("%s: %+v, want %+v", r.ID, one, r)
		}
	}
	if one, _ := s.Find("done"); one.Task != "cart" || one.Verdict != kalfa.Holds || one.Result != "merged" {
		t.Errorf("the finished one: %+v", one)
	}
	if after, _ := os.ReadFile(logFile); !bytes.Equal(before, after) {
		t.Error("the activity log changed")
	}

	// This booster keeps a session itself, then an older one ran for a while.
	live := worker("new")
	live.Agent = "c-new"
	s.Add(Of(live, old.Ended(live).Ended))
	s.Placed("new", Place{Project: "shop"})
	old.Ended(worker("older"))
	if added, _ := s.TakeOver(old.Sessions(), conversation); added != 1 {
		t.Errorf("the second start took over %d, want 1", added)
	}
	if one, _ := Open(file).Find("new"); one.Agent != "c-new" || one.Project != "shop" {
		t.Errorf("what this booster kept: %+v", one)
	}
	if added, _ := Open(file).TakeOver(old.Sessions(), conversation); added != 0 {
		t.Errorf("a start with nothing new took over %d", added)
	}
}

// TestAnOlderBoosterReadsTheFolder: the older one knows these fields of the log
// and no other, and it never opens the Store's file.
func TestAnOlderBoosterReadsTheFolder(t *testing.T) {
	path := filepath.Join(t.TempDir(), "activity.json")
	l, err := activity.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	s := worker("w")
	s.Agent, s.Title, s.Finished = "c", "the cart", &session.Finish{Task: "cart", Text: "merged"}
	l.Ended(s)
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var older struct {
		Sessions []struct {
			ID, Kind, Dir, Name, Title, KalfaAgent, KalfaRole, StartedBy string
			Started, Ended                                               time.Time
			Finished                                                     *struct{ Task, Text string }
		}
		Moves []json.RawMessage
	}
	in := json.NewDecoder(bytes.NewReader(b))
	in.DisallowUnknownFields()
	if err := in.Decode(&older); err != nil || len(older.Sessions) != 1 || older.Sessions[0].ID != "w" {
		t.Errorf("%v, %+v", err, older)
	}
}

func TestTheLastEndOfASessionCounts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "past-sessions.jsonl")
	s := Open(path)
	end := func(id, agent string, at time.Duration) {
		one := worker(id)
		one.Agent = agent
		s.Add(Of(one, noon.Add(at)))
	}
	end("m", "c1", 0)
	end("w", "c2", time.Minute)
	end("m", "c3", 2*time.Minute) // it ran again
	end("m", "c1", 0)             // told late
	s.Settle("w", kalfa.NotMet, "no review yet")
	s.Settle("none", kalfa.Holds, "")
	last := session.Brief{Task: "Draw the shop", Status: "The review comes next", At: noon}
	s.SetBrief("w", &last)
	for _, s := range []*Store{s, Open(path)} {
		check(t, "the sessions", ids(s), "w:c2 m:c3")
		if one, _ := s.Find("w"); one.Brief == nil || *one.Brief != last {
			t.Errorf("what it was about: %+v", one.Brief)
		}
		if one, _ := s.Find("w"); one.Verdict != kalfa.NotMet || one.Result != "no review yet" {
			t.Errorf("what came of it: %+v", one)
		}
	}
}

// TestALineThatCannotBeRead costs no other one, also when a crash cut it.
func TestALineThatCannotBeRead(t *testing.T) {
	path := filepath.Join(t.TempDir(), "past-sessions.jsonl")
	Open(path).Add(Of(worker("a"), noon))
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.WriteString("{\"later\":\"a field of a newer booster\"}\n\n{\"id\":\"cut"); err != nil {
		t.Fatal(err)
	}
	_ = f.Close()
	s := Open(path)
	check(t, "with the broken lines", ids(s), "a:")
	s.Add(Of(worker("b"), noon.Add(time.Minute)))
	check(t, "after the next end", ids(Open(path)), "a: b:")
	if st, err := os.Stat(path); err != nil || st.Mode().Perm() != 0o600 {
		t.Errorf("%v, %v; only the user may read it", st.Mode(), err)
	}
}

func TestNoStore(t *testing.T) {
	var s *Store
	s.Add(Session{ID: "a"})
	s.Placed("a", Place{})
	s.TakeOver([]activity.Session{{ID: "a"}}, nil)
	if _, ok := s.Find("a"); ok || len(s.All()) != 0 {
		t.Error("a nil Store has a session")
	}
}

func TestWhatIsNotKnownOfAPlaceComesFromTheOneBefore(t *testing.T) {
	known := Place{Project: "shop", Branch: "feat/cart", Task: "cart"}
	for name, c := range map[string]struct{ now, want Place }{
		"nothing is known now":                {Place{}, known},
		"git is removing the checkout":        {Place{Project: "shop"}, known},
		"another branch in the same checkout": {Place{Project: "shop", Branch: "feat/rope", Task: "rope"}, Place{Project: "shop", Branch: "feat/rope", Task: "rope"}},
		"another Project":                     {Place{Project: "pier"}, Place{Project: "pier", Task: "cart"}},
	} {
		if got := c.now.Or(known); got != c.want {
			t.Errorf("%s: %+v, want %+v", name, got, c.want)
		}
	}
}

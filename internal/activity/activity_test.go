package activity

import (
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

var noon = time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)

func open(t *testing.T, path string) *Log {
	t.Helper()
	l, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	l.Now = func() time.Time { return noon }
	return l
}

func request(id, verb string, at time.Time) kalfa.Request {
	r := kalfa.Request{ID: id, To: "infra", Created: noon.Add(-time.Hour)}
	r.From.Agent = "work"
	r.Last.Verb, r.Last.By, r.Last.At = verb, "infra", at
	return r
}

// verbs are the moves of the log, as "thread verb".
func verbs(l *Log) (out string) {
	for _, m := range l.Moves() {
		out += m.Thread + " " + m.Verb + "; "
	}
	return out
}

func TestTheLogOutlivesTheCore(t *testing.T) {
	path := filepath.Join(t.TempDir(), "activity.json")
	l := open(t, path)
	info := session.Info{ID: "w", Kind: session.KindClaude, Dir: "/src", Title: "Host doma", WorkName: "A home for doma", KalfaAgent: "infra", KalfaRole: kalfa.RoleWorker, StartedBy: "m", Started: noon.Add(-time.Minute)}
	l.Ended(info)
	l.Saw([]kalfa.Request{request("r", "take", noon)})
	l = open(t, path)
	got := l.Sessions()
	if len(got) != 1 || !got[0].Ended.Equal(noon) {
		t.Fatalf("the sessions: %+v", got)
	}
	if i := got[0].Info(); i.ID != "w" || i.Title != "Host doma" || i.WorkName != "A home for doma" || i.KalfaAgent != "infra" || i.KalfaRole != kalfa.RoleWorker || i.StartedBy != "m" || !i.Started.Equal(info.Started) {
		t.Errorf("the session: %+v", i)
	}
	if got := verbs(l); got != "r request; r take; " {
		t.Errorf("the moves: %s", got)
	}
}

func TestAMoveIsKeptOnceAndStaysWhenTheNextOneComes(t *testing.T) {
	l := open(t, "")
	asked := request("r", "request", noon.Add(-time.Hour+time.Millisecond)) // as kalfa writes it: a moment after created
	l.Saw([]kalfa.Request{asked})
	l.Saw([]kalfa.Request{asked})
	take, answer := noon.Add(-30*time.Minute), noon.Add(-time.Minute)
	l.Saw([]kalfa.Request{request("r", "take", take)})
	l.Saw([]kalfa.Request{request("r", "take", take)})
	l.Saw([]kalfa.Request{request("r", "answer", answer)})
	if got := verbs(l); got != "r request; r take; r answer; " {
		t.Errorf("the moves: %s", got)
	}
}

func TestTheOldAndTheTooManyGo(t *testing.T) {
	path := filepath.Join(t.TempDir(), "activity.json")
	l := open(t, path)
	l.Saw([]kalfa.Request{request("old", "take", noon.Add(-Kept-time.Hour)), request("new", "take", noon)})
	l.Now = func() time.Time { return noon.Add(-Kept - time.Hour) }
	l.Ended(session.Info{ID: "old"})
	l.Now = func() time.Time { return noon }
	for i := range maxSessions + 5 {
		l.Ended(session.Info{ID: strconv.Itoa(i)})
	}
	got := l.Sessions()
	if len(got) != maxSessions || got[0].ID != "5" || got[len(got)-1].ID != strconv.Itoa(maxSessions+4) {
		t.Errorf("%d sessions from %s to %s", len(got), got[0].ID, got[len(got)-1].ID)
	}
	if got := verbs(l); got != "old request; new request; new take; " {
		t.Errorf("the moves: %s", got)
	}
}

func TestABrokenFileIsKeptAside(t *testing.T) {
	path := filepath.Join(t.TempDir(), "activity.json")
	if err := os.WriteFile(path, []byte("{broken"), 0o600); err != nil {
		t.Fatal(err)
	}
	l := open(t, path)
	if len(l.Sessions())+len(l.Moves()) != 0 {
		t.Error("the log is not empty")
	}
	if aside, _ := filepath.Glob(path + ".bad-*"); len(aside) != 1 {
		t.Errorf("files kept aside: %q, want one", aside)
	}
}

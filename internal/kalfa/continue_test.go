package kalfa

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"
)

func ptr[T any](v T) *T { return &v }

func TestElsewhere(t *testing.T) {
	at := func(second int) *time.Time { return ptr(time.Date(2026, 12, 26, 13, 37, second, 0, time.UTC)) }
	const list = `{"schema":2,"syncs":true,"machine":"desk","tasks":[
{"id":"feat-tides","project":"github.com/pier/harbor","agent":"harbor","role":"worker","goal":"The tide table on a phone","doneWhen":"it works","kind":"small","branch":"feat/tides","next":"the hour of now","updated":"2026-12-26T13:37:22.800Z","folder":"/src/harbor","partOf":"winter",
 "from":{"machine":"macbook","synced":"2026-12-26T13:37:22.000Z","said":"2026-12-26T13:37:23.000Z","inWork":true,"session":{"host":"booster","id":"aaaa1111","machine":"macbook"}},
 "code":{"state":"comes","commits":3,"edits":true,"files":4,"untracked":2,"leftOut":1,"made":"2026-12-26T13:37:23.009Z"},
 "session":{"host":"booster","id":"bbbb2222","machine":"desk","state":"asking"},
 "refused":{"reason":"asks","message":"it asks you something"}},
{"id":"winter","project":"github.com/pier/harbor","role":"orchestrator","goal":"Bookings in winter","updated":"2026-12-26T13:37:22.800Z","from":{"machine":"macbook"}},
{"id":"feat-lamp","project":"github.com/pier/light","role":"worker","goal":"The lamp at noon","branch":"feat/lamp","updated":"2026-12-26T13:37:22.800Z","from":{"machine":"macbook","inWork":false},"code":{"state":"held","why":"the secret scan stopped it"}}
],"problems":["a record that cannot be read"]}`
	got, err := prints(t, "agents continue --json", list).Elsewhere(ctx)
	want := Elsewhere{Syncs: true, Machine: "desk", Problems: []string{"a record that cannot be read"}, Works: []WorkElsewhere{
		{
			ID: "feat-tides", Project: "github.com/pier/harbor", Agent: "harbor", Role: RoleWorker, Goal: "The tide table on a phone", Branch: "feat/tides", Next: "the hour of now", Folder: "/src/harbor", PartOf: "winter",
			From:    MachineOfWork{Machine: "macbook", Synced: at(22), Said: at(23), InWork: ptr(true)},
			Code:    &CodeElsewhere{State: CodeComes, Commits: 3, Edits: true, Files: ptr(4), Untracked: 2, LeftOut: 1},
			Session: &SessionBefore{HostSession{HostBooster, "bbbb2222"}, "asking"},
			Refused: &Refusal{Reason: "asks", Message: "it asks you something"},
		},
		{ID: "winter", Project: "github.com/pier/harbor", Role: RoleOrchestrator, Goal: "Bookings in winter", From: MachineOfWork{Machine: "macbook"}},
		{ID: "feat-lamp", Project: "github.com/pier/light", Role: RoleWorker, Goal: "The lamp at noon", Branch: "feat/lamp", From: MachineOfWork{Machine: "macbook", InWork: ptr(false)}, Code: &CodeElsewhere{State: CodeHeld, Why: "the secret scan stopped it"}},
	}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("%v\n got %+v\nwant %+v", err, got, want)
	}
	if got, err := prints(t, "agents continue --json", `{"schema":2,"syncs":false,"tasks":[],"problems":[]}`).Elsewhere(ctx); err != nil || !reflect.DeepEqual(got, Elsewhere{}) {
		t.Errorf("a machine that does not sync: %+v, %v", got, err)
	}
	if got, err := fake(t, `echo "kalfa agents: the Module agents is off" >&2; exit 1`).Elsewhere(ctx); err != nil || got.Syncs {
		t.Errorf("with the Module off: %+v, %v", got, err)
	}
	if _, err := fake(t, `echo "kalfa agents: there is no command 'continue'" >&2; exit 2`).Elsewhere(ctx); !errors.Is(err, ErrOld) {
		t.Errorf("a kalfa from before the command: %v", err)
	}
}

func TestContinueHere(t *testing.T) {
	const args = "agents continue feat-tides --project github.com/pier/harbor --json"
	click := func(c *Client) (Continued, error) { return c.ContinueHere(ctx, "github.com/pier/harbor", "feat-tides") }

	got, err := click(prints(t, args, `{"schema":2,"action":"continue","task":"feat-tides","project":"github.com/pier/harbor","agent":"harbor","role":"worker","from":"macbook","how":"started","session":{"host":"booster","id":"cccc3333","machine":"desk"},"dir":"/src/harbor.worktrees/feat-tides","branch":"feat/tides","code":{"commits":3,"edits":true,"files":4,"untracked":2,"leftOut":0,"kept":"refs/kalfa/kept/feat/tides/1"},"notes":["mine.txt stayed on macbook"]}`))
	want := Continued{From: "macbook", How: HowStarted, Session: HostSession{HostBooster, "cccc3333"}, Notes: []string{"mine.txt stayed on macbook"}}
	want.Code = got.Code
	if c := got.Code; err != nil || !reflect.DeepEqual(got, want) || c == nil || c.Commits != 3 || !c.Edits || *c.Files != 4 || c.Untracked != 2 || c.Kept == "" {
		t.Errorf("%v\n got %+v\nwant %+v", err, got, want)
	}
	// The same click again: it is here, so no machine had it.
	got, err = click(prints(t, args, `{"schema":2,"action":"continue","task":"feat-tides","how":"here","session":{"host":"booster","id":"cccc3333"},"dir":"/d","notes":[]}`))
	if want := (Continued{How: HowHere, Session: HostSession{HostBooster, "cccc3333"}, Notes: []string{}}); err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("the same click again: %+v, %v", got, err)
	}
}

func TestAClickThatIsRefused(t *testing.T) {
	click := func(script string) error {
		t.Helper()
		_, err := fake(t, script).ContinueHere(ctx, "github.com/pier/harbor", "feat-tides")
		return err
	}
	// A reason that booster never heard of is one like the others.
	for _, reason := range []string{"offline", "changes-here", "a-new-one"} {
		var refused *Refusal
		err := click(`echo "kalfa agents continue: no" >&2
echo '{"schema":2,"action":"continue","refused":{"reason":"` + reason + `","message":"why not"}}'; exit 1`)
		if !errors.As(err, &refused) || refused.Reason != reason || refused.Message != "why not" {
			t.Errorf("%s: %v", reason, err)
		}
	}
	for name, c := range map[string]struct {
		script, says string
	}{
		"a fault with no document": {`echo "kalfa agents continue: the disk is full" >&2; exit 1`, "the disk is full"},
		"no document at all":       {`echo done`, "no JSON document"},
		"a session with no name":   {`echo '{"schema":2,"how":"started"}'`, "which session"},
	} {
		var refused *Refusal
		if err := click(c.script); err == nil || errors.As(err, &refused) || !strings.Contains(err.Error(), c.says) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if err := click(`echo "kalfa agents: there is no command 'continue'" >&2; exit 2`); !errors.Is(err, ErrOld) {
		t.Errorf("an old kalfa: %v", err)
	}
}

func TestATaskThatMoved(t *testing.T) {
	c := prints(t, "planner task list --json", `{"schema":2,"tasks":[
{"id":"a","goal":"g","status":"open","started":"2026-12-26","record":"/r","updated":"2026-12-26T10:00:00Z","moved":{"to":"macbook","since":"2026-12-26T19:42:00.000Z","session":{"host":"booster","id":"w1","machine":"desk"}}},
{"id":"b","goal":"g","status":"closed","started":"2026-12-26","record":"/r","updated":"2026-12-26T10:00:00Z","moved":{"to":"macbook","session":{"host":"booster","id":"w2","machine":"desk"}}}]}`)
	got, err := c.Tasks(ctx, t.TempDir())
	if err != nil || len(got) != 2 {
		t.Fatalf("%+v, %v", got, err)
	}
	if want := (Moved{To: "macbook", Since: ptr(time.Date(2026, 12, 26, 19, 42, 0, 0, time.UTC)), Session: HostSession{HostBooster, "w1"}}); !reflect.DeepEqual(*got[0].Moved, want) {
		t.Errorf("%+v, want %+v", *got[0].Moved, want)
	}
	if m := got[1].Moved; m == nil || m.Since != nil {
		t.Errorf("a closed one: %+v", m)
	}
}

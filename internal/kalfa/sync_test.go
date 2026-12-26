package kalfa

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestRunSync(t *testing.T) {
	at := func(minute int) time.Time { return time.Date(2026, 12, 26, 20, minute, 0, 0, time.UTC) }
	ptr := func(t time.Time) *time.Time { return &t }
	for name, c := range map[string]struct {
		doc  string
		want SyncAnswer
	}{
		"in step": {
			`{"schema":2,"syncs":true,"state":"in-step","busy":false,"synced":"2026-12-26T20:01:00.000Z","tried":"2026-12-26T20:01:00.000Z","taken":"2026-12-26T20:00:00.000Z","waiting":0,"old-kalfa-on":["desk"],"changed":["projects/github.com/pier/harbor/tasks/a.md"],"sent":["1a2b"]}`,
			SyncAnswer{Syncs: true, Changed: []string{"projects/github.com/pier/harbor/tasks/a.md"}, Sync: Sync{State: SyncInStep, Synced: ptr(at(1)), Tried: ptr(at(1)), Taken: ptr(at(0)), OldKalfaOn: []string{"desk"}}},
		},
		"another process is at a sync": {
			`{"schema":2,"syncs":true,"state":"waiting","busy":true,"waiting":2,"old-kalfa-on":[]}`,
			SyncAnswer{Syncs: true, Sync: Sync{State: SyncWaiting, Busy: true, Waiting: 2, OldKalfaOn: []string{}}},
		},
		"offline": {
			`{"schema":2,"syncs":true,"state":"offline","reason":"github.com did not answer","busy":false,"waiting":1,"old-kalfa-on":[]}`,
			SyncAnswer{Syncs: true, Sync: Sync{State: SyncOffline, Reason: "github.com did not answer", Waiting: 1, OldKalfaOn: []string{}}},
		},
		"blocked by two texts": {
			`{"schema":2,"syncs":true,"state":"blocked","waiting":1,"block":{"kind":"merge","reason":"two texts","way-out":"join them, then kalfa sync now","since":"2026-12-26T20:00:00.000Z","files":["a.md"]}}`,
			SyncAnswer{Syncs: true, Sync: Sync{State: SyncBlocked, Waiting: 1, OldKalfaOn: []string{}, Block: &SyncBlock{Kind: "merge", Reason: "two texts", WayOut: "join them, then kalfa sync now", Since: at(0), Files: []string{"a.md"}}}},
		},
		"a kind of block from a newer kalfa": {
			`{"schema":2,"syncs":true,"state":"blocked","block":{"kind":"moon","reason":"the moon is full","since":"2026-12-26T20:00:00.000Z"}}`,
			SyncAnswer{Syncs: true, Sync: Sync{State: SyncBlocked, OldKalfaOn: []string{}, Block: &SyncBlock{Kind: BlockOther, Reason: "the moon is full", Since: at(0), Files: []string{}}}},
		},
		"a machine that does not sync": {`{"schema":2,"syncs":false}`, SyncAnswer{}},
	} {
		t.Run(name, func(t *testing.T) {
			got, err := prints(t, "sync run --json --limit 20", c.doc).RunSync(ctx, SyncAsk{Limit: 20 * time.Second})
			if err != nil || !reflect.DeepEqual(got, c.want) {
				t.Errorf("%v\n got %+v\nwant %+v", err, got, c.want)
			}
			got, err = prints(t, "sync state --json", c.doc).SyncState(ctx)
			if err != nil || !reflect.DeepEqual(got, c.want) {
				t.Errorf("its own files: %v\n got %+v\nwant %+v", err, got, c.want)
			}
		})
	}
}

func TestTheLimitOfASyncIsInWholeSeconds(t *testing.T) {
	const off = `{"schema":2,"syncs":false}`
	for args, ask := range map[string]SyncAsk{
		"sync run --json --limit 4 --code": {Code: true, Limit: 4*time.Second + 900*time.Millisecond},
		"sync run --json --limit 1":        {Limit: 10 * time.Millisecond},
	} {
		if _, err := prints(t, args, off).RunSync(ctx, ask); err != nil {
			t.Errorf("%+v: %v", ask, err)
		}
	}
}

func TestASyncThatGivesNoAnswer(t *testing.T) {
	for name, c := range map[string]struct {
		script string
		is     error  // the error that it is
		says   string // or what it says
	}{
		"a kalfa from before the command": {`echo "kalfa sync: there is no command '$2'" >&2; exit 2`, ErrOld, ""},
		"a fault":                         {`echo "kalfa sync $2: the disk is full" >&2; exit 1`, nil, "the disk is full"},
		"a state from a newer kalfa":      {`echo '{"schema":2,"syncs":true,"state":"dreaming"}'`, nil, `"dreaming"`},
		"a block with no word on it":      {`echo '{"schema":2,"syncs":true,"state":"blocked"}'`, nil, "not by what"},
		"no document":                     {`echo done`, nil, "no JSON document"},
	} {
		_, err := fake(t, c.script).RunSync(ctx, SyncAsk{Limit: time.Second})
		if err == nil || c.is != nil && !errors.Is(err, c.is) || !strings.Contains(err.Error(), c.says) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if got, err := fake(t, `echo "kalfa sync: the Module sync is off" >&2; exit 1`).SyncState(ctx); err != nil || got.Syncs {
		t.Errorf("with the Module off: %+v, %v", got, err)
	}
}

package agentwork

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"
)

var noon = time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)

// clock is a time a test moves.
type clock struct{ at time.Time }

func (c *clock) now() time.Time { return c.at }

func (c *clock) after(d time.Duration) time.Time {
	c.at = c.at.Add(d)
	return c.at
}

func newTestLog(saved *Saved) (*Log, *clock) {
	c := &clock{at: noon}
	return newLog(saved, c.now), c
}

func subagent(e Event, id, kind, task string) Report {
	return Report{Subagent: &SubagentReport{Event: e, ID: id, Type: kind, Task: task}}
}

func TestASubagentRunsThenEnds(t *testing.T) {
	l, c := newTestLog(nil)
	take := func(what string, r Report, changed bool, want ...Subagent) {
		t.Helper()
		if got := l.Report(r); got != changed {
			t.Errorf("%s: changed %v, want %v", what, got, changed)
		}
		if got := l.Subagents(); len(got)+len(want) > 0 && !reflect.DeepEqual(got, want) {
			t.Fatalf("%s:\n got %+v\nwant %+v", what, got, want)
		}
	}
	a := Subagent{ID: "a", Type: "Explore", Started: noon}
	take("the start", subagent(Started, "a", "Explore", ""), true, a)
	a.Task = "reads the styles"
	take("its task", subagent(Named, "a", "Explore", "reads\n the styles"), true, a)
	take("its task again", subagent(Named, "a", "", "reads the styles"), false, a)

	c.after(time.Minute)
	b := Subagent{ID: "b", Type: "Plan", Task: "plans", Started: c.at}
	take("a task before the start", subagent(Named, "b", "Plan", "plans"), true, a, b)
	take("the start after it", subagent(Started, "b", "Plan", ""), false, a, b)

	a.Ended = c.after(time.Minute)
	take("the end", subagent(Ended, "a", "Explore", ""), true, a, b)
	c.after(time.Minute)
	take("the end a second time", subagent(Ended, "a", "Explore", "reads the styles"), false, a, b)
	take("a late task", subagent(Named, "a", "Explore", "reads the styles"), false, a, b)
	take("the end of a helper of Claude Code's own", subagent(Ended, "helper", "", ""), false, a, b)

	f := Subagent{ID: "f", Type: "web-fetch", Task: "reads a page", Ended: c.at}
	take("an end that is the first news", subagent(Ended, "f", "web-fetch", "reads a page"), true, a, b, f)

	a.Started, a.Ended = c.after(time.Minute), time.Time{}
	take("a resumed one", subagent(Started, "a", "Explore", ""), true, a, b, f)
}

// TestTheEndOfATurnNamesWhatRuns: an interrupted subagent reports no end, and
// the list at the end of a turn says which ones run.
func TestTheEndOfATurnNamesWhatRuns(t *testing.T) {
	l, c := newTestLog(nil)
	l.Report(subagent(Started, "cut", "Explore", ""))
	l.Report(subagent(Started, "runs", "Explore", ""))
	c.after(time.Second)
	if l.Report(Report{Files: nil}) || len(running(l)) != 2 {
		t.Errorf("a report that says nothing of them ended some: %+v", l.Subagents())
	}
	if !l.Report(Report{Running: []Subagent{{ID: "runs", Task: "goes on"}, {ID: "new", Type: "Plan"}}}) {
		t.Error("no change")
	}
	want := []Subagent{
		{ID: "cut", Type: "Explore", Started: noon, Ended: c.at},
		{ID: "runs", Type: "Explore", Task: "goes on", Started: noon},
		{ID: "new", Type: "Plan", Started: c.at},
	}
	if got := l.Subagents(); !reflect.DeepEqual(got, want) {
		t.Fatalf("\n got %+v\nwant %+v", got, want)
	}
	l.Report(Report{Running: []Subagent{}})
	if got := running(l); len(got) != 0 {
		t.Errorf("%v run after a turn that left none", got)
	}
}

func running(l *Log) (ids []string) {
	for _, s := range l.Subagents() {
		if s.running() {
			ids = append(ids, s.ID)
		}
	}
	return ids
}

func TestOnlyTheLastEndedSubagentsStay(t *testing.T) {
	l, c := newTestLog(nil)
	l.Report(subagent(Started, "runs", "", ""))
	for i := range maxEnded + 2 {
		id := fmt.Sprint(i)
		l.Report(subagent(Started, id, "", ""))
		c.after(time.Second)
		l.Report(subagent(Ended, id, "", ""))
	}
	got := l.Subagents()
	if len(got) != maxEnded+1 || got[0].ID != "runs" || got[1].ID != "2" {
		t.Errorf("%d subagents, the first %+v", len(got), got[:2])
	}
}

func TestFilesStayInTheOrderOfTheirFirstWrite(t *testing.T) {
	l, c := newTestLog(nil)
	l.Report(Report{Files: []string{"/src/a.go", "/src/x/../b.go"}})
	at := c.after(time.Minute)
	if !l.Report(Report{Files: []string{"/src/a.go"}, By: "sub"}) {
		t.Error("a second write changed nothing")
	}
	want := []File{
		{Path: "/src/a.go", First: noon, Last: at, Subagent: "sub"},
		{Path: "/src/b.go", First: noon, Last: noon},
	}
	if got := l.LastWrite(); !got.Equal(at) {
		t.Errorf("the last write was at %v, want %v: the second one of a.go", got, at)
	}
	if got := l.Files(); !reflect.DeepEqual(got, want) || l.FileCount() != 2 {
		t.Fatalf("%d:\n got %+v\nwant %+v", l.FileCount(), got, want)
	}
	for i := range maxFiles {
		c.after(time.Second)
		l.Report(Report{Files: []string{fmt.Sprintf("/src/%d", i)}})
	}
	if got := l.Files(); len(got) != maxFiles || got[0].Path != "/src/0" {
		t.Errorf("%d files, the first %+v", len(got), got[0])
	}
}

func TestUsageIsTheLastOne(t *testing.T) {
	l, _ := newTestLog(nil)
	if l.Usage() != nil || l.Save() != nil {
		t.Errorf("a new log holds %+v, %+v", l.Usage(), l.Save())
	}
	u := Usage{Model: "Opus 5.5", Effort: "xhigh", Context: Context{Tokens: 123_000, Size: 1_000_000, Percent: 41}}
	if !l.Report(Report{Usage: &u}) || l.Report(Report{Usage: &u}) {
		t.Error("the first report must change the log, and the same again must not")
	}
	u.Effort = "changed by the caller"
	if got := l.Usage(); got == nil || got.Effort != "xhigh" || got.Context.Tokens != 123_000 {
		t.Errorf("Usage: %+v", got)
	}
}

// TestASavedLogGoesOn: the next core has the work of the session, and the
// subagents that ran in the program before it are over.
func TestASavedLogGoesOn(t *testing.T) {
	l, c := newTestLog(nil)
	l.Report(Report{Usage: &Usage{Model: "Opus 5.5"}, Files: []string{"/src/a.go"}})
	l.Report(subagent(Started, "a", "Explore", "reads"))
	b, err := json.Marshal(l.Save())
	if err != nil {
		t.Fatal(err)
	}
	var saved Saved
	if err := json.Unmarshal(b, &saved); err != nil {
		t.Fatal(err)
	}
	next := newLog(&saved, func() time.Time { return c.after(time.Hour) })
	want := []Subagent{{ID: "a", Type: "Explore", Task: "reads", Started: noon, Ended: noon.Add(time.Hour)}}
	if got := next.Subagents(); !reflect.DeepEqual(got, want) {
		t.Errorf("subagents\n got %+v\nwant %+v", got, want)
	}
	if u := next.Usage(); u == nil || u.Model != "Opus 5.5" || !reflect.DeepEqual(next.Files(), l.Files()) {
		t.Errorf("usage %+v, files %+v", u, next.Files())
	}
}

func TestCheck(t *testing.T) {
	for _, r := range []Report{{}, {Files: []string{"/a"}}, subagent(Started, "a", "", ""), {Running: []Subagent{{ID: "a"}}}} {
		if err := r.Check(); err != nil {
			t.Errorf("%+v: %v", r, err)
		}
	}
	for _, r := range []Report{{Files: []string{"a"}}, subagent("gone", "a", "", ""), subagent(Ended, "", "", ""), {Running: []Subagent{{}}}} {
		if r.Check() == nil {
			t.Errorf("%+v is let through", r)
		}
	}
	if got := oneLine(strings.Repeat("é", 300)); len([]rune(got)) != maxText || !strings.HasSuffix(got, "…") {
		t.Errorf("a long text became %q", got)
	}
}

// TestNoneRunsIsNotNothingSaid: on the wire the empty list must stay.
func TestNoneRunsIsNotNothingSaid(t *testing.T) {
	for want, r := range map[string]Report{`{}`: {}, `{"running":[]}`: {Running: []Subagent{}}} {
		b, err := json.Marshal(r)
		if err != nil || string(b) != want {
			t.Errorf("%+v is %s, %v; want %s", r, b, err, want)
		}
		if r.Empty() != (want == `{}`) {
			t.Errorf("%s: Empty %v", want, r.Empty())
		}
	}
}

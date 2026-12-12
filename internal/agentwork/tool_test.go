package agentwork

import (
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestTheToolThatRunsNow(t *testing.T) {
	l, c := newTestLog(nil)
	tool := func(e Event, id, name, detail string) Report {
		return Report{Tool: &ToolReport{Event: e, ID: id, Name: name, Detail: detail}}
	}
	take := func(what string, r Report, changed bool, want *Tool) {
		t.Helper()
		if got := l.Report(r); got != changed {
			t.Errorf("%s: changed %v, want %v", what, got, changed)
		}
		if got := l.Tool(); !reflect.DeepEqual(got, want) {
			t.Errorf("%s:\n got %+v\nwant %+v", what, got, want)
		}
		c.after(time.Second)
	}
	long := &Tool{Name: "Bash", Detail: "go test -race ./...", Since: noon}
	take("a start", tool(Started, "1", "Bash", "go test\n  -race ./..."), true, long)
	take("the same start again", tool(Started, "1", "Bash", "go test -race ./..."), false, long)
	edit := &Tool{Name: "Edit", Detail: "/src/a.go", Since: c.at}
	take("a second one beside it", tool(Started, "2", "Edit", "/src/a.go"), true, edit)
	take("the end of the second", tool(Ended, "2", "", ""), true, long)
	take("an end before its start", tool(Ended, "3", "", ""), false, long)
	take("the start that came late", tool(Started, "3", "Write", "/src/b.go"), false, long)
	take("the end of the first", tool(Ended, "1", "", ""), true, nil)

	take("another", tool(Started, "4", "Bash", "sleep 9"), true, &Tool{Name: "Bash", Detail: "sleep 9", Since: c.at})
	if s := l.Save(); s != nil {
		t.Errorf("a running tool is saved for the next core: %+v", s)
	}
	take("the end of the turn", tool(Ended, "", "", ""), true, nil)
	take("the end of a turn with no tool", tool(Ended, "", "", ""), false, nil)

	take("a long command", tool(Started, "5", "Bash", strings.Repeat("x", 300)), true, &Tool{Name: "Bash", Detail: strings.Repeat("x", maxText-1) + "…", Since: c.at})
}

func TestAToolReportIsChecked(t *testing.T) {
	for _, c := range []struct {
		r  ToolReport
		ok bool
	}{
		{ToolReport{Event: Started, ID: "1", Name: "Bash"}, true},
		{ToolReport{Event: Ended, ID: "1"}, true},
		{ToolReport{Event: Ended}, true},
		{ToolReport{Event: Started, Name: "Bash"}, false},
		{ToolReport{Event: Started, ID: "1"}, false},
		{ToolReport{Event: Named, ID: "1", Name: "Bash"}, false},
		{ToolReport{}, false},
	} {
		if err := (Report{Tool: &c.r}).Check(); (err == nil) != c.ok {
			t.Errorf("%+v: %v", c.r, err)
		}
	}
}

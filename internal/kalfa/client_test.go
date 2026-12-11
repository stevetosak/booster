package kalfa

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

// fake is a kalfa that runs script in place of the real one.
func fake(t *testing.T, script string) *Client {
	t.Helper()
	path := filepath.Join(t.TempDir(), "kalfa")
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"+script), 0o755); err != nil {
		t.Fatal(err)
	}
	return &Client{Command: path}
}

// prints is a kalfa that checks its arguments and prints doc.
func prints(t *testing.T, args, doc string) *Client {
	t.Helper()
	return fake(t, `[ "$*" = "`+args+`" ] || { echo "kalfa x: got: $*" >&2; exit 2; }
cat <<'DOC'
`+doc+`
DOC
`)
}

var ctx = context.Background()

func TestTasks(t *testing.T) {
	c := prints(t, "task list --json", `{"schema":1,"tasks":[
{"id":"a","goal":"Build it","status":"closed","branch":"a/b","plan":"docs/plan.md","doneWhen":"x","started":"2026-11-20","closed":"2026-11-21","reconciled":"2026-11-22","record":"/r/a.md","updated":"2026-11-22T10:00:00.000Z","sectionTitles":["One"],"next":"the step"},
{"id":"b","goal":"Start it","status":"open","started":"2026-11-22","record":"/r/b.md","updated":"2026-11-22T10:00:00.000Z","sectionTitles":[]}]}`)
	got, err := c.Tasks(ctx, t.TempDir())
	at := time.Date(2026, 11, 22, 10, 0, 0, 0, time.UTC)
	want := []Task{
		{ID: "a", Goal: "Build it", Status: StatusClosed, Branch: "a/b", Plan: "docs/plan.md", Started: "2026-11-20", Closed: "2026-11-21", Record: "/r/a.md", Updated: at, Next: "the step", SectionTitles: []string{"One"}},
		{ID: "b", Goal: "Start it", Status: StatusOpen, Started: "2026-11-22", Record: "/r/b.md", Updated: at, SectionTitles: []string{}},
	}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("Tasks: %v\n got %+v\nwant %+v", err, got, want)
	}
}

func TestPlans(t *testing.T) {
	c := prints(t, "plan list --json", `{"schema":1,"problems":["p.md: broken"],"plans":[{"path":"docs/plan.md","title":"P","status":"proposed","progress":{"done":1,"open":2,"dropped":1,"total":3},
"next":{"label":"Monitor","line":6,"subItem":{"label":"dashboards","line":7}},"parts":[]}]}`)
	plans, problems, err := c.Plans(ctx, t.TempDir())
	want := []Plan{{Path: "docs/plan.md", Title: "P", Status: "proposed", Progress: Progress{Done: 1, Total: 3},
		Next: &Step{Label: "Monitor", Line: 6, SubItem: &Step{Label: "dashboards", Line: 7}}}}
	if err != nil || !reflect.DeepEqual(plans, want) || !reflect.DeepEqual(problems, []string{"p.md: broken"}) {
		t.Fatalf("Plans: %+v, %q, %v", plans, problems, err)
	}
}

func TestDeferred(t *testing.T) {
	c := prints(t, "defer list --layer personal --json", `{"schema":1,"problems":["x.md: broken"],"items":[{"id":"quiz","layer":"personal","status":"open","summary":"Quiz","created":"2026-11-12","condition":"a week is free"}]}`)
	items, problems, err := c.Deferred(ctx, t.TempDir(), LayerPersonal)
	want := []Deferred{{ID: "quiz", Summary: "Quiz", Created: "2026-11-12", Condition: "a week is free"}}
	if err != nil || !reflect.DeepEqual(items, want) || !reflect.DeepEqual(problems, []string{"x.md: broken"}) {
		t.Fatalf("Deferred: %+v, %q, %v", items, problems, err)
	}
}

func TestAgents(t *testing.T) {
	c := prints(t, "agent list --json", `{"schema":1,"registry":"/r/agents.yaml","problems":["x: no store"],"agents":[
{"name":"infra","store":"github.com/o/infra","repositories":["github.com/o/infra"],"systems":["cluster"]},
{"name":"work","repositories":["github.com/o/app"],"systems":[]}]}`)
	agents, problems, err := c.Agents(ctx, t.TempDir())
	want := []Agent{
		{Name: "infra", Store: "github.com/o/infra", Repositories: []string{"github.com/o/infra"}},
		{Name: "work", Repositories: []string{"github.com/o/app"}},
	}
	if err != nil || !reflect.DeepEqual(agents, want) || !reflect.DeepEqual(problems, []string{"x: no store"}) {
		t.Fatalf("Agents: %+v, %q, %v", agents, problems, err)
	}
}

func TestRunsInTheFolderWithItsEnvironment(t *testing.T) {
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	c := fake(t, `printf '{"schema":1,"tasks":[{"id":"%s","goal":"%s","updated":"2026-11-22T10:00:00Z"}]}' "$(pwd -P)" "$MARK"`)
	c.Env = []string{"MARK=given", "PATH=" + os.Getenv("PATH")}
	got, err := c.Tasks(ctx, dir)
	if err != nil || len(got) != 1 || got[0].ID != dir || got[0].Goal != "given" {
		t.Fatalf("Tasks: %+v, %v", got, err)
	}
}

func TestFaults(t *testing.T) {
	oldNode := "file:///k/dist/kalfa.mjs:261\n`;break}case-2:{s=t?1:2\n      ^\n\nSyntaxError: Unexpected token '??='\n    at Loader\n"
	cases := []struct{ name, script, want string }{
		{"kalfa's own error", "echo \"kalfa task: /r/a.md: the header is not valid\" >&2; echo more >&2; exit 1", "kalfa task list: /r/a.md: the header is not valid"},
		{"a kalfa without --json", "echo \"kalfa task: Unknown option '--json'\" >&2; printf '\\nUsage: …\\n' >&2; exit 2", "kalfa task list: Unknown option '--json'"},
		{"an old Node", "cat >&2 <<'E'\n" + oldNode + "E\nexit 1", "kalfa task list: SyntaxError: Unexpected token '??=' (the Node on the PATH may be too old for kalfa)"},
		{"another Node error", "printf 'node:internal/x:1\\n  throw\\n\\nTypeError: no\\n' >&2; exit 1", "kalfa task list: TypeError: no"},
		{"no message", "exit 7", "kalfa task list: exit status 7"},
		{"no JSON", "echo hello", "kalfa task list printed no JSON document: invalid character 'h' looking for beginning of value"},
		{"another schema", `echo '{"schema":2,"tasks":"changed"}'`, "kalfa task list printed schema 2, this booster reads schema 1"},
		{"no schema", `echo '{"tasks":[]}'`, "kalfa task list printed schema 0, this booster reads schema 1"},
		{"a long message", "printf '%0400d' 0 >&2; exit 1", "kalfa task list: " + strings.Repeat("0", 299) + "…"},
	}
	for _, c := range cases {
		if got, err := fake(t, c.script).Tasks(ctx, t.TempDir()); err == nil || err.Error() != c.want || got != nil {
			t.Errorf("%s:\n got %v\nwant %s", c.name, err, c.want)
		}
	}
	if _, err := (&Client{Command: "no-such-kalfa"}).Tasks(ctx, t.TempDir()); !errors.Is(err, ErrNotInstalled) {
		t.Errorf("no kalfa: %v", err)
	}
	if _, err := fake(t, "echo '{}'").Tasks(ctx, "/nowhere"); err == nil || !strings.Contains(err.Error(), "/nowhere") {
		t.Errorf("no folder: %v", err)
	}
}

func TestAHungKalfaEndsWithItsChildren(t *testing.T) {
	pid := filepath.Join(t.TempDir(), "pid")
	c := fake(t, "sleep 60 & echo $! > "+pid+"; wait")
	c.Timeout = 300 * time.Millisecond
	start := time.Now()
	if _, err := c.Tasks(ctx, t.TempDir()); err == nil || err.Error() != "kalfa task list did not answer within 300ms" {
		t.Fatalf("Tasks: %v", err)
	}
	if took := time.Since(start); took > 3*time.Second {
		t.Errorf("took %s", took)
	}
	b, err := os.ReadFile(pid)
	if err != nil {
		t.Fatal(err)
	}
	if !gone(strings.TrimSpace(string(b))) {
		t.Error("the hung kalfa's child still runs")
	}
}

// gone reports whether the process ends within a second; a zombie counts.
func gone(pid string) bool {
	for range 50 {
		stat, err := os.ReadFile("/proc/" + pid + "/stat")
		if err != nil || strings.Contains(string(stat), ") Z ") {
			return true
		}
		time.Sleep(20 * time.Millisecond)
	}
	return false
}

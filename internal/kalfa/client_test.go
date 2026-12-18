package kalfa

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/proctest"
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
	return fake(t, `[ "$*" = "`+args+`" ] || { echo "kalfa: unknown command '$*'" >&2; exit 2; }
cat <<'DOC'
`+doc+`
DOC
`)
}

var ctx = context.Background()

func TestTasks(t *testing.T) {
	c := prints(t, "planner task list --json", `{"schema":1,"tasks":[
{"id":"a","goal":"Build it","status":"closed","branch":"a/b","plan":"docs/plan.md","doneWhen":"x","started":"2026-11-20","closed":"2026-11-21","reconciled":"2026-11-22","record":"/r/a.md","updated":"2026-11-22T10:00:00.000Z","sectionTitles":["One"],"next":"the step"},
{"id":"b","goal":"Start it","status":"open","started":"2026-11-22","record":"/r/b.md","updated":"2026-11-22T10:00:00.000Z","thread":"r-1","starter":{"host":"booster","id":"s1"},"sectionTitles":[]},
{"id":"c","goal":"Hold it together","status":"open","started":"2026-11-22","record":"/r/c.md","updated":"2026-11-22T10:00:00.000Z","starter":{"host":"booster","id":"s1"},"session":{"host":"booster","id":"o1"},"sectionTitles":[]}]}`)
	got, err := c.Tasks(ctx, t.TempDir())
	at := time.Date(2026, 11, 22, 10, 0, 0, 0, time.UTC)
	want := []Task{
		{ID: "a", Goal: "Build it", DoneWhen: "x", Status: StatusClosed, Branch: "a/b", Plan: "docs/plan.md", Started: "2026-11-20", Closed: "2026-11-21", Record: "/r/a.md", Updated: at, Next: "the step", SectionTitles: []string{"One"}},
		{ID: "b", Goal: "Start it", Status: StatusOpen, Started: "2026-11-22", Record: "/r/b.md", Updated: at, Thread: "r-1", Starter: &HostSession{Host: HostBooster, ID: "s1"}, SectionTitles: []string{}},
		{ID: "c", Goal: "Hold it together", Status: StatusOpen, Started: "2026-11-22", Record: "/r/c.md", Updated: at, Starter: &HostSession{Host: HostBooster, ID: "s1"}, Session: &HostSession{Host: HostBooster, ID: "o1"}, SectionTitles: []string{}},
	}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("Tasks: %v\n got %+v\nwant %+v", err, got, want)
	}
}

func TestTheTimesOfATask(t *testing.T) {
	c := prints(t, "planner task list --json", `{"schema":1,"tasks":[
{"id":"a","goal":"g","status":"closed","started":"2026-12-12","startedAt":"2026-12-12T08:00:00.000Z","closed":"2026-12-12","closedAt":"2026-12-12T10:00:00.000Z","record":"/r","updated":"2026-12-12T10:00:00Z","sectionTitles":["One","Two"],"sectionTimes":[null,"2026-12-12T09:30:00.000Z"]}]}`)
	got, err := c.Tasks(ctx, t.TempDir())
	if err != nil || len(got) != 1 {
		t.Fatalf("Tasks: %+v, %v", got, err)
	}
	at := func(h, m int) time.Time { return time.Date(2026, 12, 12, h, m, 0, 0, time.UTC) }
	if a := got[0]; !a.StartedAt.Equal(at(8, 0)) || !a.ClosedAt.Equal(at(10, 0)) || len(a.SectionTimes) != 2 || a.SectionTimes[0] != nil || !a.SectionTimes[1].Equal(at(9, 30)) {
		t.Errorf("the times: %+v", a)
	}
}

func TestClosing(t *testing.T) {
	c := prints(t, "planner task show --task feat-gate --json", `{"schema":2,"task":{"id":"feat-gate","goal":"g","status":"closed","sections":[],"close":[{"name":"Done when","text":"holds — PR #4"},{"name":"Done","text":"The gate."}]}}`)
	got, err := c.Closing(ctx, t.TempDir(), "feat-gate")
	if want := []Part{{PartDoneWhen, "holds — PR #4"}, {PartDone, "The gate."}}; err != nil || !slices.Equal(got, want) {
		t.Errorf("Closing: %+v, %v, want %+v", got, err, want)
	}
	open := prints(t, "planner task show --task feat-gate --json", `{"schema":2,"task":{"id":"feat-gate","goal":"g","status":"open","sections":[]}}`)
	if got, err := open.Closing(ctx, t.TempDir(), "feat-gate"); err != nil || len(got) != 0 {
		t.Errorf("of an open Task: %+v, %v", got, err)
	}
}

func TestPlans(t *testing.T) {
	c := prints(t, "planner plan list --all --json", `{"schema":1,"problems":["p.md: broken"],"plans":[{"path":"docs/plan.md","title":"P","status":"proposed","progress":{"done":1,"open":2,"dropped":1,"total":3},
"next":{"label":"Monitor","line":6,"subItem":{"label":"dashboards","line":7}},"parts":[{"group":"1. Watch","line":4,"doneWhen":"it is seen","progress":{"done":1,"open":2,"dropped":1,"total":3}}]},
{"path":"docs/old.md","title":"Old","status":"done","progress":{"done":2,"open":0,"dropped":0,"total":2}}]}`)
	plans, problems, err := c.Plans(ctx, t.TempDir())
	want := []Plan{{Path: "docs/plan.md", Title: "P", Status: "proposed", Progress: Progress{Done: 1, Total: 3},
		Next:  &Step{Label: "Monitor", Line: 6, SubItem: &Step{Label: "dashboards", Line: 7}},
		Parts: []PlanPart{{Group: "1. Watch", Progress: Progress{Done: 1, Total: 3}}}},
		{Path: "docs/old.md", Title: "Old", Status: PlanDone, Progress: Progress{Done: 2, Total: 2}}}
	if err != nil || !reflect.DeepEqual(plans, want) || !reflect.DeepEqual(problems, []string{"p.md: broken"}) {
		t.Fatalf("Plans: %+v, %q, %v", plans, problems, err)
	}
}

func TestOnlyAProposedOrActivePlanIsOpen(t *testing.T) {
	for status, want := range map[string]bool{PlanProposed: true, PlanActive: true, PlanDone: false, "abandoned": false} {
		if got := (Plan{Status: status}).Open(); got != want {
			t.Errorf("a Plan that is %s: open %v, want %v", status, got, want)
		}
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
	c := prints(t, "agents list --json", `{"schema":1,"registry":"/r/agents.yaml","problems":["x: no store"],"agents":[
{"name":"infra","store":"github.com/o/infra","repositories":["github.com/o/infra"],"systems":["cluster"]},
{"name":"work","repositories":["github.com/o/app"],"systems":[]},
{"name":"bare","store":"github.com/o/bare","repositories":[],"systems":[]}]}`)
	agents, problems, err := c.Agents(ctx, t.TempDir())
	want := []Agent{
		{Name: "infra", Store: "github.com/o/infra", Repositories: []string{"github.com/o/infra"}, Systems: []string{"cluster"}},
		{Name: "work", Repositories: []string{"github.com/o/app"}, Systems: []string{}},
		{Name: "bare", Store: "github.com/o/bare", Repositories: []string{}, Systems: []string{}},
	}
	if err != nil || !reflect.DeepEqual(agents, want) || !reflect.DeepEqual(problems, []string{"x: no store"}) {
		t.Fatalf("Agents: %+v, %q, %v", agents, problems, err)
	}
}

// TestTheRepositoriesOfAnAgent: what the document has decides, not its number.
func TestTheRepositoriesOfAnAgent(t *testing.T) {
	cases := []struct {
		name, agent string
		want        []string
	}{
		{"with repositories", `"store":"github.com/o/infra","repositories":["github.com/o/infra","github.com/o/charts"]`, []string{"github.com/o/infra", "github.com/o/charts"}},
		{"with an empty list", `"store":"github.com/o/infra","repositories":[]`, []string{}},
		{"without the key its store is the only one", `"store":"github.com/o/infra"`, []string{"github.com/o/infra"}},
		{"without the key and without a store it has none", `"systems":[]`, []string{}},
	}
	for _, c := range cases {
		for _, schema := range []string{"1", "2"} {
			t.Run(c.name+", schema "+schema, func(t *testing.T) {
				k := prints(t, "agents list --json", `{"schema":`+schema+`,"agents":[{"name":"infra",`+c.agent+`}]}`)
				got, _, err := k.Agents(ctx, t.TempDir())
				if err != nil || len(got) != 1 || !reflect.DeepEqual(got[0].Repositories, c.want) {
					t.Errorf("Agents: %+v, %v; want the repositories %q", got, err, c.want)
				}
			})
		}
	}
}

func TestEachDocumentIsReadInSchema1And2(t *testing.T) {
	documents := []struct {
		name, args, body string
		read             func(c *Client, dir string) (id string, err error)
	}{
		{"Tasks", "planner task list", `"tasks":[{"id":"x","updated":"2026-12-13T10:00:00Z"}]`, func(c *Client, dir string) (string, error) {
			got, err := c.Tasks(ctx, dir)
			return only(got, func(t Task) string { return t.ID }), err
		}},
		{"Plans", "planner plan list --all", `"plans":[{"path":"x"}]`, func(c *Client, dir string) (string, error) {
			got, _, err := c.Plans(ctx, dir)
			return only(got, func(p Plan) string { return p.Path }), err
		}},
		{"deferred items", "defer list --layer project", `"items":[{"id":"x"}]`, func(c *Client, dir string) (string, error) {
			got, _, err := c.Deferred(ctx, dir, LayerProject)
			return only(got, func(d Deferred) string { return d.ID }), err
		}},
		{"Agents", "agents list", `"agents":[{"name":"x"}]`, func(c *Client, dir string) (string, error) {
			got, _, err := c.Agents(ctx, dir)
			return only(got, func(a Agent) string { return a.Name }), err
		}},
		{"requests", "agents request list --all", `"requests":[{"id":"x","created":"2026-12-13T10:00:00Z","last":{"at":"2026-12-13T10:00:00Z"}}]`, func(c *Client, dir string) (string, error) {
			got, _, err := c.Requests(ctx, dir)
			return only(got, func(r Request) string { return r.ID }), err
		}},
	}
	for _, d := range documents {
		t.Run(d.name, func(t *testing.T) {
			for _, schema := range []string{"1", "2"} {
				if id, err := d.read(prints(t, d.args+" --json", `{"schema":`+schema+`,`+d.body+`}`), t.TempDir()); err != nil || id != "x" {
					t.Errorf("schema %s: %q, %v", schema, id, err)
				}
			}
			want := "kalfa " + d.args + " printed schema 3, this booster reads schema 1 and 2"
			if id, err := d.read(prints(t, d.args+" --json", `{"schema":3,`+d.body+`}`), t.TempDir()); err == nil || err.Error() != want || id != "" {
				t.Errorf("schema 3: %q, %v; want %s", id, err, want)
			}
		})
	}
}

// only is the id of the one item of a list; none for a list of another length.
func only[T any](items []T, id func(T) string) string {
	if len(items) != 1 {
		return ""
	}
	return id(items[0])
}

func TestRequests(t *testing.T) {
	c := prints(t, "agents request list --all --json", `{"schema":1,"problems":["r-x.yaml: broken"],"requests":[
{"id":"r-1","summary":"Open port 587","from":{"agent":"work","session":{"host":"booster","id":"s1"}},"to":"infra","status":"taken","hops":1,
 "taker":{"host":"booster","id":"s2"},"created":"2026-12-11T10:00:00.000Z","nudged":"2026-12-11T10:00:01.000Z","last":{"verb":"take","by":"infra","at":"2026-12-11T10:05:00.000Z"}},
{"id":"r-2","summary":"A DNS record","from":{"agent":"work"},"to":"infra","status":"open","hops":4,"parent":"r-1","waits":"operator",
 "created":"2026-12-11T10:06:00.000Z","last":{"verb":"request","by":"work","at":"2026-12-11T10:06:00.000Z"}},
{"id":"r-3","summary":"A bucket","from":{"agent":"work"},"to":"infra","status":"done","hops":1,"created":"2026-12-11T09:00:00.000Z","last":{"verb":"done","by":"work","at":"2026-12-11T09:30:00.000Z"}}]}`)
	got, problems, err := c.Requests(ctx, t.TempDir())
	if err != nil || len(got) != 3 || !reflect.DeepEqual(problems, []string{"r-x.yaml: broken"}) {
		t.Fatalf("Requests: %+v, %q, %v", got, problems, err)
	}
	taken, waiting := got[0], got[1]
	if !taken.Live() || !waiting.Live() || got[2].Live() || !got[2].Created.Equal(time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)) {
		t.Errorf("only the thread that is done is not live: %+v", got)
	}
	if taken.From.Agent != "work" || *taken.From.Session != (HostSession{Host: "booster", ID: "s1"}) || *taken.Taker != (HostSession{Host: "booster", ID: "s2"}) ||
		taken.Status != "taken" || taken.Last.Verb != "take" || taken.Last.By != "infra" || !taken.Last.At.Equal(time.Date(2026, 12, 11, 10, 5, 0, 0, time.UTC)) {
		t.Errorf("the taken thread: %+v", taken)
	}
	if waiting.From.Session != nil || waiting.Taker != nil || waiting.Hops != 4 || waiting.Waits != WaitsOperator {
		t.Errorf("the thread that waits for the Operator: %+v", waiting)
	}
}

func TestNudgeRunsWithoutJSONAndSaysWhatItReached(t *testing.T) {
	c := fake(t, `[ "$*" = "agents request nudge" ] || { echo "kalfa agents request: got: $*" >&2; exit 2; }
echo "r-1: typed into infra's main session s2"`)
	out, err := c.Nudge(ctx, t.TempDir())
	if err != nil || out != "r-1: typed into infra's main session s2" {
		t.Fatalf("Nudge: %q, %v", out, err)
	}
	c = fake(t, `echo "kalfa agents request: no Agent registry" >&2; exit 1`)
	if _, err := c.Nudge(ctx, t.TempDir()); err == nil || err.Error() != "kalfa agents request nudge: no Agent registry" {
		t.Errorf("a failed nudge: %v", err)
	}
}

// TestNotes: the places are asked for outside every repository, since a run in a
// project that other machines have is refused those that stay here.
func TestNotes(t *testing.T) {
	const doc = `{"schema":2,"places":[
{"folder":"/","dir":"/home/x/local/notes","shared":false},
{"folder":"/src/harbor","key":"github.com/pier/harbor","dir":"/home/x/shared/projects/github.com/pier/harbor/notes","shared":true}],"problems":["p"]}`
	c := fake(t, `[ "$(pwd) $*" = "/ notes / /src/harbor --json" ] || { echo "got: $(pwd) $*" >&2; exit 2; }
cat <<'DOC'
`+doc+`
DOC
`)
	want := []NotesPlace{{Dir: "/home/x/local/notes"}, {Key: "github.com/pier/harbor", Dir: "/home/x/shared/projects/github.com/pier/harbor/notes", Shared: true}}
	if got, problems, err := c.Notes(ctx, "/", "/src/harbor"); err != nil || !slices.Equal(got, want) || !slices.Equal(problems, []string{"p"}) {
		t.Errorf("Notes: %+v, %v, %v", got, problems, err)
	}
	if got, _, err := prints(t, "notes --all --json", doc).AllNotes(ctx); err != nil || !slices.Equal(got, want) {
		t.Errorf("AllNotes: %+v, %v", got, err)
	}
	if _, _, err := prints(t, "notes /a --json", doc).Notes(ctx, "/a"); err == nil {
		t.Error("two places for one folder: no error")
	}
	if _, _, err := prints(t, "notes --all --json", `{"schema":2,"places":[{"dir":"notes"}]}`).AllNotes(ctx); err == nil {
		t.Error("a place that is no whole path: no error")
	}
	older := fake(t, "echo \"kalfa: 'notes' is no command\" >&2; exit 2")
	if _, _, err := older.Notes(ctx, "/"); err == nil || !strings.Contains(err.Error(), "is no command") {
		t.Errorf("a kalfa without the command: %v", err)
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
		{"kalfa's own error", "echo \"kalfa task: /r/a.md: the header is not valid\" >&2; echo more >&2; exit 1", "kalfa planner task list: /r/a.md: the header is not valid"},
		{"a kalfa without --json", "echo \"kalfa task: Unknown option '--json'\" >&2; printf '\\nUsage: …\\n' >&2; exit 2", "kalfa planner task list: Unknown option '--json'"},
		{"an old Node", "cat >&2 <<'E'\n" + oldNode + "E\nexit 1", "kalfa planner task list: SyntaxError: Unexpected token '??=' (the Node on the PATH may be too old for kalfa)"},
		{"another Node error", "printf 'node:internal/x:1\\n  throw\\n\\nTypeError: no\\n' >&2; exit 1", "kalfa planner task list: TypeError: no"},
		{"no message", "exit 7", "kalfa planner task list: exit status 7"},
		{"no JSON", "echo hello", "kalfa planner task list printed no JSON document: invalid character 'h' looking for beginning of value"},
		{"another schema", `echo '{"schema":3,"tasks":"changed"}'`, "kalfa planner task list printed schema 3, this booster reads schema 1 and 2"},
		{"no schema", `echo '{"tasks":[]}'`, "kalfa planner task list printed schema 0, this booster reads schema 1 and 2"},
		{"a long message", "printf '%0400d' 0 >&2; exit 1", "kalfa planner task list: " + strings.Repeat("0", 299) + "…"},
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
	if _, err := c.Tasks(ctx, t.TempDir()); err == nil || err.Error() != "kalfa planner task list did not answer within 300ms" {
		t.Fatalf("Tasks: %v", err)
	}
	short, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	if _, _, err := fake(t, "sleep 60").Notes(short, "/a", "/b"); err == nil || err.Error() != "kalfa notes did not answer within 1s" {
		t.Errorf("Notes for a caller that waits for less: %v", err)
	}
	if took := time.Since(start); took > 4*time.Second {
		t.Errorf("took %s", took)
	}
	b, err := os.ReadFile(pid)
	if err != nil {
		t.Fatal(err)
	}
	if child, err := strconv.Atoi(strings.TrimSpace(string(b))); err != nil || !proctest.Gone(t, child, time.Second) {
		t.Error("the hung kalfa's child still runs")
	}
}

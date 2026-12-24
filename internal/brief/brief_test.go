package brief

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/transcript"
)

// fakeEnv makes the test binary a stand-in for Claude Code. Its value is a
// folder: the stand-in gives the answer in the file "says" there, or does what
// it says, and appends what it was started with to the file "runs".
const fakeEnv = "BRIEF_FAKE_CLAUDE"

func TestMain(m *testing.M) {
	if dir := os.Getenv(fakeEnv); dir != "" {
		fakeClaude(dir)
	}
	os.Exit(m.Run())
}

type fakeRun struct {
	Args  []string `json:"args"`
	Env   []string `json:"env"`
	Asked question `json:"asked"`
}

func fakeClaude(dir string) {
	run := fakeRun{Args: os.Args[1:], Env: os.Environ()}
	stdin, _ := io.ReadAll(os.Stdin)
	_ = json.Unmarshal(stdin, &run.Asked)
	line, _ := json.Marshal(run)
	f, err := os.OpenFile(filepath.Join(dir, "runs"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		os.Exit(3)
	}
	_, _ = f.Write(append(line, '\n'))
	_ = f.Close()
	for { // a run that waits, until the test says what it answers
		says, _ := os.ReadFile(filepath.Join(dir, "says"))
		switch string(says) {
		case "wait":
			time.Sleep(5 * time.Millisecond)
			continue
		case "crash":
			os.Stderr.Write(stdin)
			os.Exit(1)
		}
		_ = json.NewEncoder(os.Stdout).Encode(map[string]any{"type": "result", "subtype": "success", "result": string(says)})
		os.Exit(0)
	}
}

// noon is when each test begins; its clock stands until the test moves it.
var noon = time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)

const good = `{"task": "Draw a map of the harbor.", "status": "Pick one of two colours; the piers are drawn."}`

// world is a Briefer over sessions that a test changes.
type world struct {
	t   *testing.T
	dir string
	*Briefer

	mu       sync.Mutex
	now      time.Time
	sessions []session.Info
	ends     map[string]transcript.End
	work     map[string]Work
	briefs   map[string]*session.Brief // also of a session that ended
	off      bool
	limits   *agentwork.Limits
}

// newWorld starts none: a test says what is there first, then calls run.
func newWorld(t *testing.T, sessions ...session.Info) *world {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	w := &world{t: t, dir: t.TempDir(), now: noon, sessions: sessions, ends: map[string]transcript.End{}, work: map[string]Work{}, briefs: map[string]*session.Brief{}}
	w.Briefer = New(Options{
		Sessions: func() []session.Info { w.mu.Lock(); defer w.mu.Unlock(); return slices.Clone(w.sessions) },
		Work:     func(s session.Info) Work { w.mu.Lock(); defer w.mu.Unlock(); return w.work[s.ID] },
		Said: func(_ context.Context, s session.Info) (transcript.End, error) {
			w.mu.Lock()
			defer w.mu.Unlock()
			return w.ends[s.ID], nil
		},
		Set: func(id string, b *session.Brief) {
			w.change(func() {
				w.briefs[id] = b
				if i := w.at(id); i >= 0 {
					w.sessions[i].Brief = b
				}
			})
		},
		On:      func() bool { w.mu.Lock(); defer w.mu.Unlock(); return !w.off },
		Limits:  func() *agentwork.Limits { w.mu.Lock(); defer w.mu.Unlock(); return w.limits },
		Program: exe,
		Env:     append(os.Environ(), fakeEnv+"="+w.dir, "ANTHROPIC_API_KEY=k", "GORACE=atexit_sleep_ms=0"), // else a stand-in ends a second late under -race
		Dir:     filepath.Join(w.dir, "runs-here"),
		Now:     func() time.Time { w.mu.Lock(); defer w.mu.Unlock(); return w.now },
	})
	w.says(good)
	return w
}

func (w *world) run() {
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		w.Run(ctx)
	}()
	w.t.Cleanup(func() { cancel(); <-ended })
}

func (w *world) change(what func()) { w.mu.Lock(); defer w.mu.Unlock(); what() }

func (w *world) at(id string) int {
	return slices.IndexFunc(w.sessions, func(s session.Info) bool { return s.ID == id })
}

func (w *world) says(answer string) {
	w.t.Helper()
	next := filepath.Join(w.dir, "next")
	if err := os.WriteFile(next, []byte(answer), 0o600); err != nil {
		w.t.Fatal(err)
	}
	if err := os.Rename(next, filepath.Join(w.dir, "says")); err != nil { // a run reads one or the other
		w.t.Fatal(err)
	}
}

func (w *world) runs() []fakeRun {
	w.t.Helper()
	b, _ := os.ReadFile(filepath.Join(w.dir, "runs"))
	var out []fakeRun
	for line := range bytes.Lines(b) {
		var r fakeRun
		if err := json.Unmarshal(line, &r); err != nil {
			w.t.Fatal(err)
		}
		out = append(out, r)
	}
	return out
}

// names are the sessions that had a run, in turn.
func (w *world) names() []string {
	var out []string
	for _, r := range w.runs() {
		out = append(out, r.Asked.Name)
	}
	return out
}

func (w *world) brief(id string) session.Brief {
	w.mu.Lock()
	defer w.mu.Unlock()
	if b := w.briefs[id]; b != nil {
		return *b
	}
	return session.Brief{}
}

func (w *world) until(what string, is func() bool) {
	w.t.Helper()
	for end := time.Now().Add(10 * time.Second); !is(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			w.t.Fatalf("not within 10 s: %s", what)
		}
	}
}

// stays gives a run that should not come the time to come.
func (w *world) stays(runs int) {
	w.t.Helper()
	time.Sleep(150 * time.Millisecond)
	if got := w.names(); len(got) != runs {
		w.t.Fatalf("%d runs, want %d: %v", len(got), runs, got)
	}
}

// agent is a session with an agent in a state since the beginning of the test.
func agent(id string, state agentstate.State) session.Info {
	s := session.Info{ID: id, Kind: session.KindClaude, Dir: "/src/harbor", Agent: "a-" + id, WorkName: id}
	return in(s, state, noon)
}

func in(s session.Info, state agentstate.State, since time.Time) session.Info {
	s.Status = &agentstate.Status{State: state, Since: since}
	s.Shown = &agentstate.Shown{State: state, Since: since}
	return s
}

func with(s session.Info, b session.Brief) session.Info { s.Brief = &b; return s }

func turns(pairs ...string) transcript.End {
	var e transcript.End
	for i, text := range pairs {
		e.Turns = append(e.Turns, transcript.Turn{Who: []transcript.Who{transcript.You, transcript.Agent}[i%2], Text: text})
	}
	return e
}

var known = session.Brief{Task: "Draw a map of the harbor", Status: "The piers come next", At: noon}

// TestAfterATurn: the run gets what is known of the work and nothing of it stands
// in its arguments, and the session gets the two sentences.
func TestAfterATurn(t *testing.T) {
	w := newWorld(t, with(agent("map", agentstate.Idle), known))
	w.ends["map"] = turns("draw the harbor", "The piers are drawn.\nWhich colour do you want?")
	w.ends["map"] = transcript.End{Turns: w.ends["map"].Turns, Recap: "We draw a map."}
	w.work["map"] = Work{Repository: "harbor", Goal: "Draw a map of the harbor. No boats.", Done: []string{"1", "2", "3", "4", "5", "The piers"}, Next: "The boats", Asked: "a map, please"}
	w.run()
	w.change(func() { w.now = noon.Add(time.Minute) })
	w.Heard("map", agentstate.Report{Event: agentstate.Finished, Text: "The piers are drawn. Which colour do you want?"})
	w.until("the brief", func() bool { return w.brief("map").Status != "" })

	if got, want := w.brief("map"), (session.Brief{Task: "Draw a map of the harbor", Status: "Pick one of two colours; the piers are drawn", At: noon.Add(time.Minute)}); got != want {
		t.Errorf("the brief is %+v, want %+v", got, want)
	}
	r := w.runs()[0]
	want := question{
		Name: "map", Repository: "harbor", State: "idle", Present: known.Task, Goal: "Draw a map of the harbor. No boats.", Asked: "a map, please",
		Done: []string{"2", "3", "4", "5", "The piers"}, Recap: "We draw a map.",
		Prompts: []string{"draw the harbor"}, Said: []string{"The piers are drawn. Which colour do you want?"},
	}
	if a, b := asJSON(r.Asked), asJSON(want); a != b {
		t.Errorf("the run read\n%s, want\n%s", a, b)
	}
	args := strings.Join(r.Args, " ")
	if !strings.Contains(args, "--model haiku") || !strings.Contains(args, "--no-session-persistence") || !strings.Contains(args, "You write the small card") || strings.Contains(args, "piers") {
		t.Errorf("the run's arguments: %s", args)
	}
	if slices.ContainsFunc(r.Env, func(kv string) bool { return strings.HasPrefix(kv, "ANTHROPIC_API_KEY=") }) {
		t.Error("the run had a key for the paid API")
	}
}

func asJSON(v any) string { b, _ := json.Marshal(v); return string(b) }

// TestWhatItAsks: a question in the middle of a turn brings a run too, which
// reads what the agent asks: in words, or as the tool that waits for a yes.
func TestWhatItAsks(t *testing.T) {
	asks := with(agent("text", agentstate.Waiting), known)
	asks.Shown.Question = "Which colour do you want?"
	tool := with(agent("tool", agentstate.Waiting), known)
	tool.Tool = &agentwork.Tool{Name: "Bash", Detail: "npm install\nink"}
	start := with(agent("start", agentstate.Waiting), known)
	start.Shown.Detail = agentstate.AtStart
	w := newWorld(t, asks, tool, start)
	for _, s := range w.sessions {
		w.ends[s.ID] = turns("draw the harbor")
	}
	w.run()
	for _, id := range []string{"text", "tool", "start"} {
		w.Heard(id, agentstate.Report{Event: agentstate.Asked})
	}
	w.until("three runs", func() bool { return len(w.runs()) == 3 })
	got := map[string]string{}
	for _, r := range w.runs() {
		got[r.Asked.Name] = r.Asked.State + ", " + r.Asked.Asks
	}
	for id, want := range map[string]string{"text": "waits, Which colour do you want?", "tool": "waits, Bash: npm install ink", "start": "waits, start"} {
		if got[id] != want {
			t.Errorf("%s: %q, want %q", id, got[id], want)
		}
	}
}

// TestTheFirstOnes: at the start of the core each agent that has none gets one,
// but for one in which nothing was said, and no shell.
func TestTheFirstOnes(t *testing.T) {
	w := newWorld(t, agent("map", agentstate.Idle), with(agent("known", agentstate.Idle), known), session.Info{ID: "shell", Kind: session.KindShell}, agent("empty", agentstate.Idle), agent("task", agentstate.Idle))
	w.ends["map"], w.ends["known"] = turns("draw the harbor"), turns("draw the boats")
	w.work["task"] = Work{Goal: "Count the boats"}
	w.run()
	w.until("two briefs", func() bool { return w.brief("map").Status != "" && w.brief("task").Status != "" })
	w.stays(2)
	if got := w.names(); !slices.Equal(got, []string{"map", "task"}) {
		t.Errorf("runs for %v", got)
	}
}

// TestInTheFirstTurn: the first words come while it still goes on, once.
func TestInTheFirstTurn(t *testing.T) {
	w := newWorld(t)
	w.opts.First = time.Millisecond
	w.run()
	w.change(func() {
		w.sessions = []session.Info{agent("new", agentstate.Working), with(agent("known", agentstate.Working), known)}
		w.ends["new"], w.ends["known"] = turns("draw the harbor"), turns("draw the harbor")
	})
	for _, id := range []string{"new", "known", "gone", "new"} {
		w.Heard(id, agentstate.Report{Event: agentstate.Prompted})
	}
	w.until("its first words", func() bool { return w.brief("new").Task != "" })
	w.Heard("new", agentstate.Report{Event: agentstate.Prompted})
	w.stays(1)
}

// TestLook: words that are old for what the agent did since are written again,
// and others are not.
func TestLook(t *testing.T) {
	for _, c := range []struct {
		name string
		s    session.Info
		at   time.Duration // of the look, after noon
		want bool
	}{
		{"it works, and the words are young", with(agent("s", agentstate.Working), known), time.Minute, false},
		{"it works, and they are old", with(agent("s", agentstate.Working), known), lookAgain, true},
		{"it began another turn since", in(with(agent("s", ""), known), agentstate.Working, noon.Add(time.Second)), 2 * time.Second, true},
		{"it is at rest since", with(agent("s", agentstate.Idle), known), time.Hour, false},
		{"it stopped with no report, as after Esc", in(with(agent("s", ""), known), agentstate.Idle, noon.Add(time.Second)), time.Minute, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			w := newWorld(t, c.s)
			w.ends["s"] = turns("draw the harbor")
			w.now = noon.Add(c.at)
			w.run()
			if come := w.Look("s"); come != c.want || w.Look("gone") {
				t.Errorf("it says that new words come: %v", come)
			}
			if !c.want {
				w.stays(0)
				return
			}
			w.until("new words", func() bool { return w.brief("s").At.Equal(noon.Add(c.at)) })
			w.Look("s")
			w.stays(1)
		})
	}
}

// TestAfterAFault: a run that fails changes nothing, a look does not repeat it at
// once, and no word of the talk is in the log.
func TestAfterAFault(t *testing.T) {
	var logged bytes.Buffer
	log.SetOutput(&logged)
	defer log.SetOutput(os.Stderr)
	for _, says := range []string{"crash", "The harbor is done.", `{"task": "Draw the harbor", "status": ""}`} {
		w := newWorld(t, with(agent("s", agentstate.Working), known))
		w.ends["s"] = turns("draw the harbor")
		w.says(says)
		w.now = noon.Add(time.Hour)
		w.run()
		w.Look("s")
		w.until("the run", func() bool { return len(w.runs()) == 1 })
		w.stays(1)
		w.Look("s")
		w.stays(1)
		if got := w.brief("s"); got != (session.Brief{}) {
			t.Errorf("after %q the session has %+v", says, got)
		}
		w.change(func() { w.now = w.now.Add(lookAgain) })
		w.says(good)
		w.Look("s")
		w.until("new words", func() bool { return w.brief("s").Status != "" })
	}
	if got := logged.String(); strings.Count(got, "keeps what it has") != 3 || strings.Contains(strings.ToLower(got), "harbor") {
		t.Errorf("the log says\n%s", got)
	}
}

// TestTheLine: one run at a time, a look goes before the others, and a session
// that waits twice has one run.
func TestTheLine(t *testing.T) {
	var all []session.Info
	for _, id := range []string{"a", "b", "c", "d"} {
		all = append(all, with(agent(id, agentstate.Idle), known))
	}
	w := newWorld(t, all...)
	for _, s := range all {
		w.ends[s.ID] = turns("draw the harbor")
	}
	w.says("wait")
	w.run()
	w.Heard("a", agentstate.Report{Event: agentstate.Finished})
	w.until("the first run", func() bool { return len(w.runs()) == 1 })
	for _, id := range []string{"b", "c", "b", "d"} {
		w.Heard(id, agentstate.Report{Event: agentstate.Finished})
	}
	w.change(func() { w.sessions[3] = in(w.sessions[3], agentstate.Working, noon.Add(time.Second)) })
	for id, want := range map[string]bool{"a": true, "d": true, "gone": false} { // its run goes on; it waits; there is none
		if got := w.Look(id); got != want {
			t.Errorf("new words come for %s: %v", id, got)
		}
	}
	w.stays(1)
	w.says(good)
	w.until("four runs", func() bool { return len(w.runs()) == 4 })
	w.stays(4)
	if got := w.names(); !slices.Equal(got, []string{"a", "d", "b", "c"}) {
		t.Errorf("runs for %v", got)
	}
}

// TestItEndedMeanwhile: a worker ends with its last turn, before the run for that
// turn, and its row stays with the last words.
func TestItEndedMeanwhile(t *testing.T) {
	w := newWorld(t, with(agent("a", agentstate.Idle), known), with(agent("worker", agentstate.Idle), known))
	w.ends["a"], w.ends["worker"] = turns("wait"), turns("draw the harbor")
	w.says("wait")
	w.run()
	w.Heard("a", agentstate.Report{Event: agentstate.Finished})
	w.until("the first run", func() bool { return len(w.runs()) == 1 })
	w.Heard("worker", agentstate.Report{Event: agentstate.Finished, Text: "All is drawn."})
	w.change(func() { w.sessions = w.sessions[:1] })
	w.says(good)
	w.until("its last words", func() bool { return w.brief("worker").Status != "" })
	if got := w.runs()[1].Asked.Said; !slices.Equal(got, []string{"All is drawn."}) {
		t.Errorf("the run read %v", got)
	}
}

// TestTheSwitch: off takes the words away, since they would stay as they are; on
// again brings new ones. Near a limit of the account none is written, and what
// waits comes later.
func TestTheSwitch(t *testing.T) {
	w := newWorld(t, with(agent("map", agentstate.Idle), known))
	w.ends["map"] = turns("draw the harbor")
	w.off = true
	w.run()
	w.until("no brief", func() bool { w.mu.Lock(); defer w.mu.Unlock(); return w.sessions[0].Brief == nil })
	w.Heard("map", agentstate.Report{Event: agentstate.Finished})
	w.stays(0)
	w.change(func() { w.off, w.limits = false, &agentwork.Limits{SevenDay: &agentwork.Window{Percent: 96}} })
	w.Changed()
	if w.Look("map") {
		t.Error("near the limit it says that new words come")
	}
	w.stays(0)
	w.change(func() { w.limits = nil })
	w.Changed()
	w.until("new words", func() bool { return w.brief("map").Status != "" })
}

func TestSentencesIn(t *testing.T) {
	for _, c := range []struct {
		answer string
		want   sentences
		ok     bool
	}{
		{good, sentences{"Draw a map of the harbor", "Pick one of two colours; the piers are drawn"}, true},
		{"```json\n{\"task\": \"\", \"status\": \"Run `make map`,\\n then **look**.\"}\n```", sentences{"", "Run make map, then look"}, true},
		{`{"task": "Draw", "status": "Which colour?"} I hope it helps.`, sentences{"Draw", "Which colour?"}, true},
		{`{"task": "Draw", "status": "` + strings.Repeat("a", 200) + `"}`, sentences{"Draw", strings.Repeat("a", maxSentence-1) + "…"}, true},
		{`{"task": "Draw", "status": " . "}`, sentences{"Draw", ""}, false},
		{"Draw a map; pick a colour.", sentences{}, false},
		{`{"task": 7}`, sentences{}, false},
		{"} {", sentences{}, false},
		{"", sentences{}, false},
	} {
		if got, ok := sentencesIn(c.answer); got != c.want || ok != c.ok {
			t.Errorf("%q: %+v, %v; want %+v, %v", c.answer, got, ok, c.want, c.ok)
		}
	}
}

// TestSaid: the last three texts of one side, and the report's own where the
// transcript has it not yet.
func TestSaid(t *testing.T) {
	talk := turns("one", "First.", "two", "", "three", "Second.", "four", "Third.").Turns
	for _, c := range []struct {
		who  transcript.Who
		last string
		want []string
	}{
		{transcript.You, "", []string{"two", "three", "four"}},
		{transcript.Agent, "Third.", []string{"First.", "Second.", "Third."}},
		{transcript.Agent, "Fourth\nand last.", []string{"Second.", "Third.", "Fourth and last."}},
	} {
		if got := said(talk, c.who, c.last, 300, 600); !slices.Equal(got, c.want) {
			t.Errorf("%s with %q: %q, want %q", c.who, c.last, got, c.want)
		}
	}
	long := strings.Repeat("a", 900)
	if got := said(turns("", long, "", long+"b").Turns, transcript.Agent, "", 300, 600); len(got) != 2 || len(got[0]) != 405 || len(got[1]) != 905 {
		t.Errorf("of two long ones the newest has the most room: %d and %d bytes", len(got[0]), len(got[1]))
	}
}

// TestWhatIsOld: once the agent said something after them, a run does not read
// the next step, and it reads the recap as an earlier one.
func TestWhatIsOld(t *testing.T) {
	end := turns("draw the harbor", "The boats are drawn.")
	end.Recap = "The boats come next."
	old := end
	old.IsOld = true
	for _, c := range []struct {
		name string
		end  transcript.End
		want question
	}{
		{"nothing said yet", transcript.End{}, question{Next: "The boats"}},
		{"a recap at the end", end, question{Recap: end.Recap}},
		{"more said since", old, question{Earlier: end.Recap}},
	} {
		w := newWorld(t, agent("s", agentstate.Idle))
		w.ends["s"], w.work["s"] = c.end, Work{Goal: "Draw a map", Next: "The boats"}
		q, ok := w.questionOf(t.Context(), w.sessions[0])
		if got := (question{Next: q.Next, Recap: q.Recap, Earlier: q.Earlier}); !ok || asJSON(got) != asJSON(c.want) {
			t.Errorf("%s: %v, %s", c.name, ok, asJSON(got))
		}
	}
}

func TestWorkIn(t *testing.T) {
	if got := WorkIn(overview.Tasks{}, nil, session.Info{Dir: "/src/harbor"}); asJSON(got) != asJSON(Work{Repository: "harbor"}) {
		t.Errorf("a session of which kalfa knows nothing: %+v", got)
	}
}

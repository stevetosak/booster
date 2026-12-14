package naming

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// fakeEnv makes the test binary a stand-in for Claude Code. Its value is a
// folder: the stand-in gives the answer in the file "says" there, or does what
// it says, and appends what it was started with to the file "runs".
const fakeEnv = "NAMING_FAKE_CLAUDE"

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

// world is a Namer over sessions that a test changes.
type world struct {
	t   *testing.T
	dir string
	*Namer

	mu       sync.Mutex
	sessions []session.Info
	work     map[string]string // what kalfa says
	off      bool
	limits   *agentwork.Limits
	sets     int
}

func newWorld(t *testing.T, sessions ...session.Info) *world {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	w := &world{t: t, dir: t.TempDir(), sessions: sessions, work: map[string]string{}}
	w.Namer = New(Options{
		Sessions: func() []session.Info {
			w.mu.Lock()
			defer w.mu.Unlock()
			return slices.Clone(w.sessions)
		},
		WorkNames: func([]session.Info, []project.Detail) map[string]string {
			w.mu.Lock()
			defer w.mu.Unlock()
			return maps.Clone(w.work)
		},
		Set: func(id, name string) {
			w.change(func() {
				w.sets++
				w.sessions[w.at(id)].WorkName = name
			})
		},
		On:      func() bool { w.mu.Lock(); defer w.mu.Unlock(); return !w.off },
		Limits:  func() *agentwork.Limits { w.mu.Lock(); defer w.mu.Unlock(); return w.limits },
		Program: exe,
		Env:     append(os.Environ(), fakeEnv+"="+w.dir, "ANTHROPIC_API_KEY=k"),
		Dir:     filepath.Join(w.dir, "names"),
	})
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		w.Run(ctx, make(chan feed.View))
	}()
	t.Cleanup(func() { cancel(); <-ended })
	return w
}

// change changes the world, and the namer looks at it.
func (w *world) change(f func()) {
	w.mu.Lock()
	f()
	w.mu.Unlock()
	w.Changed()
}

func (w *world) at(id string) int {
	return slices.IndexFunc(w.sessions, func(s session.Info) bool { return s.ID == id })
}

func (w *world) says(answer string) {
	w.t.Helper()
	// Renamed into its place, so that no run reads a half of it.
	tmp := filepath.Join(w.dir, "says.new")
	if err := os.WriteFile(tmp, []byte(answer), 0o600); err != nil {
		w.t.Fatal(err)
	}
	if err := os.Rename(tmp, filepath.Join(w.dir, "says")); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) prompt(id, text string) {
	w.Heard(id, agentstate.Report{Event: agentstate.Prompted, Prompt: text}, true)
}

func (w *world) runs() []fakeRun {
	w.t.Helper()
	b, _ := os.ReadFile(filepath.Join(w.dir, "runs"))
	var out []fakeRun
	for line := range strings.Lines(string(b)) {
		var r fakeRun
		if json.Unmarshal([]byte(line), &r) != nil {
			break // a line that is being written
		}
		out = append(out, r)
	}
	return out
}

func (w *world) until(what string, is func() bool) {
	w.t.Helper()
	for end := time.Now().Add(20 * time.Second); !is(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			w.t.Fatalf("%s: not in 20 s", what)
		}
	}
}

func (w *world) called(id, want string) {
	w.t.Helper()
	w.until("session "+id+" is called "+want, func() bool {
		w.mu.Lock()
		defer w.mu.Unlock()
		return w.sessions[w.at(id)].Called() == want
	})
}

// ended waits until so many runs have ended.
func (w *world) ended(runs int) {
	w.t.Helper()
	w.until("the runs", func() bool {
		w.Namer.mu.Lock()
		defer w.Namer.mu.Unlock()
		return len(w.runs()) >= runs && !w.running
	})
}

// stays checks that no more runs start in a while.
func (w *world) stays(runs int) {
	w.t.Helper()
	w.Changed()
	time.Sleep(150 * time.Millisecond)
	if n := len(w.runs()); n != runs {
		w.t.Fatalf("%d runs, want %d", n, runs)
	}
}

func claude(id, role string) session.Info {
	return session.Info{ID: id, Kind: session.KindClaude, Dir: "/src/harbor", KalfaRole: role, Title: "First title"}
}

const aPrompt = "Draw the map of the harbor"

// TestTheOrderOfTheSources: the Operator's name, then the card, Task or thread,
// then what the Operator asked; else the program's title.
func TestTheOrderOfTheSources(t *testing.T) {
	shell := session.Info{ID: "sh", Kind: session.KindShell, Dir: "/src/harbor", Title: "top"}
	w := newWorld(t, claude("m", kalfa.RoleMain), claude("w", kalfa.RoleWorker), claude("own", ""), claude("tied", ""), shell)
	w.says("Harbor map")
	w.change(func() { w.work = map[string]string{"w": "Open the gate", "tied": "Lost mail"} })
	for _, id := range []string{"m", "w", "own", "tied", "sh"} {
		w.prompt(id, aPrompt)
	}
	w.called("w", "Open the gate")
	w.called("tied", "Lost mail")
	w.called("m", "Harbor map")
	w.called("own", "Harbor map")
	w.stays(2)
	w.called("sh", "top")

	// The Operator's name stands, and no run starts behind it; once it is
	// emptied, the one that waited does.
	w.change(func() { w.sessions[0].Name = "My session" })
	w.says("Ferry times")
	w.prompt("m", "Now the times of the ferry")
	w.stays(2)
	w.called("m", "My session")
	w.change(func() { w.sessions[0].Name = "" })
	w.called("m", "Ferry times")

	// kalfa names the work anew, and then says nothing of it: a worker keeps the
	// name, and a session of the Operator's goes by their prompts again.
	w.change(func() { w.work["w"] = "Close the gate" })
	w.called("w", "Close the gate")
	w.change(func() { w.work = nil })
	w.called("tied", "Ferry times")
	w.stays(4)
	w.called("w", "Close the gate")
}

// TestWhatARunGets: the last prompts, the present name and the end of the
// answer, on standard input; no tool, no key, and nothing private in its
// arguments.
func TestWhatARunGets(t *testing.T) {
	w := newWorld(t, claude("m", kalfa.RoleMain))
	w.says("Harbor map")
	w.prompt("m", "/plan Draw   the map\nof the harbor")
	w.called("m", "Harbor map")
	w.ended(1)
	w.Heard("m", agentstate.Report{Event: agentstate.Finished, Text: strings.Repeat("x", 5000) + " Shall I draw the piers?"}, false)
	w.says("=")
	w.prompt("m", "yes, "+strings.Repeat("with every pier ", 500)+"and its name")
	w.ended(2)
	runs := w.runs()
	first, second := runs[0], runs[1]
	if q := first.Asked; q.Repository != "harbor" || q.Present != "" || len(q.Before) != 0 || q.Prompt != aPrompt {
		t.Errorf("the first question: %+v", q)
	}
	q := second.Asked
	if q.Present != "Harbor map" || !slices.Equal(q.Before, []string{aPrompt}) || len([]rune(q.Agent)) != maxAnswer || !strings.HasSuffix(q.Agent, "Shall I draw the piers?") {
		t.Errorf("the second question: %+v", q)
	}
	if n := len([]rune(q.Prompt)); n > maxPrompt+3 || !strings.HasPrefix(q.Prompt, "yes, with") || !strings.HasSuffix(q.Prompt, "and its name") {
		t.Errorf("a long prompt has %d characters: %q", n, q.Prompt)
	}
	args := strings.Join(second.Args, " ")
	if i := slices.Index(second.Args, "--tools"); i < 0 || second.Args[i+1] != "" || strings.Contains(args, "harbor") || strings.Contains(args, "pier") || !slices.Contains(second.Args, "--no-session-persistence") {
		t.Errorf("the arguments: %q", second.Args)
	}
	if slices.Contains(second.Env, "ANTHROPIC_API_KEY=k") {
		t.Error("the run has a key of the paid API")
	}
}

// TestWhatStartsNoRun: a prompt that a program typed, one that says nothing, and
// the agent's answer.
func TestWhatStartsNoRun(t *testing.T) {
	w := newWorld(t, claude("m", kalfa.RoleMain), claude("r", kalfa.RoleRequest))
	w.says("Harbor map")
	w.Heard("m", agentstate.Report{Event: agentstate.Prompted, Prompt: "kalfa worker result: the gate is open now"}, false)
	for _, text := range []string{"", "yes", "continue", "/compact", "go on please"} {
		w.prompt("m", text)
	}
	w.Heard("m", agentstate.Report{Event: agentstate.Finished, Text: "It is done, and the gate is open."}, false)
	w.prompt("r", aPrompt) // a request session of which kalfa says nothing yet
	w.stays(0)
	w.called("m", "First title")
}

// TestAFailureChangesNothing, also not in the log, where no word of a prompt, an
// answer or a name stands.
func TestAFailureChangesNothing(t *testing.T) {
	var out bytes.Buffer
	log.SetOutput(&out)
	defer log.SetOutput(os.Stderr)
	w := newWorld(t, claude("m", kalfa.RoleMain))
	w.says("Harbor map")
	w.prompt("m", aPrompt)
	w.called("m", "Harbor map")
	w.ended(1)
	for i, answer := range []string{"crash", "", "The work is now on the piers of the harbor, so a fitting name is this", "=", "-"} {
		w.says(answer)
		w.prompt("m", "Now draw the piers too")
		w.ended(i + 2)
	}
	w.stays(6) // no second try for one prompt
	w.called("m", "Harbor map")
	if w.sets != 1 {
		t.Errorf("the name was set %d times", w.sets)
	}
	if said := strings.ToLower(out.String()); strings.Contains(said, "harbor") || strings.Contains(said, "pier") || strings.Count(said, "session m keeps its name") != 5 {
		t.Errorf("the log: %s", out.String())
	}
}

// TestNoRunNearALimitOrWhenOff: the prompt waits and its run comes with the
// plan; switched off, a name made from prompts goes and that of a Task stays.
func TestNoRunNearALimitOrWhenOff(t *testing.T) {
	for _, limits := range []*agentwork.Limits{{FiveHour: &agentwork.Window{Percent: 95}}, {SevenDay: &agentwork.Window{Percent: 99}}} {
		w := newWorld(t, claude("m", kalfa.RoleMain))
		w.says("Harbor map")
		w.change(func() { w.limits = limits })
		w.prompt("m", aPrompt)
		w.stays(0)
		w.change(func() {
			w.limits = &agentwork.Limits{FiveHour: &agentwork.Window{Percent: 94}, SevenDay: &agentwork.Window{Percent: 20}}
		})
		w.called("m", "Harbor map")
	}

	w := newWorld(t, claude("m", kalfa.RoleMain), claude("w", kalfa.RoleWorker))
	w.says("Harbor map")
	w.change(func() { w.work = map[string]string{"w": "Open the gate"} })
	w.prompt("m", aPrompt)
	w.called("m", "Harbor map")
	w.ended(1)
	w.change(func() { w.off = true })
	w.called("m", "First title")
	w.prompt("m", "Now the times of the ferry")
	w.stays(1)
	w.called("w", "Open the gate")
}

// TestOneRunAtATime: the prompts that come while it runs make one more run.
func TestOneRunAtATime(t *testing.T) {
	w := newWorld(t, claude("a", kalfa.RoleMain), claude("b", ""))
	w.says("wait")
	w.prompt("a", aPrompt)
	w.until("a run", func() bool { return len(w.runs()) == 1 })
	w.prompt("a", "Now draw the piers too")
	w.prompt("a", "And the names of them")
	w.prompt("b", "The times of the ferry")
	w.stays(1)
	w.says("Harbor map")
	w.ended(3)
	w.stays(3)
}

// TestAnotherConversation: after /clear the name stays, and the next run gets
// nothing of the talk before.
func TestAnotherConversation(t *testing.T) {
	w := newWorld(t, claude("m", kalfa.RoleMain))
	w.says("Harbor map")
	w.prompt("m", aPrompt)
	w.Heard("m", agentstate.Report{Event: agentstate.Finished, Text: "Done."}, false)
	w.called("m", "Harbor map")
	w.ended(1)
	w.Heard("m", agentstate.Report{Event: agentstate.Started, Agent: "another"}, false)
	w.stays(1)
	w.called("m", "Harbor map")
	w.says("Ferry times")
	w.prompt("m", "The times of the ferry")
	w.called("m", "Ferry times")
	if q := w.runs()[1].Asked; len(q.Before) != 0 || q.Agent != "" || q.Present != "Harbor map" {
		t.Errorf("the question after /clear: %+v", q)
	}
}

func TestNameIn(t *testing.T) {
	for answer, want := range map[string]string{
		"Harbor map": "Harbor map", " Harbor map.\n": "Harbor map", `"Harbor map"`: "Harbor map", "harbor map": "Harbor map",
		"Name: Harbor map": "Harbor map", "Session name: harbor map": "Harbor map", "= Harbor map": "Harbor map", "Harbor map\n\nIt fits.": "Harbor map",
		"iOS build": "iOS build", "Карта на пристаништето": "Карта на пристаништето",
		"=": "", "==": "", "-": "", " =\n": "", "=\nIt still fits": "",
	} {
		if got, ok := nameIn(answer); got != want || !ok {
			t.Errorf("%q: %q, %v; want %q", answer, got, ok, want)
		}
	}
	for _, answer := range []string{"", " \n", `""`, "Name:", strings.Repeat("long ", 10)} {
		if got, ok := nameIn(answer); ok {
			t.Errorf("%q gives the name %q", answer, got)
		}
	}
}

func TestFirstWords(t *testing.T) {
	for text, want := range map[string]string{
		"Open the gate":          "Open the gate",
		"Open  the\ngate":        "Open the gate",
		"Open the gate, please.": "Open the gate…",
		"Openthegateatthepier":   "Openthegateatth…",
	} {
		if got := firstWords(text, 16); got != want {
			t.Errorf("%q: %q, want %q", text, got, want)
		}
	}
}

package sorter

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/headless"
	"github.com/stevetosak/booster/internal/project"
)

// fakeEnv makes the test binary a stand-in for Claude Code. Its value is a
// folder: the stand-in does what the file "does" in it says, and appends what
// it was started with to the file "runs".
const fakeEnv = "SORTER_FAKE_CLAUDE"

func TestMain(m *testing.M) {
	if dir := os.Getenv(fakeEnv); dir != "" {
		fakeClaude(dir)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

type fakeRun struct {
	Args  []string `json:"args"`
	Env   []string `json:"env"`
	Dir   string   `json:"dir"`
	PID   int      `json:"pid"`
	Stdin string   `json:"stdin"`
}

func fakeClaude(dir string) {
	stdin, _ := io.ReadAll(os.Stdin)
	at, _ := os.Getwd()
	run, _ := json.Marshal(fakeRun{Args: os.Args[1:], Env: os.Environ(), Dir: at, PID: os.Getpid(), Stdin: string(stdin)})
	f, err := os.OpenFile(filepath.Join(dir, "runs"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		os.Exit(3)
	}
	_, _ = f.Write(append(run, '\n'))
	_ = f.Close()
	does, _ := os.ReadFile(filepath.Join(dir, "does"))
	switch string(does) {
	case "hang":
		time.Sleep(time.Minute)
	case "crash":
		os.Stderr.Write(stdin) // an error output that quotes the cards
		os.Exit(1)
	default:
		os.Stdout.Write(does)
	}
}

// success is what Claude Code prints for an answer.
func success(answer string) string {
	return `{"type":"result","subtype":"success","is_error":false,"num_turns":3,"total_cost_usd":0.5,"result":"","structured_output":` + answer + `}`
}

// world is a Sorter over a folder of cards, with the stand-in as its Claude
// Code.
type world struct {
	t      *testing.T
	dir    string
	deck   *cards.Store
	sorter *Sorter
	places cards.Places
	stop   func()

	mu  sync.Mutex
	off bool
}

func newWorld(t *testing.T, after time.Duration) *world {
	t.Helper()
	w := &world{t: t, dir: t.TempDir()}
	w.does(success(`{"cards":[],"topics":[]}`))
	w.start(after)
	t.Cleanup(func() { w.stop() })
	return w
}

// start is a core that starts in the folder.
func (w *world) start(after time.Duration, set ...func(*Options)) {
	w.t.Helper()
	exe, err := os.Executable()
	if err != nil {
		w.t.Fatal(err)
	}
	w.deck = cards.New(w.dir, w.places, func() { w.sorter.Changed() })
	opts := Options{
		Cards:    w.deck,
		Projects: func() (project.Overview, error) { return project.Overview{}, nil },
		After:    after,
		On: func() bool {
			w.mu.Lock()
			defer w.mu.Unlock()
			return !w.off
		},
		Program: exe,
		Env:     append(os.Environ(), fakeEnv+"="+w.dir, "ANTHROPIC_API_KEY=k"),
		Dir:     filepath.Join(w.dir, "sort"),
	}
	for _, s := range set {
		s(&opts)
	}
	w.sorter = New(opts)
	if err := w.deck.Load(); err != nil {
		w.t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		w.sorter.Run(ctx)
	}()
	w.stop = sync.OnceFunc(func() { cancel(); <-ended })
}

func (w *world) does(what string) {
	w.t.Helper()
	if err := os.WriteFile(filepath.Join(w.dir, "does"), []byte(what), 0o600); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) add(text string) cards.Card {
	w.t.Helper()
	c, err := w.deck.Add(cards.Draft{Project: "harbor", Text: text, Context: "the Board"})
	if err != nil {
		w.t.Fatal(err)
	}
	return c
}

func (w *world) runs() []fakeRun {
	w.t.Helper()
	b, _ := os.ReadFile(filepath.Join(w.dir, "runs"))
	var out []fakeRun
	for line := range strings.Lines(string(b)) {
		var r fakeRun
		if err := json.Unmarshal([]byte(line), &r); err != nil {
			break // a line that is being written
		}
		out = append(out, r)
	}
	return out
}

// until waits for something that a sort does.
func (w *world) until(what string, is func() bool) {
	w.t.Helper()
	for end := time.Now().Add(20 * time.Second); !is(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			w.t.Fatalf("%s: not in 20 s; %+v", what, w.sorter.State())
		}
	}
}

// ended waits until so many runs have ended.
func (w *world) ended(runs int) {
	w.t.Helper()
	w.until(strconv.Itoa(runs)+" runs", func() bool { return len(w.runs()) >= runs && !w.sorter.State().Running })
}

// stays checks that no more runs start in a while.
func (w *world) stays(runs int) {
	w.t.Helper()
	time.Sleep(300 * time.Millisecond)
	if n := len(w.runs()); n != runs {
		w.t.Fatalf("%d runs, want %d", n, runs)
	}
}

// logged is what the log says while f runs.
func logged(t *testing.T, f func()) string {
	t.Helper()
	var b bytes.Buffer
	log.SetOutput(&b)
	defer log.SetOutput(os.Stderr)
	f()
	return b.String()
}

// TestSortsOnceAfterTheLastNote: by itself, some time after the last new note,
// with the answer applied; then nothing is new, also for the next core.
func TestSortsOnceAfterTheLastNote(t *testing.T) {
	const after = 2 * time.Second // longer than a slow machine takes for the lines up to the sort
	w := newWorld(t, after)
	if st := w.sorter.State(); !reflect.DeepEqual(st, State{}) {
		t.Errorf("with no card: %+v", st)
	}
	a := w.add("the mail has no pier")
	b := w.add("the mail has no date")
	w.does(success(`{"cards":[{"id":"` + a.ID + `","title":"The pier in the mail","topic":"Mail"},{"id":"` + b.ID + `","title":"The date in the mail","topic":"Mail"}],"topics":[{"name":"Mail","about":"what guests get"}]}`))
	if st := w.sorter.State(); st.Last != nil || st.Next == nil || !st.Next.Equal(b.Notes[0].Written.Add(after)) {
		t.Errorf("before the sort: %+v", st)
	}
	w.ended(1)
	st := w.sorter.State()
	if st.Last == nil || st.Last.Before(b.Notes[0].Written.Add(after)) || st.Next != nil || st.Failed != nil {
		t.Errorf("after the sort: %+v", st)
	}
	for _, c := range w.deck.List() {
		if c.Title == "" || c.Topic != w.deck.Topics()[0].ID || c.Column != cards.Inbox {
			t.Errorf("a sorted card: %+v", c)
		}
	}
	w.stays(1)
	w.stop()
	w.start(after)
	w.stays(1)
	if again := w.sorter.State(); again.Last == nil || !again.Last.Equal(*st.Last) || again.Next != nil {
		t.Errorf("the next core: %+v, want the last sort of %v", again, st.Last)
	}
}

// TestTheWaitOutlivesTheCore: it counts from the last note, not from the start
// of the core.
func TestTheWaitOutlivesTheCore(t *testing.T) {
	w := newWorld(t, time.Hour)
	c := w.add("the gate sticks")
	w.stop()
	w.does(success(`{"cards":[{"id":"` + c.ID + `","title":"The gate sticks"}],"topics":[]}`))
	w.start(time.Since(c.Notes[0].Written) + 2*time.Second)
	w.stays(0)
	w.ended(1)
	w.stays(1)
}

// TestANoteDuringASort waits for the next one; one sort runs at a time.
func TestANoteDuringASort(t *testing.T) {
	w := newWorld(t, 50*time.Millisecond)
	w.does("hang")
	first := w.add("the gate sticks")
	w.until("a run", func() bool { return len(w.runs()) == 1 })
	second := w.add("paint the pier")
	if err := w.sorter.Now(); !errors.Is(err, ErrRunning) {
		t.Errorf("Now while a sort runs: %v", err)
	}
	if st := w.sorter.State(); !st.Running || st.Next != nil {
		t.Errorf("while it runs: %+v", st)
	}
	w.stays(1)
	w.does(success(`{"cards":[{"id":"` + first.ID + `","title":"First"},{"id":"` + second.ID + `","title":"Second"}],"topics":[]}`))
	// The run that hangs gets a kill, as at its timeout.
	if err := syscall.Kill(-w.runs()[0].PID, syscall.SIGKILL); err != nil {
		t.Fatal(err)
	}
	w.ended(2) // the second note is younger than the run that failed
	if strings.Contains(w.runs()[0].Stdin, second.ID) || !strings.Contains(w.runs()[1].Stdin, first.ID) || !strings.Contains(w.runs()[1].Stdin, second.ID) {
		t.Error("the runs did not get the cards that were new for them")
	}
	if st := w.sorter.State(); st.Failed != nil || st.Last == nil {
		t.Errorf("after both: %+v", st)
	}
}

// TestASortThatFails changes no card, says why without the words of a card, and
// is not tried again before a new note comes.
func TestASortThatFails(t *testing.T) {
	const words = "the heron stands on the fog bell"
	for name, c := range map[string]struct{ does, why string }{
		"hangs":             {"hang", "Claude Code did not answer in 3s"},
		"crashes":           {"crash", "Claude Code ended before it answered"},
		"says nothing":      {"", "Claude Code's answer has another form"},
		"no JSON":           {"Sorry! " + words, "Claude Code's answer has another form"},
		"another form":      {success(`{"cards":[{"id":"x","titel":"` + words + `"}],"topics":[]}`), "Claude Code's answer has another form"},
		"no answer":         {`{"type":"result","subtype":"success","is_error":false,"result":"` + words + `"}`, "Claude Code's answer has another form"},
		"other cards":       {success(`{"cards":[{"id":"` + words + `","title":"x"}],"topics":[]}`), "its answer has none of the new cards"},
		"no login":          {`{"type":"result","subtype":"success","is_error":true,"api_error":"no_credential","result":"` + words + `"}`, "Claude Code is not logged in"},
		"the plan's limit":  {`{"type":"result","subtype":"success","is_error":true,"api_error_status":429,"result":"` + words + `"}`, "the limit of your Claude plan is reached"},
		"no service":        {`{"type":"result","subtype":"success","is_error":true,"api_error_status":529,"result":"` + words + `"}`, "Claude does not answer now (529)"},
		"its own fault":     {`{"type":"result","subtype":"error_max_structured_output_retries","is_error":true,"result":"` + words + `"}`, "Claude Code failed: error max structured output retries"},
		"a fault in prose":  {`{"type":"result","subtype":"success","is_error":true,"api_error":"` + words + `"}`, "Claude Code failed"},
		"not even a result": {`{"type":"system","text":"` + words + `"}`, "Claude Code's answer has another form"},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t, 0)
			w.stop()
			w.start(50*time.Millisecond, func(o *Options) {
				if name == "hangs" {
					o.Timeout = 3 * time.Second
				}
			})
			w.does(c.does)
			var before []cards.Card
			said := logged(t, func() {
				w.add(words)
				before = w.deck.List()
				w.ended(1)
				w.until("the failure", func() bool { return w.sorter.State().Failed != nil })
				w.stays(1)
				w.stop()
			})
			st := w.sorter.State()
			if st.Failed.Why != c.why {
				t.Errorf("why: %q, want %q", st.Failed.Why, c.why)
			}
			if st.Next == nil || !st.Next.Equal(st.Failed.At.Add(firstPause)) || st.Last != nil {
				t.Errorf("after it: %+v", st)
			}
			if after := w.deck.List(); !reflect.DeepEqual(after, before) || len(w.deck.Topics()) != 0 {
				t.Errorf("the cards changed: %+v", after)
			}
			for _, word := range strings.Fields(words)[1:] {
				if len(word) > 3 && strings.Contains(said, word) {
					t.Errorf("the log has a word of the card: %s", said)
				}
			}
		})
	}
}

// TestAnotherTry comes with a new note, or after a pause that grows.
func TestAnotherTry(t *testing.T) {
	w := newWorld(t, 50*time.Millisecond)
	w.does("crash")
	c := w.add("the gate sticks")
	w.ended(1)
	w.stays(1)
	w.add("paint the pier")
	w.ended(2)
	w.until("the second failure", func() bool {
		st := w.sorter.State()
		return st.Failed != nil && st.Next != nil && st.Next.Sub(st.Failed.At) == 2*firstPause
	})
	w.does(success(`{"cards":[{"id":"` + c.ID + `","title":"The gate"}],"topics":[]}`))
	w.stays(2)
	if err := w.sorter.Now(); err != nil {
		t.Fatal(err)
	}
	w.ended(3)
	w.until("a sort", func() bool { st := w.sorter.State(); return st.Failed == nil && st.Last != nil && st.Next == nil })
	if err := w.sorter.Now(); !errors.Is(err, ErrNothing) {
		t.Errorf("Now with nothing new: %v", err)
	}
	for fails, want := range map[int]time.Duration{1: time.Hour, 2: 2 * time.Hour, 5: 16 * time.Hour, 6: 24 * time.Hour, 900: 24 * time.Hour} {
		if got := pause(fails); got != want {
			t.Errorf("the pause after %d failures: %v, want %v", fails, got, want)
		}
	}
}

// TestSwitchedOff: it never starts by itself, and does when it is asked to.
func TestSwitchedOff(t *testing.T) {
	w := newWorld(t, 20*time.Millisecond)
	w.mu.Lock()
	w.off = true
	w.mu.Unlock()
	c := w.add("the gate sticks")
	w.does(success(`{"cards":[{"id":"` + c.ID + `","title":"The gate"}],"topics":[]}`))
	w.stays(0)
	if st := w.sorter.State(); st.Next != nil {
		t.Errorf("switched off, the next sort is at %v", st.Next)
	}
	if err := w.sorter.Now(); err != nil {
		t.Fatal(err)
	}
	w.ended(1)
	w.add("paint the pier")
	w.stays(1)
	w.mu.Lock()
	w.off = false
	w.mu.Unlock()
	w.sorter.Changed()
	w.ended(2)
}

// TestTheRun: it stands in an empty folder with the Projects beside it, reads
// only, leaves no transcript, pays nothing, and has nothing of a card where
// another program could see it.
func TestTheRun(t *testing.T) {
	w := newWorld(t, 0)
	w.stop()
	dirs := map[string]string{"harbor": t.TempDir(), "ledger": t.TempDir()}
	w.start(0, func(o *Options) {
		o.Projects = func() (project.Overview, error) {
			return project.Overview{Projects: []project.Detail{
				{Project: project.Project{Name: "harbor", Dir: dirs["harbor"]}}, {Project: project.Project{Name: "ledger", Dir: dirs["ledger"]}},
			}}, nil
		}
		o.Choice = func() headless.Choice { return headless.Choice{Model: "haiku"} }
	})
	const words = "the heron stands on the fog bell"
	c := w.add(words)
	w.does(success(`{"cards":[{"id":"` + c.ID + `","title":"The heron"}],"topics":[]}`))
	if err := w.sorter.Now(); err != nil {
		t.Fatal(err)
	}
	w.ended(1)
	run := w.runs()[0]
	has := func(want ...string) {
		t.Helper()
		for i := range run.Args {
			if slices.Equal(run.Args[i:min(i+len(want), len(run.Args))], want) {
				return
			}
		}
		t.Errorf("the run has no %q", want)
	}
	has("-p")
	has("--restricted", "--strict-mcp-config", "--tools", "Read,Grep,Glob,Bash", "--permission-mode", "dontAsk")
	has("--model", "haiku", "--effort", Default.Effort)
	has("--safe-mode")
	has("--no-session-persistence")
	has("--add-dir", dirs["harbor"])
	if slices.Contains(run.Args, dirs["ledger"]) {
		t.Error("the run may read a Project with no new card")
	}
	if strings.Contains(strings.Join(slices.Concat(run.Args, run.Env), "\n"), "heron") || slices.Contains(run.Env, "ANTHROPIC_API_KEY=k") {
		t.Error("the arguments or the environment have a card's words, or a key")
	}
	if !strings.Contains(run.Stdin, words) {
		t.Error("the run did not get the card")
	}
	if left, err := os.ReadDir(run.Dir); err != nil || len(left) != 0 || filepath.Base(run.Dir) != "sort" {
		t.Errorf("the run's folder %s: %v, %v", run.Dir, left, err)
	}
}

// twoHomes has the Project harbor in the home that the other machines get, and the
// others in the one that stays.
type twoHomes struct{ dir string }

func (twoHomes) Version() string { return "1" }
func (h twoHomes) Ask(context.Context) (cards.Answer, error) {
	return cards.Answer{Layout: cards.Layout{
		Homes: []cards.Home{
			{Project: "harbor", Key: "host/harbor", Folder: cards.Folder{Dir: filepath.Join(h.dir, "shared"), Key: "host/harbor", Shared: true}},
			{Project: "ledger", Key: "host/ledger", Folder: cards.Folder{Dir: filepath.Join(h.dir, "local"), Key: "host/ledger"}},
		},
		Rest: cards.Folder{Dir: filepath.Join(h.dir, "rest")},
	}}, nil
}

// TestARunForEachKind: the cards that go to the other machines have a run of their
// own, which gets no word, no folder and no name of the others; a kind with nothing
// new has none. What another machine wrote is sorted only by hand.
func TestARunForEachKind(t *testing.T) {
	w := newWorld(t, 0)
	w.stop()
	w.places = twoHomes{t.TempDir()}
	dirs := map[string]string{"harbor": t.TempDir(), "ledger": t.TempDir()}
	const soon = 100 * time.Millisecond
	set := func(o *Options) {
		o.Projects = func() (project.Overview, error) {
			return project.Overview{Projects: []project.Detail{
				{Project: project.Project{Name: "harbor", Dir: dirs["harbor"]}}, {Project: project.Project{Name: "ledger", Dir: dirs["ledger"]}},
			}}, nil
		}
	}
	w.start(0, set)
	draft := func(project, text string) cards.Card {
		c, err := w.deck.Add(cards.Draft{Project: project, Text: text, Context: "the page of " + project, Of: project})
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	a, b := draft("harbor", "the heron"), draft("ledger", "the invoice")
	if _, err := w.deck.Shape(b.ID, cards.Shape{TopicName: new("Money of the ledger")}); err != nil {
		t.Fatal(err)
	}
	w.stop()
	answer := func(ids ...string) string {
		var list []string
		for _, id := range ids {
			list = append(list, `{"id":"`+id+`","title":"Sorted"}`)
		}
		return success(`{"cards":[` + strings.Join(list, ",") + `],"topics":[]}`)
	}
	w.does(answer(a.ID, b.ID)) // each run also answers for the card that it did not get
	w.start(soon, set)
	w.ended(2)
	w.stays(2)
	shared, rest := w.runs()[0], w.runs()[1]
	for _, text := range []string{"ledger", "invoice", "Money", dirs["ledger"], b.ID} {
		if strings.Contains(shared.Stdin, text) || slices.Contains(shared.Args, text) {
			t.Errorf("the run over the cards that go away gets %q", text)
		}
	}
	if !strings.Contains(shared.Stdin, "heron") || !strings.Contains(rest.Stdin, "invoice") || strings.Contains(rest.Stdin, "heron") {
		t.Errorf("the runs got %s and %s", shared.Stdin, rest.Stdin)
	}
	if n := w.deck.News(); n.All != 0 {
		t.Errorf("after it %+v", n)
	}

	// Only one kind is new.
	draft("ledger", "a receipt")
	w.ended(3)
	w.stays(3)
	if run := w.runs()[2]; strings.Contains(run.Stdin, "heron") {
		t.Error("a kind with nothing new has a run")
	}

	// A note of another machine.
	far := `{"schema":1,"id":"fa11","machine":"far","column":"inbox","notes":[{"text":"the osprey","written":"` + time.Now().Format(time.RFC3339Nano) + `"}]}`
	if err := os.WriteFile(filepath.Join(w.places.(twoHomes).dir, "shared", "fa11.json"), []byte(far), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := w.deck.Shape(b.ID, cards.Shape{Goal: new("x")}); err != nil { // a change reads the files first
		t.Fatal(err)
	}
	if n := w.deck.News(); n.All != 2 || n.Own != 1 { // the answer had nothing of the receipt
		t.Errorf("with a note of another machine: %+v", n)
	}
	runs := len(w.runs())
	w.stays(runs)
	w.does(answer("fa11"))
	if err := w.sorter.Now(); err != nil {
		t.Fatal(err)
	}
	w.until("the card of the other machine is sorted", func() bool { c, _ := w.deck.Get("fa11"); return c.Title == "Sorted" })
}

// TestACoreThatStops ends the run, which is then neither done nor failed.
func TestACoreThatStops(t *testing.T) {
	w := newWorld(t, 20*time.Millisecond)
	w.does("hang")
	w.add("the gate sticks")
	w.until("a run", func() bool { return len(w.runs()) == 1 })
	w.stop()
	if err := syscall.Kill(w.runs()[0].PID, 0); !errors.Is(err, syscall.ESRCH) {
		t.Errorf("the run lives on: %v", err)
	}
	if st := w.sorter.State(); st.Failed != nil || st.Last != nil || st.Running {
		t.Errorf("after the stop: %+v", st)
	}
}

func TestNoClaudeCode(t *testing.T) {
	w := newWorld(t, 0)
	w.stop()
	w.start(20*time.Millisecond, func(o *Options) { o.Program = "no-such-claude" })
	w.add("the gate sticks")
	w.until("a failure", func() bool { return w.sorter.State().Failed != nil })
	if why := w.sorter.State().Failed.Why; why != "Claude Code is not installed" {
		t.Errorf("why: %q", why)
	}
}

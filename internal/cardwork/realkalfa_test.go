package cardwork

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

// The Board with a real kalfa, in homes that each test makes. The programs come from
// the environment, each the dist/kalfa.mjs of a checkout: one that keeps Notes and
// knows the new names of the commands, and one from before both.
const (
	newKalfaEnv = "BOOSTER_TEST_KALFA"
	oldKalfaEnv = "BOOSTER_TEST_KALFA_OLD"
)

// withoutFolders names the tests with a kalfa that lists Notes and names their places by
// kalfa notes alone.
const withoutFolders = "form 2, the places by kalfa notes"

// realHome is a machine with a kalfa, two Projects that go to the other machines,
// harbor and beacon, two that stay, ledger and orchard, and scratch in no repository.
type realHome struct {
	t        *testing.T
	dir      string
	apart    bool // it is one that names the places by kalfa notes
	checked  sync.Once
	client   *kalfa.Client
	projects []project.Project
}

func newRealHome(t *testing.T, env string) *realHome {
	t.Helper()
	program := os.Getenv(env)
	if program == "" {
		t.Skipf("%s names no kalfa", env)
	}
	h := &realHome{t: t, dir: t.TempDir(), apart: env == oldKalfaEnv}
	h.write("kalfa", "#!/bin/sh\necho \"$*\" >> '"+h.dir+"/runs'\n[ -f '"+h.dir+"/apart' ] && . '"+h.dir+"/apart'\n[ -f '"+h.dir+"/before' ] && . '"+h.dir+"/before'\nnode '"+program+"' \"$@\"\ncode=$?\n[ -f '"+h.dir+"/after' ] && . '"+h.dir+"/after'\nexit $code\n")
	if err := os.Chmod(filepath.Join(h.dir, "kalfa"), 0o755); err != nil {
		t.Fatal(err)
	}
	h.write("config/kalfa/config.yaml", "schema: 1\nmodules: [plans, requests]\nmachine: laptop\nsync-list: [github.com/pier/harbor, github.com/pier/beacon]\n")
	h.client = &kalfa.Client{Command: filepath.Join(h.dir, "kalfa"), Env: []string{
		"PATH=" + os.Getenv("PATH"), "HOME=" + h.dir, "XDG_CONFIG_HOME=" + h.dir + "/config", "XDG_DATA_HOME=" + h.dir + "/data",
		"XDG_STATE_HOME=" + h.dir + "/state", "XDG_CACHE_HOME=" + h.dir + "/cache", "GIT_CONFIG_NOSYSTEM=1",
	}}
	for name, key := range map[string]string{"harbor": "github.com/pier/harbor", "beacon": "github.com/pier/beacon", "ledger": "github.com/desk/ledger", "orchard": "github.com/desk/orchard", "scratch": ""} {
		dir := filepath.Join(h.dir, "src", name)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if key != "" {
			h.git(dir, "init", "-q")
			h.git(dir, "remote", "add", "origin", "https://"+key+".git")
		}
		h.projects = append(h.projects, project.Project{Name: name, Dir: dir})
	}
	slices.SortFunc(h.projects, func(a, b project.Project) int { return strings.Compare(a.Name, b.Name) })
	return h
}

// withoutFolders has it be a kalfa that lists Notes and does not know --folder.
func (h *realHome) withoutFolders() {
	h.apart = true
	h.write("apart", `case "$*" in *--folder*) echo "kalfa planner note list: Unknown option '--folder'" >&2; exit 2 ;; esac`)
}

// asksAsItShould: booster runs kalfa notes only for a kalfa that does not name the places
// with its Notes. Every test with a store ends with it.
func (h *realHome) asksAsItShould() {
	b, _ := os.ReadFile(filepath.Join(h.dir, "runs"))
	var notes, folders int
	for run := range strings.Lines(string(b)) {
		if strings.HasPrefix(run, "notes ") {
			notes++
		}
		if strings.Contains(run, "note list") && strings.Contains(run, "--folder=") {
			folders++
		}
	}
	switch {
	case !h.apart && (notes > 0 || folders == 0):
		h.t.Errorf("%d runs of kalfa notes and %d lists with the places", notes, folders)
	case h.apart && (notes == 0 || folders != 1):
		h.t.Errorf("%d runs of kalfa notes, and --folder was tried %d times", notes, folders)
	}
}

func (h *realHome) git(dir string, args ...string) {
	h.t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir, cmd.Env = dir, h.client.Env
	if out, err := cmd.CombinedOutput(); err != nil {
		h.t.Fatalf("git %v: %v\n%s", args, err, out)
	}
}

func (h *realHome) write(name, text string) {
	h.t.Helper()
	path := filepath.Join(h.dir, name)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		h.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		h.t.Fatal(err)
	}
}

// kalfa runs a command as a person does it, in a Project or with "" outside all.
func (h *realHome) kalfa(dir, stdin string, args ...string) {
	h.t.Helper()
	cmd := exec.Command(h.client.Command, args...)
	if dir = filepath.Join(h.dir, "src", dir); dir == filepath.Join(h.dir, "src") {
		dir = "/"
	}
	cmd.Dir, cmd.Env, cmd.Stdin = dir, h.client.Env, strings.NewReader(stdin)
	if out, err := cmd.CombinedOutput(); err != nil {
		h.t.Fatalf("kalfa %v: %v\n%s", args, err, out)
	}
}

const oldCard = `{"schema":1,"id":%q,"project":%q,"machine":"desk","column":"inbox","notes":[{"text":"Sweep the pier","written":"2026-01-05T09:12:44.123456789Z"}]}`

// keepCards has homes hold cards as files, as those from before the Note do.
func (h *realHome) keepCards(shared, local bool) {
	h.t.Helper()
	if shared {
		h.write("data/kalfa/memory-shared/format.yaml", "format: 6\n")
		h.write("data/kalfa/memory-shared/projects/github.com/pier/beacon/notes/aaaaaaaa.json", fmt.Sprintf(oldCard, "aaaaaaaa", "beacon"))
	}
	if local {
		h.write("data/kalfa/memory/format.yaml", "format: 6\n")
		h.write("data/kalfa/memory/notes/bbbbbbbb.json", fmt.Sprintf(oldCard, "bbbbbbbb", "scratch"))
	}
}

// state is booster's folder for this machine, where kalfa's move looks for it.
func (h *realHome) state() string { return filepath.Join(h.dir, "state", "booster") }

// store is a core that starts with the homes.
func (h *realHome) store() *cards.Store {
	h.t.Helper()
	h.checked.Do(func() { h.t.Cleanup(h.asksAsItShould) })
	list := func() ([]project.Project, error) { return h.projects, nil }
	s := cards.New(h.state(), Places{Projects: list, List: h.client.ListNotesOf, Notes: h.client.Notes, All: h.client.AllNotes}, nil)
	s.UseNotes(h.client)
	if err := s.Load(); err != nil {
		h.t.Fatal(err)
	}
	return s
}

// files are the cards and topics in the places for notes, with the form of each.
func (h *realHome) files() map[string]int {
	h.t.Helper()
	out := map[string]int{}
	_ = filepath.WalkDir(filepath.Join(h.dir, "data"), func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || filepath.Base(filepath.Dir(path)) != "notes" {
			return err
		}
		var head struct{ Schema int }
		b, _ := os.ReadFile(path)
		if err := json.Unmarshal(b, &head); err != nil {
			h.t.Errorf("%s: %v", path, err)
		}
		rel, _ := filepath.Rel(filepath.Join(h.dir, "data", "kalfa"), path)
		out[rel] = head.Schema
		return nil
	})
	if len(out) == 0 {
		h.t.Error("no card has a file")
	}
	return out
}

// note is a Note as kalfa lists it.
func (h *realHome) note(id string) map[string]any {
	h.t.Helper()
	list, err := h.client.ListNotes(context.Background())
	if err != nil {
		h.t.Fatal(err)
	}
	for _, n := range list.Notes {
		if n.ID == id {
			return n.Fields
		}
	}
	return nil
}

func must[T any](v T, err error) func(*testing.T) T {
	return func(t *testing.T) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
}

// yes makes a change again with the Operator's yes to what goes to other machines.
func yes[T any](t *testing.T, change func(yes string) (T, error)) T {
	t.Helper()
	out, err := change("")
	var share *cards.ShareError
	if errors.As(err, &share) {
		out, err = change(share.Share.Yes)
	}
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// TestTheBoardWithARealKalfa does every action of the Board, and after each group of
// them reads the homes anew, as the next core does: what it finds is what the store
// said.
func TestTheBoardWithARealKalfa(t *testing.T) {
	for _, k := range []struct {
		name, env     string
		shared, local bool // the home holds cards as files
	}{
		{"form 2", newKalfaEnv, false, false},
		{withoutFolders, newKalfaEnv, false, false},
		{"form 1", newKalfaEnv, true, true},
		{"form 1 of an old kalfa", oldKalfaEnv, true, true},
		{"only the Shared home has Notes", newKalfaEnv, false, true},
		{"only the Local home has Notes", newKalfaEnv, true, false},
	} {
		t.Run(k.name, func(t *testing.T) {
			t.Parallel()
			h := newRealHome(t, k.env)
			if k.name == withoutFolders {
				h.withoutFolders()
			}
			h.keepCards(k.shared, k.local)
			everyAction(t, h)
			for path, form := range h.files() {
				inFiles := k.local
				if strings.HasPrefix(path, "memory-shared") {
					inFiles = k.shared
				}
				if (form == 1) != inFiles {
					t.Errorf("%s has the form %d", path, form)
				}
			}
		})
	}
}

func everyAction(t *testing.T, h *realHome) {
	s := h.store()
	same := func(when string) {
		t.Helper()
		if p := s.Problems(); len(p) > 0 {
			t.Errorf("%s: %q", when, p)
		}
		next := h.store()
		for _, l := range [][2]any{{s.List(), next.List()}, {s.Topics(), next.Topics()}, {s.Archive(), next.Archive()}} {
			a, _ := json.MarshalIndent(l[0], "", " ")
			b, _ := json.MarshalIndent(l[1], "", " ")
			was, now := strings.Split(string(a), "\n"), strings.Split(string(b), "\n")
			for i := range min(len(was), len(now)) {
				if was[i] != now[i] {
					t.Errorf("%s: the next core reads%s\nand not%s", when, strings.Join(now[max(i-4, 0):i+1], "\n"), was[i])
					break
				}
			}
			if len(was) != len(now) {
				t.Errorf("%s: the next core reads %d lines and not %d", when, len(now), len(was))
			}
		}
	}
	add := func(project, text string) string {
		t.Helper()
		return must(s.Add(cards.Draft{Project: project, Text: text, Context: "the harbor", Of: "harbor"}))(t).ID
	}
	get := func(id string) cards.Card { t.Helper(); return must(s.Get(id))(t) }

	// Notes of each kind of Project, and the Operator's changes of one.
	gate, buoy, rope, tree, loose := add("harbor", "Open the gate"), add("harbor", "Paint the buoy"), add("beacon", "Coil the rope"), add("ledger", "Count the trees"), add("scratch", "A loose end")
	must(s.Edit(gate, cards.Edit{Text: new("Open the gate\n\nat noon"), Title: new("The gate"), Goal: new("It opens"), DoneWhen: new("It stands open")}))(t)
	must(s.Edit(gate, cards.Edit{Goal: new("")}))(t)
	if c := get(gate); c.Notes[0].Text != "Open the gate\n\nat noon" || c.Title != "The gate" || c.Goal != "" || !slices.Equal(c.Yours, []cards.Part{cards.PartTitle, cards.PartDoneWhen}) || !c.Shared || !c.Fresh {
		t.Errorf("the edited card: %+v", c)
	}
	same("after the edits")

	// An agent shapes and links; what the Operator gave stays theirs.
	must(s.Shape(buoy, cards.Shape{Title: new("The buoy"), Goal: new("It is red"), TopicName: new("Paint"), TopicAbout: new("what needs paint")}))(t)
	if _, err := s.Shape(gate, cards.Shape{Title: new("Another")}); !errors.Is(err, cards.ErrYours) {
		t.Errorf("an agent's title on the Operator's: %v", err)
	}
	must(s.Shape(rope, cards.Shape{Mark: &cards.Mark{Kind: cards.Built, Reason: "it is coiled", Proof: "a1b2c3"}}))(t)
	must(s.RefuseMark(rope))(t)
	must(s.Shape(tree, cards.Shape{Mark: &cards.Mark{Kind: cards.Built, Reason: "they are counted", Proof: "d4e5f6"}}))(t)
	must(s.Close(tree, cards.Closing{How: cards.Built}))(t)
	must(s.PutBack(tree, cards.Back{Mark: true}))(t)
	same("after the marks")

	// A topic and its cards: by hand, for later, and the sort.
	paint := get(buoy).Topic
	must(s.Place(gate, cards.Place{Topic: &paint}))(t)
	must(s.Place(gate, cards.Place{Later: new(true)}))(t)
	if c := get(gate); !c.Later || c.Topic != paint {
		t.Errorf("a card for later: %+v", c)
	}
	must(s.Place(gate, cards.Place{Later: new(false)}))(t)
	must(s.EditTopic(cards.Operator, paint, new("Paint and gates"), nil))(t)
	empty := must(s.AddTopic(cards.Operator, loose, "Ends", "loose ones"))(t)
	must(s.Place(loose, cards.Place{Topic: &empty.ID}))(t)
	n1, n2 := add("ledger", "Number the pages"), add("orchard", "Number the rows")
	refused, err := s.Sort(cards.Sorting{At: time.Now(), About: map[string]string{"Numbers": "what is counted"}, Cards: []cards.Found{{Card: n1, Title: "Pages", Topic: "Numbers"}, {Card: n2, Title: "Rows", Goal: "Each has one", Topic: "Numbers"}}})
	if err != nil || len(refused) > 0 {
		t.Fatalf("the sort: %v, %v", refused, err)
	}
	if a, b := get(n1), get(n2); a.Topic == "" || a.Topic != b.Topic || b.Goal != "Each has one" {
		t.Errorf("the sorted cards: %+v, %+v", a, b)
	}
	same("after the sort")

	// Ready: the order, the start, a wait, and the work.
	must(s.Place(gate, cards.Place{Column: new(cards.Ready)}))(t)
	must(s.Place(loose, cards.Place{Column: new(cards.Ready)}))(t)
	must(s.Place(rope, cards.Place{Column: new(cards.Ready), Before: &gate}))(t)
	order := func() (out []string) {
		for _, c := range s.List() {
			if c.Column == cards.Ready {
				out = append(out, c.ID)
			}
		}
		return out
	}
	if got := order(); !slices.Equal(got, []string{rope, gate, loose}) {
		t.Errorf("Ready: %v", got)
	}
	_, starts := s.Board()
	if !starts.Here(get(gate)) || starts.Waiting[gate] {
		t.Errorf("the gate does not start here: %+v, %+v", get(gate), starts)
	}
	given := must(s.Give(gate, *get(gate).Approved, cards.Session{ID: "m1", Title: "the desk"}))(t)
	if err := s.Came(gate, given, cards.Taken); err != nil {
		t.Fatal(err)
	}
	must(s.Wait(gate, rope, "the rope holds it"))(t)
	must(s.Unwait(gate))(t)
	must(s.Link(gate, cards.Links{Task: &cards.Task{ID: "feat-gate"}, PullRequest: new("https://github.com/pier/harbor/pull/7")}))(t)
	must(s.SendBack(gate, "It squeaks", cards.Session{ID: "m1", Title: "the desk", Project: "harbor"}, *get(gate).Task))(t)
	same("after the start")
	must(s.Accept(gate, cards.Result{Verdict: "holds", Proof: "it opens", Done: "a hinge"}))(t)
	if c := get(gate); c.Closed == nil || c.Closed.How != cards.Accepted || c.Closed.Verdict != "holds" || c.Closed.Result != "it opens" || c.Closed.Done != "a hinge" || c.Task.ID != "feat-gate" || c.PullRequest == "" {
		t.Errorf("the accepted card: %+v", c)
	}
	if _, _, err := s.GiveAgain(rope); err != nil {
		t.Fatal(err)
	}
	must(s.Send([]string{rope}, func([]cards.Card) (cards.Session, error) {
		return cards.Session{ID: "s9", Title: "by hand", Project: "beacon"}, nil
	}))(t)
	must(s.Close(loose, cards.Closing{Result: "tied"}))(t)
	same("after the close")

	// Several cards as one, and the way back.
	a, b := add("harbor", "Wash the deck"), add("harbor", "Dry the deck")
	deck := must(s.Merge([]string{a, b}, false, ""))(t)
	if len(deck.Notes) != 2 || len(deck.Joined.Cards) != 2 {
		t.Errorf("the merged card: %+v", deck)
	}
	if _, err := s.Get(a); !errors.Is(err, cards.ErrNotFound) {
		t.Errorf("a part is still a card: %v", err)
	}
	same("after the merge")
	must(s.Split(deck.ID, ""))(t)
	if get(a).Notes[0].Text != "Wash the deck" || get(b).Notes[0].Context != "the harbor" {
		t.Errorf("the parts: %+v, %+v", get(a), get(b))
	}
	plan := must(s.TopicToReady(get(n1).Topic, "", ""))(t)
	if plan.Column != cards.Ready || !plan.IsPlan() {
		t.Errorf("the topic as a Plan: %+v", plan)
	}
	same("after the Plan")
	must(s.Place(plan.ID, cards.Place{Column: new(cards.Inbox)}))(t)
	if get(n1).Topic == "" || get(n2).Column != cards.Inbox {
		t.Errorf("the topic again: %+v, %+v", get(n1), get(n2))
	}

	// From this machine to the others and back, with the Operator's yes.
	if _, err := s.Edit(n1, cards.Edit{Project: new("beacon")}); err == nil {
		t.Error("a card goes to the other machines without a yes")
	}
	yes(t, func(yes string) (cards.Card, error) {
		return s.Edit(n1, cards.Edit{Project: new("beacon"), Share: yes})
	})
	if c := get(n1); !c.Shared || c.Project != "beacon" || c.Topic != "" {
		t.Errorf("the card that went: %+v", c)
	}
	same("after the way out")
	must(s.Edit(n1, cards.Edit{Project: new("scratch")}))(t)
	if get(n1).Shared {
		t.Error("the card did not come back")
	}
	if err := s.DeleteTopic(paint); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(b); err != nil {
		t.Fatal(err)
	}
	if get(buoy).Topic != "" {
		t.Error("a card is in a topic that is gone")
	}
	same("at the end")
}

// follow runs the store as the core does, until the test ends.
func (h *realHome) follow(s *cards.Store) {
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		s.Run(ctx)
	}()
	h.t.Cleanup(func() { cancel(); <-ended })
	time.Sleep(300 * time.Millisecond) // the folders are watched
}

// within waits until something is so, and fails after the limit.
func within(t *testing.T, limit time.Duration, what string, is func() bool) {
	t.Helper()
	start := time.Now()
	for !is() {
		if time.Since(start) > limit {
			t.Fatalf("not within %s: %s", limit, what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func texts(s *cards.Store) []string {
	var out []string
	for _, c := range s.List() {
		for _, n := range c.Notes {
			out = append(out, n.Text)
		}
	}
	slices.Sort(out)
	return out
}

// onApply is a piece of shell for a run that writes.
const onApply = `case "$*" in *"note apply"*) %s ;; esac`

// TestAWriteThatFailsLosesNoText: kalfa fails before it writes, or writes and never
// answers. The Board shows the change at once, also in the next core, and kalfa has one
// Note with the last words of the Operator in the end.
func TestAWriteThatFailsLosesNoText(t *testing.T) {
	for _, f := range []struct{ name, hook, does string }{
		{"it fails", "before", "cat >/dev/null; echo 'Memory home: this change was not written, because the lock cannot be taken' >&2; exit 1"},
		{"it does not answer", "before", "exec sleep 60"},
		{"it writes and does not answer", "after", "exec sleep 60"},
	} {
		t.Run(f.name, func(t *testing.T) {
			t.Parallel()
			h := newRealHome(t, newKalfaEnv)
			h.client.Timeout = 2 * time.Second
			s := h.store()
			kept := must(s.Add(cards.Draft{Project: "harbor", Text: "It was there"}))(t).ID
			h.write(f.hook, fmt.Sprintf(onApply, f.does))
			c, err := s.Add(cards.Draft{Project: "harbor", Text: "Open the gate"})
			if err != nil {
				t.Fatalf("a note is refused while kalfa is away: %v", err)
			}
			must(s.Edit(c.ID, cards.Edit{Text: new("Open the gate at noon")}))(t)
			must(s.Edit(kept, cards.Edit{Text: new("It is still there")}))(t)
			must(s.Place(kept, cards.Place{Column: new(cards.Ready)}))(t)
			want := []string{"It is still there", "Open the gate at noon"}
			if got := texts(s); !slices.Equal(got, want) {
				t.Errorf("the Board shows %q", got)
			}
			if _, starts := s.Board(); !starts.Waiting[kept] {
				t.Error("a yes that kalfa does not have counts")
			}
			if _, err := s.Shape(kept, cards.Shape{Title: new("A title")}); !errors.Is(err, cards.ErrWaits) {
				t.Errorf("an agent changes what waits: %v", err)
			}
			if p := s.Problems(); len(p) != 1 || !strings.Contains(p[0], "2 changes of yours wait for kalfa") {
				t.Errorf("the Operator is told %q", p)
			}
			s = h.store() // the next core
			if got := texts(s); !slices.Equal(got, want) {
				t.Errorf("the next core shows %q", got)
			}
			if err := os.Remove(filepath.Join(h.dir, f.hook)); err != nil {
				t.Fatal(err)
			}
			h.follow(s)
			within(t, 20*time.Second, "kalfa has what waited", func() bool { _, starts := s.Board(); return len(s.Problems()) == 0 && !starts.Waiting[kept] })
			list, err := h.client.ListNotes(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			var got []string
			for _, n := range list.Notes {
				for _, w := range n.Fields["words"].([]any) {
					got = append(got, w.(map[string]any)["text"].(string))
				}
			}
			if slices.Sort(got); !slices.Equal(got, want) || h.note(kept)["state"] != "ready" {
				t.Errorf("kalfa has %q, and %v", got, h.note(kept))
			}
			if b, err := os.ReadFile(filepath.Join(h.state(), "cards-waiting.json")); err != nil || strings.TrimSpace(string(b)) != "{}" {
				t.Errorf("what waited is still kept: %s, %v", b, err)
			}
		})
	}
}

// TestWhatKalfaRefuses goes back to the caller, and the card is as it was.
func TestWhatKalfaRefuses(t *testing.T) {
	h := newRealHome(t, newKalfaEnv)
	s := h.store()
	c := must(s.Add(cards.Draft{Project: "harbor", Text: "Open the gate"}))(t)
	h.write("before", fmt.Sprintf(onApply, `cat >/dev/null; echo "changes.0: title: it is one line" >&2; exit 1`))
	if _, err := s.Edit(c.ID, cards.Edit{Title: new("The gate")}); !errors.Is(err, kalfa.ErrRefused) {
		t.Errorf("a refused edit: %v", err)
	}
	if now := must(s.Get(c.ID))(t); now.Title != "" || len(s.Problems()) > 0 {
		t.Errorf("the card is %+v, and the Operator is told %q", now, s.Problems())
	}
}

// TestTwoWritesAtOnce: somebody changes the Note after booster read it. booster's
// change is made on the Note as it is then, and both stay.
func TestTwoWritesAtOnce(t *testing.T) {
	h := newRealHome(t, newKalfaEnv)
	s := h.store()
	c := must(s.Add(cards.Draft{Project: "harbor", Text: "Open the gate"}))(t)
	marker := filepath.Join(h.dir, "once")
	h.write("before", fmt.Sprintf(onApply, "if [ ! -f '"+marker+"' ]; then : > '"+marker+"'; ( cd '"+h.dir+"/src/harbor'; '"+h.client.Command+"' planner note change "+c.ID+" --goal 'It opens' </dev/null ) >/dev/null 2>&1; fi"))
	must(s.Edit(c.ID, cards.Edit{Title: new("The gate")}))(t)
	if now := must(s.Get(c.ID))(t); now.Title != "The gate" || now.Goal != "It opens" {
		t.Errorf("the card is %+v", now)
	}
	if _, err := os.Stat(marker); err != nil {
		t.Error("nobody changed the Note in between")
	}
}

// TestAChangeFromOutsideShows within two seconds, in both forms.
func TestAChangeFromOutsideShows(t *testing.T) {
	const limit = 2 * time.Second
	t.Run("form 2", func(t *testing.T) {
		t.Parallel()
		h := newRealHome(t, newKalfaEnv)
		s := h.store()
		c := must(s.Add(cards.Draft{Project: "harbor", Text: "Open the gate"}))(t)
		h.follow(s)
		h.kalfa("harbor", "", "planner", "note", "change", c.ID, "--title", "The gate")
		within(t, limit, "the title from outside", func() bool { c, _ := s.Get(c.ID); return c.Title == "The gate" })
		h.kalfa("", "It drips", "planner", "note", "add", "--layer", "machine", "--title", "The tap")
		within(t, limit, "a Note from outside", func() bool { return len(s.List()) == 2 })
	})
	t.Run("form 1", func(t *testing.T) {
		t.Parallel()
		h := newRealHome(t, newKalfaEnv)
		h.keepCards(true, true)
		s := h.store()
		h.follow(s)
		h.write("data/kalfa/memory-shared/projects/github.com/pier/beacon/notes/cccccccc.json", fmt.Sprintf(oldCard, "cccccccc", "beacon"))
		within(t, limit, "a card from outside", func() bool { _, err := s.Get("cccccccc"); return err == nil })
	})
}

// move has kalfa make Notes of the cards of both homes. The other machine is one that
// the Shared home knows.
func (h *realHome) move() {
	h.t.Helper()
	home := filepath.Join(h.dir, "data", "kalfa", "memory-shared")
	h.git(home, "init", "-q")
	h.git(home, "add", "format.yaml")
	h.git(home, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "start", "--", "format.yaml")
	h.git(home, "update-ref", "refs/remotes/kalfa/machines/desk", "HEAD")
	h.kalfa("", "", "planner", "note", "migrate", "--yes")
}

// TestTheMoveOfTheHomes: while booster runs, the homes become ones with Notes. Every
// card shows as before, and one that an agent got is not given again, also by the next
// core. One that another machine starts can start here.
func TestTheMoveOfTheHomes(t *testing.T) {
	h := newRealHome(t, newKalfaEnv)
	h.keepCards(true, true)
	h.write("data/kalfa/memory-shared/projects/github.com/pier/beacon/notes/dddddddd.json",
		`{"schema":1,"id":"dddddddd","machine":"desk","column":"ready","approved":"2026-01-06T10:00:00.987654321+01:00","readyOn":"desk","notes":[{"text":"Light the lamp","written":"2026-01-05T09:12:44.123456789Z"}],"fromLater":{"a":1}}`)
	s := h.store()
	gate := must(s.Add(cards.Draft{Project: "harbor", Text: "Open the gate", Context: "the ledger", Of: "ledger"}))(t).ID
	must(s.Shape(gate, cards.Shape{Title: new("The gate"), TopicName: new("Gates")}))(t)
	must(s.Place(gate, cards.Place{Column: new(cards.Ready)}))(t)
	must(s.Link(gate, cards.Links{PullRequest: new("https://github.com/desk/ledger/pull/7")}))(t)
	given := must(s.Give(gate, *must(s.Get(gate))(t).Approved, cards.Session{ID: "m1", Title: "the desk"}))(t)
	if err := s.Came(gate, given, cards.Taken); err != nil {
		t.Fatal(err)
	}
	h.follow(s)
	before, err := json.Marshal([]any{s.List(), s.Topics()})
	if err != nil {
		t.Fatal(err)
	}
	noAdded := func(s *cards.Store) string { // only a Note says when it was made
		list := s.List()
		for i := range list {
			list[i].Added = time.Time{}
		}
		b, _ := json.Marshal([]any{list, s.Topics()})
		return string(b)
	}
	h.move()
	within(t, 2*time.Second, "the Notes show", func() bool { c, _ := s.Get(gate); return !c.Added.IsZero() })
	stays := func(when string, s *cards.Store) {
		t.Helper()
		if got := noAdded(s); got != string(before) {
			t.Errorf("%s the Board is\n%s\nand was\n%s", when, got, before)
		}
		list, starts := s.Board()
		c := list[slices.IndexFunc(list, func(c cards.Card) bool { return c.ID == gate })]
		if g, ok := starts.Given[gate]; !ok || g.State != cards.Taken || !g.For(c) || !starts.Here(c) {
			t.Errorf("%s the card would be given again: %+v, %+v", when, starts, c)
		}
		if _, err := s.Give(gate, *c.Approved, cards.Session{ID: "m2"}); !errors.Is(err, cards.ErrOnItsWay) {
			t.Errorf("%s the card is given again: %v", when, err)
		}
		if p := s.Problems(); len(p) > 0 {
			t.Errorf("%s the Operator is told %q", when, p)
		}
	}
	stays("after the move", s)
	stays("in the next core", h.store())

	lamp := must(s.Get("dddddddd"))(t)
	if _, starts := s.Board(); !starts.Elsewhere(lamp) {
		t.Errorf("the lamp starts here already: %+v", lamp)
	}
	again, _, err := s.GiveAgain("dddddddd")
	if err != nil {
		t.Fatal(err)
	}
	if _, starts := s.Board(); !starts.Here(again) || again.Approved.Equal(*lamp.Approved) {
		t.Errorf("the lamp does not start here: %+v", again)
	}
	if block := h.note("dddddddd")["booster"].(map[string]any); fmt.Sprint(block["unknown"]) != "map[fromLater:map[a:1]]" {
		t.Errorf("what booster does not know did not stay: %v", block)
	}

	// The way back, with what changed in between.
	must(s.Edit("aaaaaaaa", cards.Edit{Goal: new("It is seen from afar")}))(t)
	moved := noAdded(s)
	h.kalfa("", "", "planner", "note", "migrate", "--back")
	within(t, 2*time.Second, "the cards are files again", func() bool { c, _ := s.Get(gate); return c.Added.IsZero() })
	if got := noAdded(s); got != moved {
		t.Errorf("after the way back the Board is\n%s\nand was\n%s", got, moved)
	}
	must(s.Edit("aaaaaaaa", cards.Edit{Title: new("The beacon")}))(t)
	if got := noAdded(h.store()); got != noAdded(s) || len(s.Problems()) > 0 {
		t.Errorf("the next core shows\n%s\nand this one\n%s\nwith %q", got, noAdded(s), s.Problems())
	}
}

// TestTheMoveWhileBoosterWaits: a question to kalfa failed, so booster waits before the
// next one, longer after each. The homes change their form in that time, and the Board
// has all its cards at every moment, also while kalfa still gives no answer.
func TestTheMoveWhileBoosterWaits(t *testing.T) {
	for _, answers := range []bool{true, false} {
		t.Run(fmt.Sprintf("kalfa answers again: %t", answers), func(t *testing.T) {
			t.Parallel()
			h := newRealHome(t, newKalfaEnv)
			h.keepCards(true, true)
			s := h.store()
			must(s.Add(cards.Draft{Project: "harbor", Text: "Open the gate"}))(t)
			h.follow(s)
			fails := `case "$*" in *"note list"*) echo 'the lock cannot be taken' >&2; exit 1 ;; esac`
			h.write("before", fails)
			h.write("data/kalfa/memory/notes/cccccccc.json", fmt.Sprintf(oldCard, "cccccccc", "scratch")) // a reason to ask
			within(t, 2*time.Second, "the question fails", func() bool { return len(s.List()) == 4 && len(s.Problems()) > 0 })
			time.Sleep(3300 * time.Millisecond) // it failed three times, and the next one is in four seconds
			isNote := func() bool { c, err := s.Get("cccccccc"); return err == nil && !c.Added.IsZero() }
			all := func(when string) {
				t.Helper()
				if n := len(s.List()); n != 4 {
					t.Fatalf("%s the Board has %d cards of 4: %q", when, n, s.Problems())
				}
			}
			if answers {
				if err := os.Remove(filepath.Join(h.dir, "before")); err != nil {
					t.Fatal(err)
				}
			}
			moved := make(chan struct{})
			go func() { defer close(moved); h.move() }()
			for done := false; !done; time.Sleep(5 * time.Millisecond) {
				select {
				case <-moved:
					done = true
				default:
				}
				all("during the move")
			}
			if !answers {
				for range 100 {
					all("after the move, with no answer,")
					time.Sleep(5 * time.Millisecond)
				}
				if _, err := s.Edit("cccccccc", cards.Edit{Title: new("The lamp")}); err == nil {
					t.Error("a card file is written over a Note")
				}
				if err := os.Remove(filepath.Join(h.dir, "before")); err != nil {
					t.Fatal(err)
				}
			}
			limit := 2 * time.Second
			if !answers {
				limit = 10 * time.Second // the next try
			}
			within(t, limit, "the Notes show", func() bool { all("until the Notes show"); return isNote() })
			if answers { // the way back, in the same wait
				h.write("before", fails)
				h.kalfa("", "", "planner", "note", "change", "cccccccc", "--title", "The lamp")
				within(t, 2*time.Second, "the question fails again", func() bool { return len(s.Problems()) > 0 })
				time.Sleep(3300 * time.Millisecond)
				if err := os.Remove(filepath.Join(h.dir, "before")); err != nil {
					t.Fatal(err)
				}
				h.kalfa("", "", "planner", "note", "migrate", "--back")
				within(t, limit, "the files show", func() bool { all("until the files show"); return !isNote() })
			}
			if p := s.Problems(); len(p) > 0 {
				t.Errorf("the Operator is told %q", p)
			}
		})
	}
}

// TestNotesThatKalfaWrote: what has no words of the Operator's, an id that is a slug,
// the Personal layer, and the states that only kalfa gives.
func TestNotesThatKalfaWrote(t *testing.T) {
	h := newRealHome(t, newKalfaEnv)
	add := func(args ...string) {
		h.t.Helper()
		h.kalfa("", "Change the washer.", append([]string{"planner", "note", "add"}, args...)...)
	}
	add("--layer", "machine", "--title", "The tap", "--id", "fix-the-tap")
	add("--layer", "personal", "--title", "The boat", "--id", "the-boat", "--state", "deferred", "--when", "the spring")
	add("--layer", "machine", "--title", "The roof", "--id", "the-roof")
	add("--layer", "machine", "--title", "The door", "--id", "the-door")
	h.kalfa("", "", "planner", "note", "change", "the-roof", "--state", "dropped", "--result", "it holds")
	h.kalfa("", "", "planner", "note", "change", "the-door", "--state", "done", "--result", "it shuts")
	s := h.store()
	get := func(id string) cards.Card { t.Helper(); return must(s.Get(id))(t) }
	if c := get("fix-the-tap"); c.Title != "The tap" || c.Body != "Change the washer." || len(c.Notes) != 0 || c.Added.IsZero() || c.Project != "" || c.Name() != "The tap" {
		t.Errorf("a Note with no words: %+v", c)
	}
	if c := get("the-boat"); !c.Personal || get("fix-the-tap").Personal || !c.Later || c.Condition != "the spring" || c.Column != cards.Inbox {
		t.Errorf("a deferred one: %+v", c)
	}
	if c := get("the-roof"); c.Column != cards.Done || c.Closed.How != cards.Dropped || c.Closed.Result != "it holds" {
		t.Errorf("a dropped one: %+v", c)
	}
	if c := get("the-door"); c.Closed.How != cards.InKalfa || c.Closed.Result != "it shuts" {
		t.Errorf("one that is done: %+v", c)
	}
	// They are cards like the others.
	must(s.Place("the-boat", cards.Place{Later: new(false)}))(t)
	if n := h.note("the-boat"); n["state"] != "inbox" || n["condition"] != nil || n["layer"] != "personal" {
		t.Errorf("the one that is for now: %v", n)
	}
	must(s.Edit("fix-the-tap", cards.Edit{Text: new("It drips"), Goal: new("It is dry")}))(t)
	if n := h.note("fix-the-tap"); fmt.Sprint(n["yours"]) != "[goal]" || n["body"] != "Change the washer." || len(n["words"].([]any)) != 1 {
		t.Errorf("the edited one: %v", n)
	}
	must(s.PutBack("the-roof", cards.Back{}))(t)
	if n := h.note("the-roof"); n["state"] != "inbox" || n["closed"] != nil {
		t.Errorf("the one that came back: %v", n)
	}
	yes(t, func(yes string) (cards.Card, error) {
		return s.Edit("the-boat", cards.Edit{Project: new("harbor"), Share: yes})
	})
	if n := h.note("the-boat"); n["layer"] != "project" || n["shared"] != true {
		t.Errorf("the one that got a Project: %v", n)
	}
	must(s.Merge([]string{"fix-the-tap", "the-roof"}, false, ""))(t)
	if len(s.Problems()) > 0 {
		t.Errorf("the Operator is told %q", s.Problems())
	}
}

// TestATopicFollowsWithAClick: the Projects of a topic's cards go to the other machines
// one after the other. The cards keep their topic, whose own words go only after the
// Operator read them.
func TestATopicFollowsWithAClick(t *testing.T) {
	h := newRealHome(t, newKalfaEnv)
	s := h.store()
	a, b := must(s.Add(cards.Draft{Project: "ledger", Text: "Count the trees"}))(t).ID, must(s.Add(cards.Draft{Project: "orchard", Text: "Count the rows"}))(t).ID
	must(s.Shape(a, cards.Shape{TopicName: new("Counting"), TopicAbout: new("what is counted")}))(t)
	topic := must(s.Get(a))(t).Topic
	must(s.Place(b, cards.Place{Topic: &topic}))(t)
	for _, name := range []string{"ledger", "orchard"} {
		h.kalfa(name, "", "sync", "add", "--yes")
		s = h.store()
		if must(s.Get(a))(t).Topic != topic || must(s.Get(b))(t).Topic != topic {
			t.Fatalf("after %s went a card lost its topic", name)
		}
	}
	if got := s.Topics(); len(got) != 1 || !got[0].MayGo || got[0].Of != cards.OfLocal || len(s.Problems()) != 1 {
		t.Fatalf("the topic is %+v, and the Operator is told %q", got, s.Problems())
	}
	must(s.Shape(a, cards.Shape{Goal: new("It is counted")}))(t) // the cards change as before
	if _, err := s.LetTopicGo(topic, "Counting", "other words"); !errors.Is(err, cards.ErrInvalid) {
		t.Errorf("words go that the Operator did not read: %v", err)
	}
	if got := must(s.LetTopicGo(topic, "Counting", "what is counted"))(t); got.Of != cards.OfShared || got.MayGo || len(s.Problems()) > 0 {
		t.Errorf("the topic is %+v, and the Operator is told %q", got, s.Problems())
	}
	if must(s.Get(a))(t).Topic != topic || must(s.Get(b))(t).Topic != topic {
		t.Error("a card lost its topic")
	}
}

// TestADayStaysADay: kalfa keeps the day alone of an old deferred item. The card has
// the begin of it on this machine and says so, and a change leaves it in the Note.
func TestADayStaysADay(t *testing.T) {
	h := newRealHome(t, newKalfaEnv)
	for _, id := range []string{"the-boat", "the-roof", "the-door"} {
		h.kalfa("", "", "planner", "note", "add", "--layer", "machine", "--title", id, "--id", id)
	}
	h.kalfa("", "", "planner", "note", "change", "the-roof", "--state", "dropped", "--result", "it holds")
	day := func(id, field, at string) {
		t.Helper()
		path := "data/kalfa/memory/notes/" + id + ".json"
		b, err := os.ReadFile(filepath.Join(h.dir, path))
		if err != nil {
			t.Fatal(err)
		}
		var note map[string]any
		if err := json.Unmarshal(b, &note); err != nil {
			t.Fatal(err)
		}
		note[field].(map[string]any)["at"] = at
		b, _ = json.Marshal(note)
		h.write(path, string(b))
	}
	day("the-boat", "made", "2026-11-12")
	day("the-door", "made", "2026-11-12T00:00:01Z")
	day("the-roof", "made", "2026-11-01")
	day("the-roof", "closed", time.Now().Format(time.DateOnly))
	s := h.store()
	boat, door, roof := must(s.Get("the-boat"))(t), must(s.Get("the-door"))(t), must(s.Get("the-roof"))(t)
	if want := time.Date(2026, 11, 12, 0, 0, 0, 0, time.Local); !boat.Added.Equal(want) || !boat.AddedDay || door.AddedDay {
		t.Errorf("the cards: %+v, %+v", boat, door)
	}
	if y, m, d := time.Now().Date(); !roof.Closed.At.Equal(time.Date(y, m, d, 0, 0, 0, 0, time.Local)) || !roof.Closed.Day || !roof.AddedDay {
		t.Errorf("the dropped card: %+v, %+v", roof, roof.Closed)
	}
	must(s.Edit("the-boat", cards.Edit{Goal: new("It floats"), Text: new("In the spring")}))(t)
	yes(t, func(yes string) (cards.Card, error) {
		return s.Edit("the-boat", cards.Edit{Project: new("harbor"), Share: yes})
	})
	if made := h.note("the-boat")["made"].(map[string]any); made["at"] != "2026-11-12" || h.note("the-boat")["goal"] != "It floats" {
		t.Errorf("the Note is %v", h.note("the-boat"))
	}
	if c := must(s.Get("the-boat"))(t); !c.AddedDay {
		t.Errorf("the changed card: %+v", c)
	}
}

// sharedText is all that lies in the Shared home.
func (h *realHome) sharedText() string {
	h.t.Helper()
	var out strings.Builder
	_ = filepath.WalkDir(filepath.Join(h.dir, "data", "kalfa", "memory-shared"), func(path string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			b, _ := os.ReadFile(path)
			out.Write(b)
		}
		return nil
	})
	return out.String()
}

// TestAProjectGoesWhileTheCoreRuns: kalfa sync add takes a Project to the other machines
// while one core runs on. Right after it, and later, a note of this machine goes to that
// Project only with the Operator's yes to its text, and a topic whose cards all went
// can follow them.
func TestAProjectGoesWhileTheCoreRuns(t *testing.T) {
	for _, k := range []struct {
		name, env     string
		shared, local bool // the home holds cards as files
	}{
		{"form 2", newKalfaEnv, false, false},
		{withoutFolders, newKalfaEnv, false, false},
		{"form 1", newKalfaEnv, true, true},
		{"form 1 of an old kalfa", oldKalfaEnv, true, true},
		{"only the Shared home has Notes", newKalfaEnv, false, true},
	} {
		home := func(t *testing.T) *realHome {
			h := newRealHome(t, k.env)
			if k.name == withoutFolders {
				h.withoutFolders()
			}
			h.keepCards(k.shared, k.local)
			return h
		}
		for _, has := range []string{"with cards", "with none", "with none whose folder stays"} {
			t.Run(k.name+", a Project "+has, func(t *testing.T) {
				t.Parallel()
				h := home(t)
				s := h.store()
				if has == "with cards" {
					must(s.Add(cards.Draft{Project: "ledger", Text: "Count the trees"}))(t)
				}
				for _, from := range []string{"scratch", "orchard"} {
					text := "A loose end of " + from
					loose := must(s.Add(cards.Draft{Project: from, Text: text}))(t).ID
					if from == "scratch" { // at once: the core has not looked since
						h.kalfa("ledger", "", "sync", "add", "--yes")
						if has == "with none whose folder stays" {
							if err := os.MkdirAll(filepath.Join(h.dir, "data/kalfa/memory/projects/github.com/desk/ledger/notes"), 0o755); err != nil {
								t.Fatal(err)
							}
						}
					}
					_, err := s.Edit(loose, cards.Edit{Project: new("ledger")})
					var share *cards.ShareError
					if !errors.As(err, &share) || share.Share.Project != "ledger" || !strings.Contains(fmt.Sprint(share.Share.Cards), text) {
						t.Errorf("a note of %s goes without a question that shows it: %v", from, err)
					}
					if strings.Contains(h.sharedText(), text) {
						t.Fatalf("a note of %s is in the Shared home without a yes", from)
					}
					yes(t, func(yes string) (cards.Card, error) {
						return s.Edit(loose, cards.Edit{Project: new("ledger"), Share: yes})
					})
					if c := must(s.Get(loose))(t); !c.Shared || !strings.Contains(h.sharedText(), text) {
						t.Errorf("with the yes the card is %+v", c)
					}
				}
				if p := s.Problems(); len(p) > 0 {
					t.Errorf("the Operator is told %q", p)
				}
			})
		}
		t.Run(k.name+", a topic", func(t *testing.T) {
			t.Parallel()
			h := home(t)
			s := h.store()
			a, b := must(s.Add(cards.Draft{Project: "ledger", Text: "Count the trees"}))(t).ID, must(s.Add(cards.Draft{Project: "orchard", Text: "Count the rows"}))(t).ID
			must(s.Shape(a, cards.Shape{TopicName: new("Counting"), TopicAbout: new("what is counted")}))(t)
			topic := must(s.Get(a))(t).Topic
			must(s.Place(b, cards.Place{Topic: &topic}))(t)
			h.follow(s)
			h.kalfa("ledger", "", "sync", "add", "--yes")
			h.kalfa("orchard", "", "sync", "add", "--yes")
			follows := func() bool { got := s.Topics(); return len(got) == 1 && got[0].MayGo }
			if k.local { // where the cards are files it goes by itself
				follows = func() bool { got := s.Topics(); return len(got) == 1 && got[0].Of == cards.OfShared }
			}
			within(t, 10*time.Second, "the topic can follow its cards", follows)
			if !k.local {
				must(s.LetTopicGo(topic, "Counting", "what is counted"))(t)
			}
			if got := s.Topics(); got[0].Of != cards.OfShared || len(s.Problems()) > 0 {
				t.Errorf("the topic is %+v, and the Operator is told %q", got, s.Problems())
			}
			if must(s.Get(a))(t).Topic != topic || must(s.Get(b))(t).Topic != topic {
				t.Error("a card lost its topic")
			}
		})
	}
}

// TestWhatWaitsAsksAfterAProjectWent: the Operator moved a note to a Project of this
// machine while kalfa gave no answer, and then the Project went to the others. What
// waited stays here until they say yes to its text, also in the next core.
func TestWhatWaitsAsksAfterAProjectWent(t *testing.T) {
	h := newRealHome(t, newKalfaEnv)
	s := h.store()
	loose := must(s.Add(cards.Draft{Project: "scratch", Text: "A loose end"}))(t).ID
	there := must(s.Add(cards.Draft{Project: "ledger", Text: "Count the trees"}))(t).ID
	h.write("before", fmt.Sprintf(onApply, "cat >/dev/null; echo 'the lock cannot be taken' >&2; exit 1"))
	must(s.Edit(loose, cards.Edit{Project: new("ledger")}))(t)
	must(s.Edit(there, cards.Edit{Goal: new("All of them have a number")}))(t)
	fresh := must(s.Add(cards.Draft{Project: "ledger", Text: "A new thought"}))(t).ID
	if err := os.Remove(filepath.Join(h.dir, "before")); err != nil {
		t.Fatal(err)
	}
	h.kalfa("ledger", "", "sync", "add", "--yes")
	private := []string{"A loose end", "A new thought", "All of them have a number"}
	for _, when := range []string{"this core", "the next core"} {
		if when == "the next core" {
			s = h.store()
		}
		h.follow(s)
		within(t, 10*time.Second, "nothing is on its way", func() bool { return !strings.Contains(fmt.Sprint(s.Problems()), "for kalfa, and nothing is lost") })
		for _, text := range private {
			if strings.Contains(h.sharedText(), text) {
				t.Fatalf("%s sent %q without a yes", when, text)
			}
		}
		if p := fmt.Sprint(s.Problems()); !strings.Contains(p, "2 cards of ledger") || !strings.Contains(p, "goes to your other machines now") {
			t.Errorf("%s tells the Operator %s", when, p)
		}
	}
	for _, id := range []string{loose, fresh} {
		if _, err := s.Edit(id, cards.Edit{Project: new("ledger")}); !errors.As(err, new(*cards.ShareError)) {
			t.Errorf("no question: %v", err)
		}
		yes(t, func(yes string) (cards.Card, error) {
			return s.Edit(id, cards.Edit{Project: new("ledger"), Share: yes})
		})
	}
	must(s.Edit(there, cards.Edit{Goal: new("All of them have a number"), Title: new("The trees")}))(t)
	for _, text := range private {
		if !strings.Contains(h.sharedText(), text) {
			t.Errorf("%q did not go with the yes", text)
		}
	}
	if p := s.Problems(); len(p) > 0 {
		t.Errorf("the Operator is told %q", p)
	}
}

// TestNobodySaysWhereAProjectIs: kalfa takes changes, and does not say where the
// Projects lie. What was moved to a Project of this machine is kept and goes nowhere
// until kalfa says it.
func TestNobodySaysWhereAProjectIs(t *testing.T) {
	for _, apart := range []bool{false, true} {
		t.Run(fmt.Sprintf("by kalfa notes: %t", apart), func(t *testing.T) {
			t.Parallel()
			nobodySays(t, apart)
		})
	}
}

func nobodySays(t *testing.T, apart bool) {
	h := newRealHome(t, newKalfaEnv)
	asks := `"planner note list"*--folder*`
	if apart {
		h.withoutFolders()
		asks = `"notes "*`
	}
	s := h.store()
	add := func(text string) string {
		return must(s.Add(cards.Draft{Project: "scratch", Text: text}))(t).ID
	}
	waits, moved := add("A loose end"), add("Another end")
	h.write("before", fmt.Sprintf(onApply, "cat >/dev/null; echo 'the lock cannot be taken' >&2; exit 1"))
	must(s.Edit(waits, cards.Edit{Project: new("ledger")}))(t)
	h.write("before", `case "$*" in `+asks+`) echo 'no places' >&2; exit 1 ;; esac`)
	must(s.Edit(moved, cards.Edit{Project: new("ledger")}))(t)
	h.follow(s)
	time.Sleep(3 * time.Second)
	must(s.Edit(waits, cards.Edit{Goal: new("It is tied")}))(t)
	for _, id := range []string{waits, moved} {
		if c := must(s.Get(id))(t); c.Project != "ledger" {
			t.Errorf("the card is %+v", c)
		}
		if n := h.note(id); n["layer"] != "machine" || n["key"] != nil {
			t.Errorf("a Note went while nobody knew where: %v", n)
		}
	}
	if p := fmt.Sprint(s.Problems()); !strings.Contains(p, "2 changes of yours wait for kalfa") {
		t.Errorf("the Operator is told %s", p)
	}
	if err := os.Remove(filepath.Join(h.dir, "before")); err != nil {
		t.Fatal(err)
	}
	within(t, 15*time.Second, "the Note goes to its Project", func() bool {
		return h.note(waits)["key"] == "github.com/desk/ledger" && h.note(moved)["key"] == "github.com/desk/ledger"
	})
	if n := h.note(waits); n["layer"] != "project" || n["shared"] == true || n["goal"] != "It is tied" {
		t.Errorf("the Note is %v", n)
	}
}

// TestPutBackAsksForTheYes: a closed Plan of two Projects, of which one goes to the other
// machines since, is its cards again only with the Operator's yes to the text that goes.
func TestPutBackAsksForTheYes(t *testing.T) {
	for _, k := range []struct {
		name  string
		files bool
	}{{"form 1", true}, {"form 2", false}} {
		t.Run(k.name, func(t *testing.T) {
			h := newRealHome(t, newKalfaEnv)
			h.keepCards(k.files, k.files)
			s := h.store()
			goes, stays := must(s.Add(cards.Draft{Project: "ledger", Text: "Count the trees"}))(t).ID, must(s.Add(cards.Draft{Project: "orchard", Text: "Count the rows"}))(t).ID
			must(s.Shape(goes, cards.Shape{TopicName: new("Counting")}))(t)
			topic := must(s.Get(goes))(t).Topic
			must(s.Place(stays, cards.Place{Topic: &topic}))(t)
			plan := must(s.TopicToReady(topic, "", ""))(t).ID
			must(s.Close(plan, cards.Closing{}))(t)
			h.kalfa("ledger", "", "sync", "add", "--yes")
			s = h.store()
			before := h.files()
			var share *cards.ShareError
			for _, yes := range []string{"", "another yes"} {
				if _, err := s.PutBack(plan, cards.Back{Share: yes}); !errors.As(err, &share) {
					t.Fatalf("put back with the yes %q: %v", yes, err)
				}
				if c := must(s.Get(plan))(t); c.Closed == nil || !maps.Equal(h.files(), before) {
					t.Fatalf("with the yes %q the Plan is %+v, in %v", yes, c, h.files())
				}
			}
			if says := fmt.Sprint(share.Share.Cards); share.Share.Project != "ledger" || !strings.Contains(says, "Count the trees") || strings.Contains(says, "Count the rows") {
				t.Errorf("the question: %+v", share.Share)
			}
			must(s.PutBack(plan, cards.Back{Share: share.Share.Yes}))(t)
			for _, s := range []*cards.Store{s, h.store()} { // also as the next core reads it
				if a, b := must(s.Get(goes))(t), must(s.Get(stays))(t); a.Column != cards.Inbox || !a.Shared || b.Column != cards.Inbox || b.Shared {
					t.Errorf("the cards: %+v, %+v", a, b)
				}
			}
			for path := range h.files() {
				if goesThere := strings.HasPrefix(path, "memory-shared"); strings.Contains(path, goes) != goesThere && (strings.Contains(path, goes) || strings.Contains(path, stays)) {
					t.Errorf("a card lies at %s", path)
				}
			}
		})
	}
}

// TestTheNamesOfBothKalfas: what booster asks and what it writes into a prompt, with a
// kalfa from before the new names and with one that has them.
func TestTheNamesOfBothKalfas(t *testing.T) {
	for env, want := range map[string]string{newKalfaEnv: "kalfa agents worker", oldKalfaEnv: "kalfa worker"} {
		t.Run(env, func(t *testing.T) {
			t.Parallel()
			h := newRealHome(t, env)
			ctx, dir := context.Background(), filepath.Join(h.dir, "src", "harbor")
			if got := h.client.Spell("agents worker"); got != want {
				t.Errorf("a worker is %q, want %q", got, want)
			}
			_, tasks := h.client.Tasks(ctx, dir)
			_, _, plans := h.client.Plans(ctx, dir)
			_, _, agents := h.client.Agents(ctx, dir)
			_, _, requests := h.client.Requests(ctx, dir)
			_, _, deferred := h.client.Deferred(ctx, dir, kalfa.LayerProject)
			_, _, places := h.client.AllNotes(ctx)
			if err := errors.Join(tasks, plans, agents, requests, deferred, places); err != nil {
				t.Error(err)
			}
			if _, err := h.client.Closing(ctx, dir, "no-such-task"); err == nil || strings.Contains(err.Error(), "unknown") || strings.Contains(err.Error(), "no command") {
				t.Errorf("a Task that is not there: %v", err)
			}
		})
	}
}

// TestThePlaceOfEachFolder: kalfa names with its Notes the place of a Project that holds
// none, of one that is an Agent's, and of a folder in no repository or gone, as kalfa
// notes does. A card of each goes there.
func TestThePlaceOfEachFolder(t *testing.T) {
	h := newRealHome(t, newKalfaEnv)
	h.write("data/kalfa/memory-shared/agents.yaml", "schema: 1\nagents:\n  harbor:\n    store: github.com/pier/harbor\n")
	h.projects = append(h.projects, project.Project{Name: "gone", Dir: filepath.Join(h.dir, "src", "gone")})
	list, err := h.client.ListNotesOf(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	var named []string
	for _, p := range list.Places {
		if p.Layer == kalfa.LayerProject {
			named = append(named, p.Key)
		}
	}
	if !slices.Equal(named, []string{"github.com/pier/harbor"}) {
		t.Fatalf("with no folder kalfa names %v, and only harbor is an Agent's", named)
	}
	places := Places{Projects: func() ([]project.Project, error) { return h.projects, nil }, List: h.client.ListNotesOf, Notes: h.client.Notes, All: h.client.AllNotes}
	got, err := places.Ask(context.Background())
	if err != nil || got.Notes == nil {
		t.Fatalf("Ask: %+v, %v", got, err)
	}
	places.List = func(context.Context, ...string) (kalfa.NoteList, error) { return kalfa.NoteList{}, kalfa.ErrNoFolders }
	want, err := places.Ask(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if fmt.Sprintf("%+v", got.Layout) != fmt.Sprintf("%+v", want.Layout) {
		t.Errorf("with the Notes the places are\n%+v\nand by kalfa notes\n%+v", got.Layout, want.Layout)
	}
	if err := os.Remove(filepath.Join(h.dir, "runs")); err != nil { // kalfa notes was this test's
		t.Fatal(err)
	}
	s := h.store()
	for name, place := range map[string]string{"harbor": "github.com/pier/harbor", "beacon": "github.com/pier/beacon", "ledger": "github.com/desk/ledger", "scratch": "", "gone": ""} {
		c := must(s.Add(cards.Draft{Project: name, Text: "A note of " + name}))(t)
		n := h.note(c.ID)
		if key, _ := n["key"].(string); place != "" && (key != place || n["layer"] != "project") || place == "" && n["layer"] != "machine" {
			t.Errorf("the Note of %s is %v", name, n)
		}
	}
	if p := s.Problems(); len(p) > 0 {
		t.Errorf("the Operator is told %q", p)
	}
}

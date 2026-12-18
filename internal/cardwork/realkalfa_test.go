package cardwork

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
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

// realHome is a machine with a kalfa, two Projects that go to the other machines,
// harbor and beacon, two that stay, ledger and orchard, and scratch in no repository.
type realHome struct {
	t        *testing.T
	dir      string
	client   *kalfa.Client
	projects []project.Project
}

func newRealHome(t *testing.T, env string) *realHome {
	t.Helper()
	program := os.Getenv(env)
	if program == "" {
		t.Skipf("%s names no kalfa", env)
	}
	h := &realHome{t: t, dir: t.TempDir()}
	h.write("kalfa", "#!/bin/sh\n[ -f '"+h.dir+"/before' ] && . '"+h.dir+"/before'\nnode '"+program+"' \"$@\"\ncode=$?\n[ -f '"+h.dir+"/after' ] && . '"+h.dir+"/after'\nexit $code\n")
	if err := os.Chmod(filepath.Join(h.dir, "kalfa"), 0o755); err != nil {
		t.Fatal(err)
	}
	h.write("config/kalfa/config.yaml", "schema: 1\nmachine: laptop\nsync-list: [github.com/pier/harbor, github.com/pier/beacon]\n")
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

// kalfa runs a command as a person does it outside booster.
func (h *realHome) kalfa(stdin string, args ...string) string {
	h.t.Helper()
	cmd := exec.Command(h.client.Command, args...)
	cmd.Dir, cmd.Env, cmd.Stdin = "/", h.client.Env, strings.NewReader(stdin)
	out, err := cmd.Output()
	if err != nil {
		var ended *exec.ExitError
		errors.As(err, &ended)
		h.t.Fatalf("kalfa %v: %v\n%s", args, err, ended.Stderr)
	}
	return string(out)
}

const oldCard = `{"schema":1,"id":%q,"project":%q,"machine":"desk","column":"inbox","notes":[{"text":"Sweep the pier","written":"2026-01-05T09:12:44.123456789Z"}]}`

// keepCards has both homes hold cards as files, as those from before the Note do.
func (h *realHome) keepCards() {
	h.t.Helper()
	h.write("data/kalfa/memory-shared/format.yaml", "format: 6\n")
	h.write("data/kalfa/memory/format.yaml", "format: 6\n")
	h.write("data/kalfa/memory-shared/projects/github.com/pier/beacon/notes/aaaaaaaa.json", fmt.Sprintf(oldCard, "aaaaaaaa", "beacon"))
	h.write("data/kalfa/memory/notes/bbbbbbbb.json", fmt.Sprintf(oldCard, "bbbbbbbb", "scratch"))
}

// store is a core that starts with the homes.
func (h *realHome) store() *cards.Store {
	h.t.Helper()
	list := func() ([]project.Project, error) { return h.projects, nil }
	s := cards.New(filepath.Join(h.dir, "booster"), Places{Projects: list, Notes: h.client.Notes, All: h.client.AllNotes}, nil)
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
		name, env string
		cards     bool // the homes hold cards as files
	}{
		{"form 2", newKalfaEnv, false},
		{"form 1", newKalfaEnv, true},
		{"form 1 of an old kalfa", oldKalfaEnv, true},
	} {
		t.Run(k.name, func(t *testing.T) {
			t.Parallel()
			h := newRealHome(t, k.env)
			if k.cards {
				h.keepCards()
			}
			everyAction(t, h)
			for path, form := range h.files() {
				if (form == 1) != k.cards {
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
	deck := must(s.Merge([]string{a, b}, false))(t)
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
	plan := must(s.TopicToReady(get(n1).Topic, ""))(t)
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

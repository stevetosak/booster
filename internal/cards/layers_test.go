package cards

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"math/rand/v2"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// homes are kalfa's two homes in a folder of the test, with the places that it
// names for the Projects.
type homes struct {
	t        *testing.T
	dir      string
	projects []homeProject
	known    []Home // of keys that no Project here has
	err      error  // what kalfa answers in place of the places
	asks     int
	says     []string
}

type homeProject struct {
	name, key string // no key for a folder in no repository
	shared    bool
}

// The Projects of the tests: two that go to the other machines, two that stay,
// and one in no repository.
func newHomes(t *testing.T) *homes {
	t.Helper()
	return &homes{t: t, dir: t.TempDir(), projects: []homeProject{
		{"harbor", "github.com/pier/harbor", true},
		{"beacon", "github.com/pier/beacon", true},
		{"ledger", "github.com/desk/ledger", false},
		{"orchard", "github.com/desk/orchard", false},
		{"scratch", "", false},
	}}
}

func (h *homes) place(key string, shared bool) Folder {
	home := "local"
	if shared {
		home = "shared"
	}
	return Folder{Dir: filepath.Join(h.dir, home, "projects", filepath.FromSlash(key), "notes"), Key: key, Shared: shared}
}

func (h *homes) rest() Folder { return Folder{Dir: filepath.Join(h.dir, "local", "notes")} }

// of is the place of a Project by its name.
func (h *homes) of(name string) Folder {
	for _, p := range h.projects {
		if p.name == name && p.key != "" {
			return h.place(p.key, p.shared)
		}
	}
	return h.rest()
}

// Version has the names and no home, as the real one: nothing tells booster that a
// Project went to the other machines.
func (h *homes) Version() string {
	var out []string
	for _, p := range h.projects {
		out = append(out, p.name+" "+p.key)
	}
	return fmt.Sprint(out, h.known)
}

func (h *homes) Ask(context.Context) (Answer, error) {
	h.asks++
	if h.err != nil {
		return Answer{}, h.err
	}
	out := Answer{Layout: Layout{Homes: slices.Clone(h.known), Rest: h.rest()}, Problems: h.says}
	for _, p := range h.projects {
		out.Homes = append(out.Homes, Home{Project: p.name, Key: p.key, Folder: h.of(p.name)})
		if old := h.place(p.key, !p.shared); p.key != "" && len(filesIn(h.t, old.Dir)) > 0 {
			out.Behind = append(out.Behind, old)
		}
	}
	return out, nil
}

func (h *homes) share(name string) {
	for i := range h.projects {
		if h.projects[i].name == name {
			h.projects[i].shared = true
		}
	}
}

// store is a core that starts with the homes; state is the folder of its machine.
func (h *homes) store(state string) *Store {
	h.t.Helper()
	s := New(filepath.Join(h.dir, state), h, nil)
	s.disk.put = putQuick
	if err := s.Load(); err != nil {
		h.t.Fatal(err)
	}
	return s
}

// all has the text of every file of both homes, by its path.
func (h *homes) all() map[string]string {
	out := map[string]string{}
	for _, home := range []string{"local", "shared"} {
		_ = filepath.WalkDir(filepath.Join(h.dir, home), func(path string, d fs.DirEntry, err error) error {
			if err == nil && !d.IsDir() {
				out[path] = string(contents(h.t, path))
			}
			return nil
		})
	}
	return out
}

func (h *homes) add(s *Store, project, text string) Card {
	h.t.Helper()
	c, err := s.Add(Draft{Project: project, Text: text})
	if err != nil {
		h.t.Fatal(err)
	}
	return c
}

// lies checks in which folder the file of a card or a topic is, and that it is in
// no other one.
func (h *homes) lies(when, name string, want Folder) {
	h.t.Helper()
	var got []string
	for path := range h.all() {
		if filepath.Base(path) == name {
			got = append(got, filepath.Dir(path))
		}
	}
	if !slices.Equal(got, []string{want.Dir}) {
		h.t.Errorf("%s: %s lies in %v, want %s", when, name, got, want.Dir)
	}
}

func look(t *testing.T, s *Store) {
	t.Helper()
	if _, err := s.apply(change{}); err != nil {
		t.Fatal(err)
	}
}

// sameAfterRestart checks that the files say what the store says.
func sameAfterRestart(t *testing.T, when string, s *Store) {
	t.Helper()
	next := again(t, s)
	sameCards(t, when, snapshot(next), snapshot(s))
	if got, want := asJSON(t, next.Archive()), asJSON(t, s.Archive()); got != want {
		t.Errorf("%s: the archive:\n got %s\nwant %s", when, got, want)
	}
	topics := s.Topics()
	for i, t := range topics {
		// A core that kalfa did not answer yet lets no shared card in a topic that stayed,
		// also when it is empty.
		if t.Local && t.Of == "" && s.known.where.asked && !next.known.where.asked {
			topics[i].Of = OfLocal
		}
	}
	if got, want := asJSON(t, next.Topics()), asJSON(t, topics); got != want {
		t.Errorf("%s: the topics:\n got %s\nwant %s", when, got, want)
	}
}

// TestEachCardLiesAtThePlaceOfItsProject, and what has none at the place for that.
func TestEachCardLiesAtThePlaceOfItsProject(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	for _, project := range []string{"harbor", "beacon", "ledger", "orchard", "scratch", "gone"} {
		c := h.add(s, project, "a note of "+project)
		h.lies("a new card of "+project, nameOfCard(c.ID), h.of(project))
		info, err := os.Stat(h.of(project).Dir)
		if err != nil || info.Mode().Perm() != 0o700 {
			t.Errorf("the folder of %s: %v, %v", project, info, err)
		}
	}
	if files := filesIn(t, s.disk.own().Dir); len(files) != 0 {
		t.Errorf("booster's own folder has %v", files)
	}
	sameAfterRestart(t, "the next core", s)
	c := h.add(s, "ledger", "goes to another Project")
	must(t)(s.Edit(c.ID, Edit{Project: new("orchard")}))
	h.lies("a card that moved", nameOfCard(c.ID), h.of("orchard"))
	must(t)(s.Close(c.ID, Closing{}))
	if err := s.Delete(c.ID); err != nil {
		t.Fatal(err)
	}
	if b := fmt.Sprint(h.all()); strings.Contains(b, "another Project") {
		t.Error("a deleted card still has a file")
	}
	if p := s.Problems(); len(p) != 0 {
		t.Errorf("problems: %v", p)
	}
}

// TestTwoProjectsWithOneKey share a folder, where the name tells them apart; a
// card of a key that no Project here has shows under the key.
func TestTwoProjectsWithOneKey(t *testing.T) {
	h := newHomes(t)
	h.projects = append(h.projects, homeProject{"harbor-old", "github.com/pier/harbor", true})
	s := h.store("state")
	a, b := h.add(s, "harbor", "one"), h.add(s, "harbor-old", "two")
	s = again(t, s)
	if c := must(t)(s.Get(a.ID)); c.Project != "harbor" {
		t.Errorf("the first is of %s", c.Project)
	}
	if c := must(t)(s.Get(b.ID)); c.Project != "harbor-old" {
		t.Errorf("the second is of %s", c.Project)
	}
	files := h.all()
	h.projects = h.projects[1:5] // one of them is not on this machine
	h.projects = append(h.projects, homeProject{"pier", "github.com/pier/harbor", true})
	look(t, s)
	if c := must(t)(s.Get(a.ID)); c.Project != "pier" {
		t.Errorf("the only Project with the key here is pier, and the card is of %s", c.Project)
	}
	if now := h.all(); asJSON(t, now) != asJSON(t, files) {
		t.Errorf("another name here changed a file: %v", now)
	}
	h.projects = append(h.projects, homeProject{"quay", "github.com/pier/harbor", true})
	look(t, s)
	if c := must(t)(s.Get(a.ID)); c.Project != "github.com/pier/harbor" {
		t.Errorf("with two that have other names the card is of %s", c.Project)
	}
}

// crossing is a Board on which everything that can join two Projects does, with the
// words of each Project in them.
func crossing(t *testing.T, h *homes, s *Store) {
	t.Helper()
	must := must(t)
	draft := func(project, shows string) Card {
		return must(s.Add(Draft{Project: project, Text: "words-of-" + project, Context: "words-of-" + shows, Of: shows}))
	}
	projects := []string{"harbor", "beacon", "ledger", "orchard", "scratch"}
	for _, p := range projects {
		for _, o := range projects {
			c := draft(p, o)
			must(s.Shape(c.ID, Shape{TopicName: new("the same name"), TopicAbout: new("words-of-" + p)}))
			twin := draft(o, o)
			must(s.Shape(c.ID, Shape{Mark: &Mark{Kind: Duplicate, Of: twin.ID, Reason: "words-of-" + p + " and words-of-" + o}}))
			tied := draft(p, o)
			must(s.Link(tied.ID, Links{Task: &Task{Project: o, ID: "words-of-" + o}, PullRequest: new("https://" + cmpKey(h, o) + "/pull/4")}))
			must(s.SendBack(tied.ID, "words-of-"+p, Session{ID: "s1", Title: "words-of-" + o, Project: o}, Task{Project: o, ID: "words-of-" + o}))
			again := draft(p, o)
			must(s.Link(again.ID, Links{Task: &Task{Project: o, ID: "words-of-" + o}}))
			must(s.Accept(again.ID, Result{Verdict: "holds", Proof: "words-of-" + o, Done: "words-of-" + o}))
			sent := draft(p, o)
			if _, err := s.Send([]string{sent.ID}, func([]Card) (Session, error) { return Session{ID: "s2", Title: "words-of-" + o, Project: o}, nil }); err != nil {
				t.Fatal(err)
			}
			one, two := draft(p, o), draft(p, p)
			if _, err := s.Merge([]string{one.ID, two.ID}, false, ""); err != nil {
				t.Fatal(err)
			}
		}
	}
}

// cmpKey is the address of a Project's repository.
func cmpKey(h *homes, name string) string {
	if key := h.of(name).Key; key != "" {
		return key
	}
	return "example.org/none/none"
}

// foreign finds the words of another Project in the files of the homes. Those of
// the shared home may have the words of every Project there.
func foreign(h *homes) []string {
	var out []string
	for path, text := range h.all() {
		for _, p := range h.projects {
			folder := h.of(p.name)
			if filepath.Dir(path) != folder.Dir || folder.Key == "" {
				continue
			}
			for _, o := range h.projects {
				if o.name == p.name || p.shared && o.shared {
					continue
				}
				for _, word := range []string{"words-of-" + o.name, `"` + o.name + `"`, o.key} {
					if word != "" && strings.Contains(text, word) {
						out = append(out, fmt.Sprintf("%s has %s:\n%s", path, word, text))
					}
				}
			}
		}
	}
	return out
}

// TestNoFileHasAWordOfAnotherProject, after all that can join two, also when one
// of them goes to the shared home as it is; and nothing is lost on this machine.
func TestNoFileHasAWordOfAnotherProject(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	crossing(t, h, s)
	if found := foreign(h); len(found) > 0 {
		t.Fatalf("%d files have foreign words, such as %s", len(found), found[0])
	}
	sameAfterRestart(t, "the next core", s)
	var contexts int
	for _, c := range append(s.List(), s.Archive()...) {
		for _, n := range c.Notes {
			if n.Context == "" {
				t.Errorf("what the window showed is lost on the card %s", c.ID)
			}
			contexts++
		}
	}
	if contexts == 0 {
		t.Error("no note was read")
	}

	before := snapshot(s)
	h.syncAdd("ledger", nil)
	look(t, s)
	if found := foreign(h); len(found) > 0 {
		t.Fatalf("after the sync of a Project %d files have foreign words, such as %s", len(found), found[0])
	}
	sameAfterRestart(t, "after the sync of a Project", s)
	after := snapshot(s)
	if len(after) != len(before) {
		t.Errorf("%d cards, and before it %d", len(after), len(before))
	}
	for id, c := range before {
		if got := after[id]; got.Project != c.Project || asJSON(t, texts(got)) != asJSON(t, texts(c)) {
			t.Errorf("the card %+v is now %+v", c, got)
		}
	}
	for _, c := range s.List() {
		if c.Mark == nil || c.Mark.Of == "" {
			continue
		}
		if other, _ := s.Get(c.Mark.Of); s.state.shared(c) != s.state.shared(other) {
			t.Errorf("a mark joins a card of %s and one of %s", c.Project, other.Project)
		}
	}
}

// syncAdd is kalfa sync add: the Project is shared from now on, its files are
// copied, and the old ones removed where they are still as they were. between runs
// after each step.
func (h *homes) syncAdd(name string, between func(step string)) {
	h.t.Helper()
	if between == nil {
		between = func(string) {}
	}
	from := h.of(name)
	h.share(name)
	to := h.of(name)
	between("listed")
	files := filesIn(h.t, from.Dir)
	if err := os.MkdirAll(to.Dir, 0o700); err != nil {
		h.t.Fatal(err)
	}
	for file, text := range files {
		if err := os.WriteFile(filepath.Join(to.Dir, file), []byte(text), 0o600); err != nil {
			h.t.Fatal(err)
		}
	}
	between("copied")
	for file, text := range filesIn(h.t, from.Dir) {
		if files[file] == text {
			if err := os.Remove(filepath.Join(from.Dir, file)); err != nil {
				h.t.Fatal(err)
			}
		}
	}
	_ = os.Remove(from.Dir) // when it is empty
	between("removed")
}

// TestSyncAddWhileBoosterRuns: whatever the Operator does at each step of it, no
// card is lost or there twice. Nothing tells booster of the step between kalfa's copy of
// the files and the end of the old ones: a card that is written then stays on this
// machine, for the next sync add, and one that is deleted then is in the copy.
func TestSyncAddWhileBoosterRuns(t *testing.T) {
	for _, step := range []string{"", "listed", "copied", "removed"} {
		h := newHomes(t)
		old := h.of("ledger")
		s := h.store("state")
		a, b, c := h.add(s, "ledger", "stays"), h.add(s, "ledger", "is changed"), h.add(s, "ledger", "is deleted")
		topic := must(t)(s.Shape(a.ID, Shape{TopicName: new("Books")})).Topic
		must(t)(s.Shape(b.ID, Shape{TopicName: new("Books")}))
		other := h.add(s, "orchard", "stays here")
		var made Card
		h.syncAdd("ledger", func(now string) {
			if now != step {
				return
			}
			must(t)(s.Edit(b.ID, Edit{Text: new("changed while it goes")}))
			if err := s.Delete(c.ID); err != nil {
				t.Fatal(err)
			}
			made = h.add(s, "ledger", "written while it goes")
		})
		look(t, s)
		want := map[string]string{a.ID: "stays", b.ID: "changed while it goes", other.ID: "stays here"}
		if step == "" {
			want[b.ID], want[c.ID] = "is changed", "is deleted"
		} else {
			want[made.ID] = "written while it goes"
		}
		stays := map[string]string{} // at the old place
		if step == "copied" {
			want[c.ID] = "is deleted"
			stays[nameOfCard(made.ID)] = ""
		}
		got := map[string]string{}
		for _, c := range s.List() {
			got[c.ID] = c.Notes[0].Text
		}
		if fmt.Sprint(got) != fmt.Sprint(want) {
			t.Errorf("at %q: the cards are %v, want %v", step, got, want)
		}
		for id := range want {
			at := h.of("ledger")
			if _, ok := stays[nameOfCard(id)]; ok {
				at = old
			}
			if id != other.ID {
				h.lies("a card, changed at "+step, nameOfCard(id), at)
			}
		}
		h.lies("the topic", nameOfTopic(topic), h.of("ledger"))
		if got := filesIn(t, old.Dir); !slices.Equal(slices.Sorted(maps.Keys(got)), slices.Sorted(maps.Keys(stays))) {
			t.Errorf("at %q: the folder that the Project left has %v", step, got)
		}
		h.add(s, "ledger", "after it")
		if got := filesIn(t, old.Dir); len(got) != len(stays) {
			t.Errorf("at %q: a new card came to the folder that the Project left", step)
		}
		sameAfterRestart(t, "after the sync at "+step, s)
	}
}

// TestAChangeFromOutside shows, and no change here is written over it. What this
// booster does not know in a file stays.
func TestAChangeFromOutside(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	c := h.add(s, "harbor", "the gate sticks")
	path := filepath.Join(h.of("harbor").Dir, nameOfCard(c.ID))
	var doc map[string]any
	if err := json.Unmarshal(contents(t, path), &doc); err != nil {
		t.Fatal(err)
	}
	write := func(path string, doc map[string]any) {
		b, _ := json.Marshal(doc)
		if err := os.WriteFile(path+".tmp", b, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(path+".tmp", path); err != nil {
			t.Fatal(err)
		}
	}
	doc["title"], doc["colour"] = "A title from the other machine", "red"
	doc["notes"].([]any)[0].(map[string]any)["mood"] = "calm"
	write(path, doc)
	got := must(t)(s.Edit(c.ID, Edit{Goal: new("It opens")}))
	if got.Title != "A title from the other machine" || got.Goal != "It opens" {
		t.Errorf("after a change on both sides: %+v", got)
	}
	for _, kept := range []string{`"colour": "red"`, `"mood": "calm"`, `"title": "A title from the other machine"`, `"goal": "It opens"`} {
		if b := string(contents(t, path)); !strings.Contains(b, kept) {
			t.Errorf("the file has no %s:\n%s", kept, b)
		}
	}

	other := filepath.Join(h.of("harbor").Dir, "abcd1234.json")
	doc["id"], doc["title"], doc["machine"] = "abcd1234", "Came with a sync", "another"
	write(other, doc)
	look(t, s)
	if c := must(t)(s.Get("abcd1234")); c.Title != "Came with a sync" || c.Project != "harbor" {
		t.Errorf("a card that came: %+v", c)
	}
	if err := os.Remove(other); err != nil {
		t.Fatal(err)
	}
	look(t, s)
	if _, err := s.Get("abcd1234"); !errors.Is(err, ErrNotFound) {
		t.Errorf("a card that went: %v", err)
	}

	// One that changes between the look and the write.
	once := true
	err := s.change(Operator, func(st *state) error {
		if once {
			once = false
			doc["id"], doc["title"] = c.ID, "Changed in the same moment"
			write(path, doc)
		}
		c, err := st.card(c.ID)
		c.DoneWhen = "It swings"
		return err
	})
	if got = must(t)(s.Get(c.ID)); err != nil || got.Title != "Changed in the same moment" || got.DoneWhen != "It swings" {
		t.Errorf("written over: %+v, %v", got, err)
	}
}

// TestAFileThatCannotBeRead is named, with no word of it, stops nothing, and stays
// as it is.
func TestAFileThatCannotBeRead(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	good := h.add(s, "ledger", "a good one")
	for name, text := range map[string]string{
		"aa11.json": `{"schema":1,"id":"aa11","notes":[{"text":"quicksilver`,
		"aa12.json": `{"schema":1,"id":"aa12","column":"inbox","notes":"quicksilver"}`,
		"aa13.json": `{"schema":99,"id":"aa13","column":"inbox","notes":[{"text":"quicksilver"}]}`,
		"aa14.json": `{"schema":1,"id":"other","column":"inbox","notes":[]}`,
		"aa15.json": `{"schema":1,"id":"aa15","column":"quicksilver","notes":[]}`,
	} {
		path := filepath.Join(h.of("ledger").Dir, name)
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		look(t, s)
		says := strings.Join(s.Problems(), "\n")
		if !strings.Contains(says, path) || strings.Contains(says, "quicksilver") {
			t.Errorf("%s: the window says %q", name, says)
		}
		if _, starts := s.Board(); !starts.Unsure {
			t.Errorf("%s: the store is sure of its cards", name)
		}
		must(t)(s.Edit(good.ID, Edit{Title: new(name)}))
		if string(contents(t, path)) != text {
			t.Errorf("%s changed", name)
		}
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
		look(t, s)
		if p := s.Problems(); len(p) != 0 {
			t.Errorf("%s: without it the window says %v", name, p)
		}
	}
	// What is no card's file is no fault.
	for _, name := range []string{"README.md", ".aa16.json-123", "aa.bb.json"} {
		if err := os.WriteFile(filepath.Join(h.of("ledger").Dir, name), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	s = again(t, s)
	if p := s.Problems(); len(p) != 0 || len(s.List()) != 1 {
		t.Errorf("problems %v, cards %v", p, s.List())
	}
	if files := filesIn(t, h.of("ledger").Dir); files[".aa16.json-123"] != "" || files["README.md"] != "x" {
		t.Errorf("the folder has %v", files)
	}
}

// TestWithNoAnswer the cards lie in booster's own folder, are told of, and go to
// their places with the first answer.
func TestWithNoAnswer(t *testing.T) {
	h := newHomes(t)
	h.err = errors.New("kalfa is not installed")
	s := h.store("state")
	now := time.Now()
	s.now = func() time.Time { return now }
	crossing(t, h, s)
	if len(h.all()) != 0 {
		t.Fatalf("files in kalfa's homes with no answer: %v", h.all())
	}
	if p := s.Problems(); len(p) != 1 || !strings.Contains(p[0], "cards wait in booster's own folder") || !strings.Contains(p[0], "kalfa is not installed") {
		t.Errorf("problems: %v", p)
	}
	sameAfterRestart(t, "with no answer", s)
	before := snapshot(s)
	asks := h.asks
	look(t, s)
	if h.asks != asks {
		t.Error("it asks again at once")
	}
	h.err = nil
	now = now.Add(askAgain)
	look(t, s)
	if files := filesIn(t, s.disk.own().Dir); len(files) != 0 {
		t.Errorf("booster's own folder still has %d files", len(files))
	}
	if found := foreign(h); len(found) > 0 {
		t.Fatalf("%d files have foreign words, such as %s", len(found), found[0])
	}
	// The topic got cards of both kinds while nobody knew which are which.
	if p := s.Problems(); len(p) != 1 || !strings.Contains(p[0], "“the same name” stays on this machine") {
		t.Errorf("problems: %v", p)
	}
	for id, c := range before {
		if got := must(t)(s.Get(id)); got.Project != c.Project || asJSON(t, texts(got)) != asJSON(t, texts(c)) {
			t.Errorf("the card %+v is now %+v", c, got)
		}
	}
	sameAfterRestart(t, "after the first answer", s)

	// It fails later: what lies at its place is read and changed there, and a new
	// card waits.
	h.err = errors.New("kalfa did not answer")
	s = again(t, s)
	var old Card
	for _, c := range s.List() {
		if c.Project == "harbor" && c.waits() && c.Joined == nil {
			old = c
		}
	}
	must(t)(s.Edit(old.ID, Edit{Title: new("changed with no answer")}))
	h.lies("a card that was there", nameOfCard(old.ID), h.of("harbor"))
	made := h.add(s, "harbor", "written with no answer")
	if files := filesIn(t, s.disk.own().Dir); len(files) != 1 || files[nameOfCard(made.ID)] == "" {
		t.Errorf("booster's own folder has %v", files)
	}
	h.err = nil
	s = again(t, s)
	h.lies("after the answer", nameOfCard(made.ID), h.of("harbor"))
	if c := must(t)(s.Get(old.ID)); c.Title != "changed with no answer" {
		t.Errorf("the card: %+v", c)
	}
}

// TestWhatKalfaTellsGoesAway once it is no longer so, also where no file changed, and
// is not asked for all the time until then.
func TestWhatKalfaTellsGoesAway(t *testing.T) {
	h := newHomes(t)
	h.says = []string{"some notes are still in the Local home"}
	s := h.store("state")
	now := time.Now()
	s.now = func() time.Time { return now }
	h.add(s, "ledger", "one")
	if p := s.Problems(); !slices.Equal(p, h.says) {
		t.Fatalf("problems: %v", p)
	}
	asks := h.asks
	for range 60 {
		now = now.Add(lookEvery)
		look(t, s)
	}
	if n := h.asks - asks; n < 4 || n > 7 {
		t.Errorf("it asks %d times in an hour", n)
	}
	h.projects = append(h.projects, homeProject{"mill", "github.com/desk/mill", false})
	look(t, s)
	asks = h.asks
	now = now.Add(askAgain)
	look(t, s)
	if h.asks != asks+1 {
		t.Error("after a change of the Projects the next question waits as long as the ones before")
	}
	h.says = nil
	now = now.Add(askAtMost)
	look(t, s)
	if p := s.Problems(); len(p) != 0 {
		t.Errorf("problems: %v", p)
	}
	asks = h.asks
	now = now.Add(24 * time.Hour)
	look(t, s)
	if h.asks != asks {
		t.Error("it asks again with nothing wrong")
	}
}

// TestTheOperatorSaysYesToWhatGoes: a card of a Project that stays goes to a
// shared one only with the yes to the text that it has then.
func TestTheOperatorSaysYesToWhatGoes(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	must := must(t)
	asks := func(name string, err error) Share {
		t.Helper()
		var e *ShareError
		if !errors.As(err, &e) {
			t.Fatalf("%s is not asked for: %v", name, err)
		}
		if b := asJSON(t, h.sharedFiles()); strings.Contains(b, "secret") {
			t.Fatalf("%s: the text is there already: %s", name, b)
		}
		return e.Share
	}
	c := must(s.Add(Draft{Project: "ledger", Title: "The secret title", Text: "the secret text", Context: "a ledger page", Of: "ledger"}))
	must(s.Shape(c.ID, Shape{Goal: new("the secret goal"), TopicName: new("Books")}))
	_, err := s.Edit(c.ID, Edit{Project: new("harbor")})
	share := asks("a move", err)
	says := asJSON(t, share)
	for _, text := range []string{"The secret title", "the secret text", "the secret goal", "what the window showed", "Books", "harbor"} {
		if !strings.Contains(says, text) {
			t.Errorf("the question does not say %q: %s", text, says)
		}
	}
	if strings.Contains(says, "a ledger page") {
		t.Errorf("the question shows what does not go as if it did: %s", says)
	}
	must(s.Edit(c.ID, Edit{Text: new("another secret text")}))
	_, err = s.Edit(c.ID, Edit{Project: new("harbor"), Share: share.Yes})
	asks("a yes to another text", err)
	_, err = s.Edit(c.ID, Edit{Project: new("harbor")})
	got := must(s.Edit(c.ID, Edit{Project: new("harbor"), Share: asks("the move again", err).Yes}))
	h.lies("with the yes", nameOfCard(c.ID), h.of("harbor"))
	if got.Topic != "" || got.Notes[0].Context != "a ledger page" || len(foreign(h)) != 0 {
		t.Errorf("the card: %+v", got)
	}

	// Back needs no yes, and the undo of that does.
	must(s.Edit(c.ID, Edit{Project: new("ledger")}))
	h.lies("back", nameOfCard(c.ID), h.of("ledger"))
	_, err = s.Edit(c.ID, Edit{Project: new("harbor")})
	asks("the undo of the way back", err)
	must(s.Edit(c.ID, Edit{Text: new("plain"), Title: new(""), Goal: new("")}))

	// Cards that became one, and a whole topic of several Projects of which one is
	// shared since.
	a, b := h.add(s, "ledger", "secret one"), h.add(s, "ledger", "secret two")
	must(s.Shape(b.ID, Shape{Title: new("The second secret")}))
	m, err := s.Merge([]string{a.ID, b.ID}, false, "")
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.Edit(m.ID, Edit{Project: new("beacon")})
	share = asks("a merged card", err)
	if len(share.Cards) != 1 {
		t.Fatalf("a merged card is asked for as %d: %+v", len(share.Cards), share)
	}
	says = asJSON(t, share.Cards[0].Says)
	for _, text := range []string{"secret one", "secret two", "(part ", "The second secret"} {
		if strings.Count(says, text) != 1 {
			t.Errorf("the question does not say %q once: %s", text, says)
		}
	}
	if err := s.Delete(m.ID); err != nil {
		t.Fatal(err)
	}
	x, y := h.add(s, "ledger", "secret x"), h.add(s, "orchard", "secret y")
	for _, id := range []string{x.ID, y.ID} {
		must(s.Shape(id, Shape{TopicName: new("secret gates")}))
	}
	p, err := s.TopicToReady(must(s.Get(x.ID)).Topic, "", "")
	if err != nil {
		t.Fatal(err)
	}
	h.lies("a Plan of two Projects", nameOfCard(p.ID), h.rest())
	h.syncAdd("ledger", nil)
	look(t, s)
	h.lies("a Plan of a shared and another Project", nameOfCard(p.ID), h.rest())
	_, err = s.Split(p.ID, "")
	asks("the undo of a Plan", err)
	_, err = s.Place(p.ID, Place{Column: new(Inbox)})
	share = asks("a Plan back to Inbox", err)
	must(s.Place(p.ID, Place{Column: new(Inbox), Share: share.Yes}))
	h.lies("the step of the shared one", nameOfCard(x.ID), h.of("ledger"))
	h.lies("the step of the other one", nameOfCard(y.ID), h.of("orchard"))
	if c := must(s.Get(x.ID)); c.Topic != "" {
		t.Error("a shared card is in a topic of this machine")
	}
	if c := must(s.Get(y.ID)); c.Topic == "" {
		t.Error("the card that stays lost its topic")
	}
}

func (h *homes) sharedFiles() map[string]string {
	out := h.all()
	for path := range out {
		if !strings.HasPrefix(path, filepath.Join(h.dir, "shared")) {
			delete(out, path)
		}
	}
	return out
}

// closedPlan is a closed Plan of two Projects that stayed, the first of which is shared
// since: put back, it is its cards again, and the one of them would go.
func (h *homes) closedPlan(s *Store) (plan, goes, stays Card) {
	h.t.Helper()
	must := must(h.t)
	goes, stays = h.add(s, "ledger", "secret x"), h.add(s, "orchard", "secret y")
	for _, id := range []string{goes.ID, stays.ID} {
		must(s.Shape(id, Shape{TopicName: new("secret gates")}))
	}
	plan = must(s.TopicToReady(must(s.Get(goes.ID)).Topic, "", ""))
	plan = must(s.Close(plan.ID, Closing{}))
	h.syncAdd("ledger", nil)
	look(h.t, s)
	h.lies("the closed Plan", nameOfCard(plan.ID), h.rest())
	return plan, goes, stays
}

// asksFirst makes a change that needs the Operator's yes: with none and with one to
// another text it changes nothing, and with the yes it is made.
func (h *homes) asksFirst(s *Store, name string, change func(yes string) error) Share {
	h.t.Helper()
	before := h.all()
	var e *ShareError
	for _, yes := range []string{"", "another yes"} {
		if err := change(yes); !errors.As(err, &e) {
			h.t.Fatalf("%s with the yes %q is not asked for: %v", name, yes, err)
		}
		if now := h.all(); !maps.Equal(now, before) {
			h.t.Fatalf("%s with the yes %q changed the files: %v", name, yes, now)
		}
	}
	if err := change(e.Share.Yes); err != nil {
		h.t.Fatalf("%s with the yes: %v", name, err)
	}
	return e.Share
}

// TestPutBackAsksFirst: a closed Plan is its cards again in Inbox, from Done and from
// the archive, and the one that goes to the other machines goes only with the yes.
func TestPutBackAsksFirst(t *testing.T) {
	for name, wait := range map[string]time.Duration{"from Done": 0, "from the archive": inDone + time.Hour} {
		t.Run(name, func(t *testing.T) {
			h := newHomes(t)
			s := h.store("state")
			must := must(t)
			plan, goes, stays := h.closedPlan(s)
			later(s, wait)
			look(t, s)
			if archived := len(s.Archive()) == 1; archived != (wait > 0) {
				t.Fatalf("the Plan is in the archive: %t", archived)
			}
			share := h.asksFirst(s, "put back", func(yes string) error {
				_, err := s.PutBack(plan.ID, Back{Share: yes})
				return err
			})
			says := asJSON(t, share)
			if share.Project != "ledger" || len(share.Cards) != 1 || !strings.Contains(says, "secret x") || strings.Contains(says, "secret y") {
				t.Errorf("the question: %s", says)
			}
			h.lies("the step that goes", nameOfCard(goes.ID), h.of("ledger"))
			h.lies("the step that stays", nameOfCard(stays.ID), h.of("orchard"))
			if c := must(s.Get(goes.ID)); c.Column != Inbox || c.Closed != nil || !c.Shared {
				t.Errorf("the step that goes: %+v", c)
			}
			if b := asJSON(t, h.sharedFiles()); strings.Contains(b, "secret y") || strings.Contains(b, "secret gates") {
				t.Errorf("there is more than the Operator read: %s", b)
			}
			sameAfterRestart(t, "the next core", s)
		})
	}
}

// TestACardMadeOfOneThatStayed goes to the other machines with the words of that one,
// so a merge and a topic's way to Ready ask first too, with all that the new card says.
func TestACardMadeOfOneThatStayed(t *testing.T) {
	// stayed is a card of harbor that nobody said yes for, since it came there while
	// nobody knew that harbor is shared.
	stayed := func(h *homes, shape Shape) (*Store, Card) {
		h.err = errors.New("no answer")
		s := h.store("state")
		c := h.add(s, "ledger", "secret one")
		must(h.t)(s.Edit(c.ID, Edit{Project: new("harbor")}))
		must(h.t)(s.Shape(c.ID, shape))
		h.err = nil
		s = again(h.t, s)
		if c = must(h.t)(s.Get(c.ID)); c.Shared {
			h.t.Fatal("it went with no yes")
		}
		return s, c
	}
	t.Run("merge", func(t *testing.T) {
		h := newHomes(t)
		s, c := stayed(h, Shape{Title: new("The secret title")})
		other := h.add(s, "harbor", "of harbor")
		var made Card
		share := h.asksFirst(s, "a merge", func(yes string) (err error) {
			made, err = s.Merge([]string{other.ID, c.ID}, false, yes)
			return err
		})
		says := asJSON(t, share)
		for _, text := range []string{"secret one", "The secret title"} {
			if !strings.Contains(says, text) {
				t.Errorf("the question does not say %q: %s", text, says)
			}
		}
		if len(share.Cards) != 1 {
			t.Errorf("one card is asked for as %d", len(share.Cards))
		}
		h.lies("with the yes", nameOfCard(made.ID), h.of("harbor"))
	})
	t.Run("a topic to Ready", func(t *testing.T) {
		h := newHomes(t)
		s, c := stayed(h, Shape{TopicName: new("Gates")})
		var made Card
		share := h.asksFirst(s, "a topic to Ready", func(yes string) (err error) {
			made, err = s.TopicToReady(c.Topic, "", yes)
			return err
		})
		if says := asJSON(t, share); !strings.Contains(says, "secret one") || !strings.Contains(says, "Gates") {
			t.Errorf("the question: %s", says)
		}
		h.lies("with the yes", nameOfCard(made.ID), h.of("harbor"))
	})
}

// TestALookGoesBeforeAChange: what goes to the other machines since kalfa's answer says
// so is no matter of the change that comes first after it.
func TestALookGoesBeforeAChange(t *testing.T) {
	h := newHomes(t)
	h.err = errors.New("no answer")
	s := h.store("state")
	x, y := h.add(s, "ledger", "x"), h.add(s, "orchard", "y")
	for _, id := range []string{x.ID, y.ID} {
		must(t)(s.Shape(id, Shape{TopicName: new("Gates")}))
	}
	must(t)(s.TopicToReady(must(t)(s.Get(x.ID)).Topic, "", ""))
	h.err, s.asked = nil, asked{}
	h.share("ledger")
	h.share("orchard")
	if _, err := s.Add(Draft{Project: "scratch", Text: "a new note"}); err != nil {
		t.Errorf("a new note: %v", err)
	}
}

// TestAMoveWhileNobodyKnows where the cards lie waits for the yes once kalfa says
// that the Project is shared.
func TestAMoveWhileNobodyKnows(t *testing.T) {
	h := newHomes(t)
	h.err = errors.New("no answer")
	s := h.store("state")
	c, own := h.add(s, "ledger", "secret"), h.add(s, "harbor", "of harbor")
	must(t)(s.Edit(c.ID, Edit{Project: new("harbor")}))
	h.err = nil
	s = again(t, s)
	h.lies("a card that was written for the Project", nameOfCard(own.ID), h.of("harbor"))
	if b := fmt.Sprint(h.all()); strings.Contains(b, "secret") {
		t.Fatalf("it went with no yes: %s", b)
	}
	if p := s.Problems(); len(p) != 1 || !strings.Contains(p[0], "1 card of harbor") {
		t.Errorf("problems: %v", p)
	}
	_, err := s.Edit(c.ID, Edit{Project: new("harbor")})
	var e *ShareError
	if !errors.As(err, &e) {
		t.Fatalf("not asked: %v", err)
	}
	must(t)(s.Edit(c.ID, Edit{Project: new("harbor"), Share: e.Share.Yes}))
	h.lies("with the yes", nameOfCard(c.ID), h.of("harbor"))
}

// TestWhereATopicLies follows its cards, and its words never come back to the
// folder of one Project.
func TestWhereATopicLies(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	must := must(t)
	topic, err := s.AddTopic(Operator, "", "Mail", "")
	if err != nil {
		t.Fatal(err)
	}
	name := nameOfTopic(topic.ID)
	h.lies("with no card", name, h.rest())
	put := func(project string) Card {
		c := h.add(s, project, "x")
		return must(s.Place(c.ID, Place{Topic: &topic.ID}))
	}
	put("ledger")
	h.lies("with a card of one Project", name, h.of("ledger"))
	other := put("orchard")
	h.lies("with cards of two that stay", name, h.rest())
	if err := s.Delete(other.ID); err != nil {
		t.Fatal(err)
	}
	h.lies("with one Project again", name, h.rest())
	// The Plan of it has its name, also when the topic is gone.
	plan, err := s.TopicToReady(topic.ID, "", "")
	if err != nil {
		t.Fatal(err)
	}
	h.lies("the Plan of its one Project", nameOfCard(plan.ID), h.rest())
	must(s.Close(plan.ID, Closing{}))
	if err := s.DeleteTopic(topic.ID); err != nil {
		t.Fatal(err)
	}
	h.lies("the Plan with no topic", nameOfCard(plan.ID), h.rest())
	s = again(t, s)
	must(s.Edit(h.add(s, "orchard", "x").ID, Edit{Title: new("a change")}))
	h.lies("the Plan for the next core", nameOfCard(plan.ID), h.rest())
	topic, err = s.AddTopic(Operator, "", "Mail", "")
	if err != nil {
		t.Fatal(err)
	}
	name = nameOfTopic(topic.ID)
	put("ledger")
	put("orchard")
	h.lies("another one with cards of two", name, h.rest())
	c := h.add(s, "harbor", "x")
	if _, err := s.Place(c.ID, Place{Topic: &topic.ID}); !errors.Is(err, ErrInvalid) {
		t.Errorf("a card that goes to the other machines in a topic that stays: %v", err)
	}
	// The other machines have a topic of their own, also with the same name.
	must(s.Shape(c.ID, Shape{TopicName: new("mail")}))
	shared := must(s.Get(c.ID)).Topic
	if shared == topic.ID {
		t.Fatal("the same topic")
	}
	h.lies("a shared one", nameOfTopic(shared), h.of("harbor"))
	must(s.Shape(h.add(s, "beacon", "x").ID, Shape{TopicName: new("Mail")}))
	h.lies("with cards of two that are shared", nameOfTopic(shared), h.of("harbor"))
	if len(s.Topics()) != 2 {
		t.Errorf("the topics: %+v", s.Topics())
	}
	if _, err := s.AddTopic(Operator, c.ID, "Mail", ""); !errors.Is(err, ErrInvalid) {
		t.Errorf("a second one with the name: %v", err)
	}
	if _, err := s.EditTopic(Operator, shared, new("Post"), nil); err != nil {
		t.Error(err)
	}
	if _, err := s.EditTopic(Operator, shared, new("Mail"), nil); err != nil {
		t.Errorf("a name that only a topic of the others has: %v", err)
	}
	sameAfterRestart(t, "the next core", s)
}

// TestTwoMachines: a card is sorted by itself where it was written and starts where
// it got its yes; the other machine writes nothing by itself.
func TestTwoMachines(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	far := &homes{t: t, dir: h.dir, projects: slices.Clone(h.projects)}
	far.projects[0].name = "pier" // another name there
	o := New(filepath.Join(h.dir, "far"), far, nil)
	o.disk.here.Machine = "far"
	if err := o.Load(); err != nil {
		t.Fatal(err)
	}
	must := must(t)

	c := h.add(s, "harbor", "the gate sticks")
	yes := h.add(s, "harbor", "paint the pier")
	yes = must(s.Place(yes.ID, Place{Column: new(Ready)}))
	done := h.add(s, "harbor", "done long ago")
	must(s.Close(done.ID, Closing{}))
	files := asJSON(t, h.all())
	look(t, o)
	if got := must(o.Get(c.ID)); got.Project != "pier" || !got.Fresh {
		t.Errorf("there the card is %+v", got)
	}
	if n := o.News(); n.Own != 0 || n.All != 1 {
		t.Errorf("there %+v is new", n)
	}
	if _, err := o.Give(yes.ID, *yes.Approved, Session{ID: "m1"}); !errors.Is(err, ErrNotReady) {
		t.Errorf("it starts there: %v", err)
	}
	if _, starts := o.Board(); starts.Here(must(o.Get(yes.ID))) {
		t.Error("the yes is of that machine")
	}
	later(s, inDone+time.Hour)
	later(o, inDone+time.Hour)
	look(t, s)
	look(t, o)
	if len(s.Archive()) != 1 || len(o.Archive()) != 1 {
		t.Error("the card did not leave Done on both")
	}
	if now := asJSON(t, h.all()); now != files {
		t.Errorf("a look wrote:\n%s\nwant\n%s", now, files)
	}

	// By the Operator's hand there it is sorted and given.
	if r := o.Read(Kind{Shared: true}); len(r.Fresh) != 0 || len(r.Others) != 2 || r.Takes(r.Others[0]) {
		t.Errorf("a sort by itself there reads %v", ids(r.Fresh))
	}
	if refused := sorted(t, o, Sorting{At: o.now(), Kind: Kind{Shared: true}, Cards: []Found{{Card: c.ID, Title: "x"}}}); len(refused) != 1 {
		t.Errorf("a sort by itself there writes on the card: %v", refused)
	}
	r := o.Read(Kind{Shared: true, ByHand: true})
	if !slices.Equal(ids(r.Fresh), []string{c.ID}) {
		t.Errorf("a sort there reads %v", ids(r.Fresh))
	}
	sorted(t, o, Sorting{At: r.At, Kind: r.Kind, Cards: []Found{{Card: c.ID, Title: "The gate"}}})
	if _, _, err := o.GiveAgain(yes.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := o.Give(yes.ID, *yes.Approved, Session{ID: "m1"}); err != nil {
		t.Errorf("given there by hand: %v", err)
	}
	look(t, s)
	if got := must(s.Get(c.ID)); got.Title != "The gate" || got.Project != "harbor" {
		t.Errorf("here the card is %+v", got)
	}
	if _, starts := s.Board(); starts.Here(must(s.Get(yes.ID))) {
		t.Error("it would start on both machines")
	}
}

// TestTheSortSeesOneKind: a run over the cards that go to the other machines reads
// no word of the others, and each kind keeps its own news.
func TestTheSortSeesOneKind(t *testing.T) {
	h := newHomes(t)
	s := h.store("state")
	crossing(t, h, s)
	shared := s.Read(Kind{Shared: true})
	for _, p := range h.projects {
		if text := asJSON(t, shared); !p.shared && (strings.Contains(text, "words-of-"+p.name) || strings.Contains(text, `"`+p.name+`"`)) {
			t.Errorf("the run over the shared cards reads a word of %s", p.name)
		}
	}
	rest := s.Read(Kind{})
	if len(shared.Fresh) == 0 || len(rest.Fresh) == 0 || len(shared.Topics) != 1 || len(rest.Topics) != 1 {
		t.Fatalf("%d and %d new cards, topics %v and %v", len(shared.Fresh), len(rest.Fresh), shared.Topics, rest.Topics)
	}
	all := s.News().Own
	if refused := sorted(t, s, Sorting{At: shared.At, Kind: shared.Kind, Cards: []Found{{Card: rest.Fresh[0].ID, Title: "x"}}}); len(refused) != 1 {
		t.Errorf("a run wrote on a card of the other kind: %v", refused)
	}
	if n := s.News().Own; n != all-len(shared.Fresh) {
		t.Errorf("after one of the two runs %d cards are new, want %d", n, all-len(shared.Fresh))
	}
	again := again(t, s)
	if r := again.Read(Kind{}); len(r.Fresh) != len(rest.Fresh) {
		t.Errorf("the other run reads %d new cards, want %d", len(r.Fresh), len(rest.Fresh))
	}
	sorted(t, again, Sorting{At: again.Read(Kind{}).At})
	if n := again.News(); n.Own != 0 {
		t.Errorf("after both runs: %+v", n)
	}
}

// TestASortMakesATopicOfTwo Projects, whose folder is not there yet: the change that
// asks for it first begins anew on cards that are as they were.
func TestASortMakesATopicOfTwo(t *testing.T) {
	for _, projects := range [][]string{{"ledger", "orchard"}, {"harbor", "beacon"}, {"ledger", "ledger"}} {
		h := newHomes(t)
		s := h.store("state")
		a, b := h.add(s, projects[0], "one"), h.add(s, projects[1], "two")
		r := s.Read(Kind{Shared: projects[0] == "harbor"})
		sorted(t, s, Sorting{At: r.At, Kind: r.Kind, Cards: []Found{{Card: a.ID, Topic: "Gates"}, {Card: b.ID, Topic: "Gates"}}, About: map[string]string{"Gates": "What opens"}})
		topics := s.Topics()
		if len(topics) != 1 || topics[0].Name != "Gates" || topics[0].About != "What opens" {
			t.Fatalf("%v: the topics: %+v", projects, topics)
		}
		for _, id := range []string{a.ID, b.ID} {
			if c := must(t)(s.Get(id)); c.Topic != topics[0].ID {
				t.Errorf("%v: the card is in the topic %q", projects, c.Topic)
			}
		}
		sameAfterRestart(t, "the next core", s)
	}
}

// TestAStopWhileFilesMove: the first answer moves the cards of booster's own folder,
// and a stop after any write loses none and leaves none twice.
func TestAStopWhileFilesMove(t *testing.T) {
	for writes := range 14 {
		h := newHomes(t)
		h.err = errors.New("no answer")
		s := h.store("state")
		a, b := h.add(s, "ledger", "one"), h.add(s, "orchard", "two")
		for _, c := range []Card{a, b, h.add(s, "harbor", "three")} {
			must(t)(s.Shape(c.ID, Shape{TopicName: new("Gates")}))
		}
		if _, err := s.Merge([]string{a.ID, h.add(s, "ledger", "four").ID}, false, ""); err != nil {
			t.Fatal(err)
		}
		want := snapshot(s)
		h.err = nil
		stopped := New(s.disk.dir, h, nil)
		failAfter(stopped, writes)
		_ = stopped.Load()
		s = again(t, s)
		got := snapshot(s)
		for id, c := range got {
			c.Shared = false // harbor is shared, and nobody knew
			got[id] = c
		}
		when := fmt.Sprintf("stopped after %d writes", writes)
		sameCards(t, when, got, want)
		if files := filesIn(t, s.disk.own().Dir); len(files) != 0 {
			t.Errorf("%s: booster's own folder still has %v", when, files)
		}
		for id := range want {
			h.lies(when, nameOfCard(id), h.of(want[id].Project))
		}
	}
}

// TestAnyOrderOfChanges: whatever is done in whatever order, also by kalfa, the
// files say what the store says, each card has one file, and none has a word of
// another Project.
func TestAnyOrderOfChanges(t *testing.T) {
	t.Run("a random seed", func(t *testing.T) { anyOrderOfChanges(t, rand.Uint64()) })
	// A closed Plan whose one step would go to the other machines is put back.
	t.Run("put back", func(t *testing.T) { anyOrderOfChanges(t, 14012290876829436790) })
	// The next core starts with an empty topic and while kalfa does not answer.
	t.Run("an empty topic", func(t *testing.T) { anyOrderOfChanges(t, 6274017704572351548) })
	t.Run("an empty topic of several", func(t *testing.T) { anyOrderOfChanges(t, 10091526815573373928) })
	// A Project goes to the other machines, and a card of another one has words of it.
	t.Run("what a card has beside its file", func(t *testing.T) { anyOrderOfChanges(t, 13713431246935927023) })
}

func anyOrderOfChanges(t *testing.T, seed uint64) {
	r := rand.New(rand.NewPCG(seed, 1))
	h := newHomes(t)
	s := h.store("state")
	pick := func() Card {
		list := append(s.List(), s.Archive()...)
		return list[r.IntN(len(list))]
	}
	word := func(c Card) string { return fmt.Sprintf("words-of-%s %d", c.Project, r.IntN(9)) }
	name := func() string { return h.projects[r.IntN(len(h.projects))].name }
	count := map[string]int{}
	// asks lets a change be refused that needs the Operator's yes.
	asks := func(err error) error {
		if e := (*ShareError)(nil); errors.As(err, &e) {
			return nil
		}
		return err
	}
	ops := map[string]func() error{
		"add": func() error {
			p, o := name(), name()
			_, err := s.Add(Draft{Project: p, Text: "words-of-" + p, Context: "words-of-" + o, Of: o})
			return err
		},
		"edit": func() error { c := pick(); _, err := s.Edit(c.ID, Edit{Title: new(word(c))}); return err },
		"shape": func() error {
			c := pick()
			_, err := s.Shape(c.ID, Shape{Goal: new(word(c)), TopicName: new("Gates"), TopicAbout: new(word(c))})
			return err
		},
		"mark": func() error {
			c, o := pick(), pick()
			_, err := s.Shape(c.ID, Shape{Mark: &Mark{Kind: Duplicate, Of: o.ID, Reason: word(c) + word(o)}})
			return err
		},
		"merge": func() error { _, err := s.Merge([]string{pick().ID, pick().ID}, r.IntN(2) == 0, ""); return err },
		"split": func() error {
			_, err := s.Split(pick().ID, "")
			return asks(err)
		},
		"name": func() error { // a topic gets a name with a word of each Project that is in it
			topics := s.Topics()
			if len(topics) == 0 {
				return ErrNoTopic
			}
			id, name := topics[r.IntN(len(topics))].ID, "Gates"
			for _, c := range append(s.List(), s.Archive()...) {
				c.each(func(p *Card) {
					if p.Topic == id && !strings.Contains(name, word0(p.Project)) {
						name += " " + word0(p.Project)
					}
				})
			}
			_, err := s.EditTopic(Operator, id, &name, nil)
			return err
		},
		"topic": func() error {
			topics := s.Topics()
			if len(topics) == 0 {
				return ErrNoTopic
			}
			_, err := s.TopicToReady(topics[r.IntN(len(topics))].ID, "", "")
			return err
		},
		"ready": func() error { _, err := s.Place(pick().ID, Place{Column: new(Ready)}); return err },
		"order": func() error { _, err := s.Place(pick().ID, Place{Before: new(pick().ID)}); return err },
		"link": func() error {
			o := name()
			_, err := s.Link(pick().ID, Links{Task: &Task{Project: o, ID: "words-of-" + o}})
			return err
		},
		"close": func() error { _, err := s.Close(pick().ID, Closing{}); return err },
		"back":  func() error { _, err := s.PutBack(pick().ID, Back{}); return asks(err) },
		"delete": func() error {
			if r.IntN(3) > 0 {
				return ErrInvalid
			}
			return s.Delete(pick().ID)
		},
		"sort": func() error {
			read := s.Read(Kind{Shared: r.IntN(2) == 0, ByHand: r.IntN(2) == 0})
			_, err := s.Sort(Sorting{At: read.At, Kind: read.Kind})
			return err
		},
		"share": func() error {
			if r.IntN(20) > 0 {
				return ErrInvalid
			}
			h.syncAdd(name0(h, r), nil)
			return nil
		},
		"silent": func() error { h.err = errors.New("no answer"); return nil },
		"answer": func() error { h.err = nil; s.asked = asked{}; return nil },
	}
	names := []string{}
	for op := range ops {
		names = append(names, op)
	}
	slices.Sort(names)
	h.add(s, "ledger", "words-of-ledger")
	rounds := 400
	if testing.Short() {
		rounds = 100
	}
	for i := range rounds {
		if len(s.List())+len(s.Archive()) == 0 {
			h.add(s, "ledger", "words-of-ledger")
		}
		op := names[r.IntN(len(names))]
		if err := ops[op](); err == nil {
			count[op]++
		} else if !errors.Is(err, ErrInvalid) && !errors.Is(err, ErrClosed) && !errors.Is(err, ErrNoTopic) && !errors.Is(err, ErrYours) && !errors.Is(err, ErrNotFound) {
			t.Fatalf("seed %d, step %d, %s: %v", seed, i, op, err)
		}
		look(t, s)
		when := fmt.Sprintf("seed %d, step %d, after %s", seed, i, op)
		if found := foreign(h); len(found) > 0 {
			t.Fatalf("%s: %s", when, found[0])
		}
		once := map[string]string{}
		for path := range h.all() {
			if other := once[filepath.Base(path)]; other != "" {
				t.Fatalf("%s: one card lies in %s and in %s", when, other, path)
			}
			once[filepath.Base(path)] = path
		}
		if i%20 == 0 {
			sameAfterRestart(t, when, s)
		}
		if t.Failed() {
			t.Fatalf("seed %d", seed)
		}
	}
	for _, op := range names {
		if count[op] == 0 && !testing.Short() {
			t.Logf("no %s was done", op)
		}
	}
}

func word0(project string) string { return "words-of-" + project }

// name0 is a Project with a key that is not shared yet, or one that is already.
func name0(h *homes, r *rand.Rand) string {
	for _, p := range h.projects {
		if p.key != "" && !p.shared && r.IntN(2) == 0 {
			return p.name
		}
	}
	return "harbor"
}

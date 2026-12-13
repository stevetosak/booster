package cards

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// open is a store over the folder dir, as a core that starts has it.
func open(t *testing.T, dir string, onChange func()) *Store {
	t.Helper()
	s := New(dir, nil, onChange)
	if err := s.Load(); err != nil {
		t.Fatal(err)
	}
	return s
}

func newStore(t *testing.T) (*Store, *atomic.Int32) {
	t.Helper()
	var changes atomic.Int32
	s := open(t, t.TempDir(), func() { changes.Add(1) })
	changes.Store(0)
	return s, &changes
}

// putQuick writes as jsonfile.PutBytesDurable does, without its wait for the disk.
func putQuick(path string, b []byte) error {
	if _, err := os.Stat(filepath.Dir(path)); err != nil {
		return err
	}
	return errors.Join(os.WriteFile(path+".tmp", b, 0o600), os.Rename(path+".tmp", path))
}

// again is the store of the next core in the same folder, with the same clock.
func again(t *testing.T, s *Store) *Store {
	t.Helper()
	next := New(s.disk.dir, s.places, nil)
	next.now, next.disk.put = s.now, putQuick
	if err := next.Load(); err != nil {
		t.Fatal(err)
	}
	return next
}

func add(t *testing.T, s *Store, text string) Card {
	t.Helper()
	c, err := s.Add(Draft{Project: "harbor", Text: text})
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// must is the card of a call that has to work.
func must(t *testing.T) func(Card, error) Card {
	return func(c Card, err error) Card {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
}

func ids(list []Card) []string {
	out := []string{}
	for _, c := range list {
		out = append(out, c.ID)
	}
	return out
}

func later(s *Store, d time.Duration) { s.now = func() time.Time { return time.Now().Add(d) } }

func TestAddKeepsTheOperatorsWords(t *testing.T) {
	s, _ := newStore(t)
	c, err := s.Add(Draft{Project: "harbor", Title: " The  gate in\nthe mail ", Text: " say which gate\n", Context: "the Board"})
	if err != nil || c.Column != Inbox || c.Title != "The gate in the mail" || !slices.Equal(c.Yours, []Part{PartTitle}) ||
		len(c.Notes) != 1 || c.Notes[0].Text != "say which gate" || c.Notes[0].Context != "the Board" || c.Notes[0].Written.IsZero() {
		t.Errorf("Add = %+v, %v", c, err)
	}
	if c, err := s.Add(Draft{Project: "harbor", Title: "Only a title"}); err != nil || c.Notes[0].Text != "Only a title" {
		t.Errorf("Add with a title alone = %+v, %v", c, err)
	}
	if raw := add(t, s, "a raw note"); raw.Title != "" || len(raw.Yours) != 0 {
		t.Errorf("a raw card = %+v", raw)
	}
	for _, d := range []Draft{{Text: "no Project"}, {Project: "harbor", Text: " ", Title: "\n"}} {
		if _, err := s.Add(d); !errors.Is(err, ErrInvalid) {
			t.Errorf("Add(%+v) = %v", d, err)
		}
	}
}

// TestAnAgentShapesACard: an agent adds what the Operator did not give, and the
// Operator's words stay.
func TestAnAgentShapesACard(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	raw, other := add(t, s, "which gate?"), add(t, s, "the phone of the office")
	c := must(s.Shape(raw.ID, Shape{Title: new("The gate in the mail"), Goal: new(" Say it. "), DoneWhen: new("A test mail says it."), TopicName: new("The mail"), TopicAbout: new("the gate, the phone")}))
	topics := s.Topics()
	if c.Title != "The gate in the mail" || c.Goal != "Say it." || c.DoneWhen != "A test mail says it." || len(c.Yours) != 0 || c.Notes[0] != raw.Notes[0] ||
		len(topics) != 1 || c.Topic != topics[0].ID || topics[0].About != "the gate, the phone" || len(topics[0].Yours) != 0 {
		t.Errorf("Shape = %+v, topics %+v", c, topics)
	}
	if c := must(s.Shape(other.ID, Shape{TopicName: new("the MAIL")})); c.Topic != topics[0].ID || len(s.Topics()) != 1 {
		t.Errorf("a topic that exists, in another case: %+v, %+v", c, s.Topics())
	}
	if c := must(s.Shape(other.ID, Shape{TopicName: new(""), Later: new(true)})); c.Topic != "" || !c.Later {
		t.Errorf("out of the topic, into Later: %+v", c)
	}
	must(s.Place(other.ID, Place{Column: new(Ready)}))
	if c := must(s.Shape(other.ID, Shape{Title: new("The phone")})); c.Column != Ready || c.Title != "The phone" {
		t.Errorf("a card of Ready takes its shape: %+v", c)
	}
	if _, err := s.Shape(other.ID, Shape{Later: new(true)}); !errors.Is(err, ErrInvalid) {
		t.Errorf("an agent puts a card of Ready in Later: %v", err)
	}
	must(s.Close(raw.ID, Closing{}))
	if _, err := s.Shape(raw.ID, Shape{Title: new("x")}); !errors.Is(err, ErrClosed) {
		t.Errorf("Shape of a closed card = %v", err)
	}
}

// TestWhatTheOperatorGaveIsTheirs: no agent changes it, and a refused change
// changes nothing else either.
func TestWhatTheOperatorGaveIsTheirs(t *testing.T) {
	s, changes := newStore(t)
	must := must(t)
	mine, err := s.AddTopic(Operator, "", "Berths", "")
	if err != nil {
		t.Fatal(err)
	}
	c := add(t, s, "an idea")
	must(s.Shape(c.ID, Shape{Title: new("The agent's"), Goal: new("The agent's goal"), DoneWhen: new("The agent's line")}))
	must(s.Edit(c.ID, Edit{Title: new("Mine"), Goal: new("My goal"), DoneWhen: new("The agent's line")}))
	want := must(s.Place(c.ID, Place{Topic: &mine.ID}))
	if !slices.Equal(want.Yours, []Part{PartTitle, PartGoal, PartPlace}) {
		t.Fatalf("yours = %v; a Done when that the Operator left as it was stays the agent's", want.Yours)
	}
	before := changes.Load()
	for name, sh := range map[string]Shape{
		"title":         {DoneWhen: new("new"), Title: new("The agent's")},
		"no title":      {Title: new("")},
		"goal":          {DoneWhen: new("new"), Goal: new("x")},
		"another topic": {DoneWhen: new("new"), TopicName: new("Elsewhere")},
		"no topic":      {TopicName: new("")},
		"later":         {Later: new(true)},
	} {
		if _, err := s.Shape(c.ID, sh); !errors.Is(err, ErrYours) {
			t.Errorf("an agent's change of the %s = %v, want ErrYours", name, err)
		}
	}
	if got, _ := s.Get(c.ID); got.DoneWhen != want.DoneWhen || got.Title != "Mine" || got.Goal != "My goal" || got.Topic != mine.ID || got.Later || len(s.Topics()) != 1 || changes.Load() != before {
		t.Errorf("after the refusals: %+v, topics %+v", got, s.Topics())
	}
	if _, err := s.EditTopic(Agent, mine.ID, new("Renamed"), nil); !errors.Is(err, ErrYours) {
		t.Errorf("an agent renames the Operator's topic: %v", err)
	}
	if got := must(s.Shape(c.ID, Shape{Title: new("Mine"), TopicName: new("berths"), DoneWhen: new("new")})); got.DoneWhen != "new" {
		t.Errorf("what says the same is no change: %+v", got)
	}
	must(s.Edit(c.ID, Edit{Title: new("")}))
	if got := must(s.Shape(c.ID, Shape{Title: new("The agent's")})); got.Title != "The agent's" {
		t.Errorf("a title that the Operator emptied is free again: %+v", got)
	}
	theirs, err := s.AddTopic(Agent, "", "Mail", "")
	if err != nil {
		t.Fatal(err)
	}
	if got, err := s.EditTopic(Agent, theirs.ID, new("The mail"), new("the gate")); err != nil || got.Name != "The mail" || got.About != "the gate" {
		t.Errorf("an agent renames its own topic: %+v, %v", got, err)
	}
	if got, err := s.EditTopic(Operator, theirs.ID, new("Letters"), nil); err != nil || !slices.Equal(got.Yours, []Part{PartName}) {
		t.Errorf("the Operator renames it: %+v, %v", got, err)
	}
}

// TestPlace: the Operator moves a card between Inbox and Ready and orders
// Ready; no call sets the columns that follow from the work.
func TestPlace(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	a, b, c := add(t, s, "a"), add(t, s, "b"), add(t, s, "c")
	ready := func() []string {
		return ids(slices.DeleteFunc(s.List(), func(c Card) bool { return c.Column != Ready }))
	}
	must(s.Shape(a.ID, Shape{Later: new(true)}))
	for _, id := range []string{a.ID, b.ID, c.ID} {
		if got := must(s.Place(id, Place{Column: new(Ready)})); got.Approved == nil || got.Later || slices.Contains(got.Yours, PartPlace) {
			t.Errorf("to Ready: %+v", got)
		}
	}
	must(s.Place(c.ID, Place{Before: &a.ID}))
	if want := []string{c.ID, a.ID, b.ID}; !slices.Equal(ready(), want) {
		t.Errorf("Ready = %v, want %v", ready(), want)
	}
	must(s.Place(c.ID, Place{Before: new("")}))
	must(s.Place(a.ID, Place{Column: new(Ready)})) // it is there already
	if want := []string{a.ID, b.ID, c.ID}; !slices.Equal(ready(), want) || !slices.Equal(ids(again(t, s).List()), want) {
		t.Errorf("Ready = %v, want %v, also after a restart", ready(), want)
	}
	if got := must(s.Place(b.ID, Place{Column: new(Inbox)})); got.Approved != nil || got.Column != Inbox {
		t.Errorf("back to Inbox: %+v", got)
	}
	raw := add(t, s, "another one of Inbox")
	for name, p := range map[string]Place{
		"in work": {Column: new(Column("work"))}, "for you": {Column: new(Column("you"))}, "done": {Column: new(Done)},
		"before one of Inbox": {Column: new(Ready), Before: &raw.ID}, "before itself": {Column: new(Ready), Before: &b.ID}, "an order in Inbox": {Before: &a.ID},
	} {
		if _, err := s.Place(b.ID, p); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: Place = %v, want ErrInvalid", name, err)
		}
	}
	if _, err := s.Place(b.ID, Place{Topic: new("nope")}); !errors.Is(err, ErrNoTopic) {
		t.Errorf("a topic that is gone: %v", err)
	}
	topic, _ := s.AddTopic(Operator, "", "Berths", "")
	must(s.Place(b.ID, Place{Topic: &topic.ID}))
	if got := must(s.Place(b.ID, Place{Later: new(true)})); !got.Later || got.Topic != topic.ID {
		t.Errorf("a card in Later remembers its topic: %+v", got)
	}
	if got := must(s.Place(b.ID, Place{Topic: &topic.ID})); got.Later {
		t.Errorf("a card that goes to a topic leaves Later: %+v", got)
	}
}

// TestAMarkWaitsForTheOperator: an agent says that a card is a duplicate or
// built; the Operator confirms it by closing the card, or refuses it for good.
func TestAMarkWaitsForTheOperator(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	first, twin, built := add(t, s, "night mode"), add(t, s, "a dark page at night"), add(t, s, "the tide")
	for name, m := range map[string]Mark{
		"no reason": {Kind: Duplicate, Of: first.ID}, "itself": {Kind: Duplicate, Of: twin.ID, Reason: "r"}, "no proof": {Kind: Built, Reason: "r"},
		"built of a card": {Kind: Built, Of: first.ID, Reason: "r", Proof: "p"}, "another kind": {Kind: ByHand, Reason: "r", Proof: "p"},
	} {
		if _, err := s.Shape(twin.ID, Shape{Mark: &m}); !errors.Is(err, ErrInvalid) {
			t.Errorf("a mark with %s = %v, want ErrInvalid", name, err)
		}
	}
	if _, err := s.Shape(twin.ID, Shape{Mark: &Mark{Kind: Duplicate, Of: "nope", Reason: "r"}}); !errors.Is(err, ErrNotFound) {
		t.Errorf("a duplicate of no card = %v", err)
	}
	must(s.Shape(twin.ID, Shape{Mark: &Mark{Kind: Duplicate, Of: first.ID, Reason: "the same wish"}}))
	if got := must(s.Shape(built.ID, Shape{Mark: &Mark{Kind: Built, Reason: "it stands beside each berth", Proof: "PR #48"}})); got.Column != Inbox {
		t.Errorf("a marked card stays where it is: %+v", got)
	}
	if _, err := s.Place(twin.ID, Place{Column: new(Ready)}); !errors.Is(err, ErrInvalid) {
		t.Errorf("a marked card to Ready = %v", err)
	}
	if _, err := s.Close(built.ID, Closing{How: Duplicate}); !errors.Is(err, ErrInvalid) {
		t.Errorf("a built card closed as a duplicate = %v", err)
	}
	// What is confirmed tells nothing of what was done lately.
	if got := must(s.Close(built.ID, Closing{How: Built})); got.Archived == nil || got.Mark == nil || got.Closed.How != Built {
		t.Errorf("a confirmed card goes straight to the archive: %+v", got)
	}
	if got := must(s.PutBack(built.ID, Back{Mark: true})); got.Mark == nil || got.Column != Inbox || got.Archived != nil || slices.Contains(got.Yours, PartMark) {
		t.Errorf("a confirmed card whose close is undone: %+v", got)
	}
	must(s.Close(built.ID, Closing{How: Built}))
	if got := must(s.PutBack(built.ID, Back{})); got.Mark != nil || got.Column != Inbox || got.Archived != nil {
		t.Errorf("a confirmed card that is put back: %+v", got)
	}
	if got := must(s.RefuseMark(twin.ID)); got.Mark != nil {
		t.Errorf("RefuseMark = %+v", got)
	}
	for _, id := range []string{twin.ID, built.ID} {
		if _, err := s.Shape(id, Shape{Mark: &Mark{Kind: Built, Reason: "r", Proof: "p"}}); !errors.Is(err, ErrYours) {
			t.Errorf("a second mark after a refusal = %v", err)
		}
	}
	third := add(t, s, "dark colours")
	must(s.Shape(third.ID, Shape{Mark: &Mark{Kind: Duplicate, Of: first.ID, Reason: "the same wish"}}))
	if err := s.Delete(first.ID); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.Get(third.ID); got.Mark != nil {
		t.Errorf("the duplicate of a deleted card stands on its own: %+v", got)
	}
}

func TestCloseAndPutBack(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	c := add(t, s, "an idea")
	must(s.Place(c.ID, Place{Column: new(Ready)}))
	for _, how := range []How{Sent, "x", Duplicate, Accepted} {
		if _, err := s.Close(c.ID, Closing{How: how}); !errors.Is(err, ErrInvalid) {
			t.Errorf("Close as %q = %v", how, err)
		}
	}
	if _, err := s.PutBack(c.ID, Back{}); !errors.Is(err, ErrInvalid) {
		t.Errorf("PutBack of an open card = %v", err)
	}
	must(s.Link(c.ID, Links{Task: &Task{ID: "feat-gate"}}))
	got := must(s.Accept(c.ID, Result{Verdict: "holds", Proof: "merged", Done: "the gate"}))
	if got.Column != Done || got.Closed.How != Accepted || got.Closed.Result != "merged" || got.Closed.Verdict != "holds" || got.Closed.Done != "the gate" || got.Closed.At.IsZero() || got.Archived != nil {
		t.Errorf("Accept = %+v", got)
	}
	if _, err := s.Close(c.ID, Closing{}); !errors.Is(err, ErrClosed) {
		t.Errorf("a second Close = %v", err)
	}
	if _, err := s.Edit(c.ID, Edit{Text: new("x")}); !errors.Is(err, ErrClosed) {
		t.Errorf("Edit of a closed card = %v", err)
	}
	if got := must(s.PutBack(c.ID, Back{})); got.Column != Inbox || got.Closed != nil || got.Approved != nil || got.Task == nil {
		t.Errorf("PutBack = %+v: it needs a new yes, and keeps its links", got)
	}
}

// TestSendBackStaysUntilTheCardIsClosed: the words are on the card, also after a
// restart, and no closed card has them.
func TestSendBackStaysUntilTheCardIsClosed(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	c := add(t, s, "an idea")
	of, to := Task{Project: "harbor", ID: "feat-gate"}, Session{ID: "s1", Title: "The gate"}
	must(s.Link(c.ID, Links{Task: &of}))
	must(s.SendBack(c.ID, "it still squeaks", to, of))
	s = again(t, s)
	if got := must(s.Get(c.ID)); got.SentBack == nil || got.SentBack.Words != "it still squeaks" || got.SentBack.Session != to || got.SentBack.Task != of || got.SentBack.At.IsZero() || got.Column != Inbox {
		t.Errorf("SendBack = %+v", got)
	}
	if got := s.Linked("Harbor"); !slices.Equal(got, []string{"feat-gate"}) {
		t.Errorf("Linked = %q", got)
	}
	if got := must(s.Accept(c.ID, Result{Verdict: "holds"})); got.SentBack != nil {
		t.Errorf("an accepted card = %+v", got)
	}
	if _, err := s.SendBack(c.ID, "more", to, of); !errors.Is(err, ErrClosed) {
		t.Errorf("SendBack of a closed card = %v", err)
	}
	if got := s.Linked("harbor"); len(got) != 0 {
		t.Errorf("Linked with the card closed = %q", got)
	}
}

func TestLink(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	c := add(t, s, "an idea")
	must(s.Close(c.ID, Closing{}))
	got := must(s.Link(c.ID, Links{Task: &Task{ID: "feat-gate"}, PullRequest: new("https://github.com/harbor/app/pull/4")}))
	if got.Task == nil || *got.Task != (Task{Project: "harbor", ID: "feat-gate"}) || got.PullRequest == "" {
		t.Errorf("Link = %+v", got)
	}
	for _, bad := range []string{"#4", "javascript:alert(1)", "file:///etc/passwd", "https://"} {
		if _, err := s.Link(c.ID, Links{PullRequest: &bad}); !errors.Is(err, ErrInvalid) {
			t.Errorf("Link to %q = %v", bad, err)
		}
	}
	if got := must(s.Link(c.ID, Links{Task: &Task{}, PullRequest: new("")})); got.Task != nil || got.PullRequest != "" {
		t.Errorf("links taken away: %+v", got)
	}
}

func TestTopics(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	topic, err := s.AddTopic(Operator, "", " The  mail ", "the gate")
	if err != nil || topic.Name != "The mail" || !slices.Equal(topic.Yours, []Part{PartName, PartAbout}) {
		t.Fatalf("AddTopic = %+v, %v", topic, err)
	}
	for _, name := range []string{"", "the mail"} {
		if _, err := s.AddTopic(Operator, "", name, ""); !errors.Is(err, ErrInvalid) {
			t.Errorf("AddTopic(%q) = %v", name, err)
		}
	}
	on, gone := add(t, s, "on the Board"), add(t, s, "in the archive")
	must(s.Place(on.ID, Place{Topic: &topic.ID}))
	must(s.Place(gone.ID, Place{Topic: &topic.ID}))
	must(s.Close(gone.ID, Closing{}))
	later(s, inDone+time.Hour)
	if err := s.DeleteTopic(topic.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.EditTopic(Operator, topic.ID, new("x"), nil); !errors.Is(err, ErrNoTopic) {
		t.Errorf("EditTopic of a deleted one = %v", err)
	}
	next := again(t, s)
	for _, id := range []string{on.ID, gone.ID} {
		if c, err := next.Get(id); err != nil || c.Topic != "" {
			t.Errorf("a card of the deleted topic: %+v, %v", c, err)
		}
	}
}

// TestTheListsOrder: the newest note first in Inbox, the last closed first in
// Done.
func TestTheListsOrder(t *testing.T) {
	s, _ := newStore(t)
	must := must(t)
	var list []Card
	for i, text := range []string{"one", "two", "three", "four", "five"} {
		later(s, time.Duration(i)*time.Minute)
		list = append(list, add(t, s, text))
	}
	for i, at := range []int{3, 0} {
		later(s, time.Duration(10+i)*time.Minute)
		must(s.Close(list[at].ID, Closing{}))
	}
	must(s.Place(list[1].ID, Place{Column: new(Ready)}))
	if want := []string{list[4].ID, list[2].ID, list[1].ID, list[0].ID, list[3].ID}; !slices.Equal(ids(s.List()), want) {
		t.Errorf("List = %v, want %v", ids(s.List()), want)
	}
}

// TestAFaultSaysNoPrivateText: no error of the store has a card's words.
func TestAFaultSaysNoPrivateText(t *testing.T) {
	s, _ := newStore(t)
	const secret = "quicksilver"
	c, _ := s.Add(Draft{Project: "harbor", Title: secret, Text: secret})
	topic, _ := s.AddTopic(Operator, "", secret, secret)
	_, _ = s.Place(c.ID, Place{Topic: &topic.ID})
	_, title := s.Shape(c.ID, Shape{Title: new("x")})
	_, place := s.Shape(c.ID, Shape{TopicName: new("")})
	_, name := s.AddTopic(Agent, "", strings.ToUpper(secret), "")
	_, closed := s.Close(c.ID, Closing{How: Built})
	for _, err := range []error{title, place, name, closed} {
		if err == nil || strings.Contains(strings.ToLower(err.Error()), secret) {
			t.Errorf("the fault is %v", err)
		}
	}
}

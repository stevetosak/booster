package core

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/session"
)

// shows says that a card of Ready shows that state.
func shows(state cardwork.StartState) func(cardwork.Card) bool {
	return func(c cardwork.Card) bool { return c.Start != nil && c.Start.State == state }
}

func toReady(t *testing.T, p Paths, id string) {
	t.Helper()
	if code := callAsWindow(t, p, "POST", "/api/cards/"+id+"/place", map[string]string{"column": "ready"}, nil); code != http.StatusOK {
		t.Fatalf("to Ready: %d", code)
	}
}

func mainSession(t *testing.T, p Paths) session.Info {
	t.Helper()
	list, err := NewClient(p).List()
	if err != nil {
		t.Fatal(err)
	}
	i := slices.IndexFunc(list, func(s session.Info) bool { return s.KalfaRole == kalfa.RoleMain })
	if i < 0 {
		t.Fatal("no main session lives")
	}
	return list[i]
}

// TestACardFromReadyToItsTask: the move alone starts the main session of the
// Project's Agent and puts the card in its line; what an agent and the window do
// next goes over the routes.
func TestACardFromReadyToItsTask(t *testing.T) {
	p, _, _ := workCore(t)
	c := NewClient(p)
	first := addCard(t, p, addCardRequest{Project: "app", Title: "The gate"})
	second := addCard(t, p, addCardRequest{Project: "app", Title: "The lock"})
	toReady(t, p, first.ID)
	waitCard(t, p, first.ID, "in the line", shows(cardwork.StartQueued))
	toReady(t, p, second.ID)
	waitCard(t, p, second.ID, "after it", func(c cardwork.Card) bool { return shows(cardwork.StartLine)(c) && c.Start.Before == 1 })
	main := mainSession(t, p)
	if main.Waiting == nil || main.Waiting.Count != 1 || !strings.HasPrefix(main.Waiting.First, "Start the work of a card") || strings.Contains(main.Waiting.First, "gate") {
		t.Errorf("what the window shows of the line: %+v", main.Waiting)
	}
	give := func(id string) int { return callAsWindow(t, p, "POST", "/api/cards/"+id+"/give", nil, nil) }
	if one, two := give(first.ID), give(second.ID); one != http.StatusConflict || two != http.StatusConflict {
		t.Errorf("given again on its way: %d and %d, want 409", one, two)
	}

	report := func(event agentstate.Event) {
		t.Helper()
		if err := c.Report(context.Background(), main.ID, agentstate.Report{Event: event}); err != nil {
			t.Fatal(err)
		}
	}
	report(agentstate.Started)
	waitCard(t, p, first.ID, "the agent has it", func(c cardwork.Card) bool { return shows(cardwork.StartGiven)(c) && c.Start.Session.ID == main.ID })
	waitCard(t, p, second.ID, "its turn", shows(cardwork.StartQueued))

	// Back to Inbox: it leaves the line.
	if code := callAsWindow(t, p, "POST", "/api/cards/"+second.ID+"/place", map[string]string{"column": "inbox"}, nil); code != http.StatusOK {
		t.Fatalf("back to Inbox: %d", code)
	}
	for mainSession(t, p).Waiting != nil { // the look is a moment later
		waitCard(t, p, second.ID, "in Inbox", stands(cards.Inbox))
	}

	toReady(t, p, second.ID)
	if got, err := c.WaitCard(first.ID, second.ID, "the same files"); err != nil || got.Start.State != cardwork.StartWaits || got.Start.ForName != "The lock" {
		t.Errorf("wait: %+v, %v", got.Start, err)
	}
	if code := call(t, p, "POST", "/api/cards/"+second.ID+"/wait", waitRequest{For: first.ID, Reason: "r"}, nil); code != http.StatusBadRequest {
		t.Errorf("a ring: %d, want 400", code)
	}
	if got, err := c.WaitCard(first.ID, "", ""); err != nil || got.Start.State != cardwork.StartGiven {
		t.Errorf("no wait any more: %+v, %v", got.Start, err)
	}
	if code := give(first.ID); code != http.StatusOK {
		t.Errorf("given again: %d", code)
	}
	theTasks(t, p, kalfa.StatusOpen, main.ID)
	if got, err := c.LinkCard(first.ID, cards.Links{Task: &cards.Task{ID: "feat-gate"}}); err != nil || got.Start != nil {
		t.Errorf("link: %+v, %v", got.Start, err)
	}
	if code := give(first.ID); code != http.StatusConflict {
		t.Errorf("given again in work: %d, want 409", code)
	}
}

// TestMergeAndTopicOverHTTP: what the window calls and gets, and that an agent
// gets none of it.
func TestMergeAndTopicOverHTTP(t *testing.T) {
	p, _, _ := notesCore(t)
	a := addCard(t, p, addCardRequest{Project: "app", Text: "one"})
	b := addCard(t, p, addCardRequest{Project: "app", Text: "two"})
	merge := mergeRequest{Cards: []string{a.ID, b.ID}, Plan: true}
	var m cardwork.Card
	if code := callAsWindow(t, p, "POST", "/api/cards/merge", merge, &m); code != http.StatusOK || m.Column != cards.Inbox || len(m.Notes) != 2 || !m.IsPlan() {
		t.Fatalf("merge: %d, %+v", code, m)
	}
	if got, err := NewClient(p).Card(a.ID); err != nil || got.In != m.ID {
		t.Errorf("a part: %+v, %v", got, err)
	}
	if code := callAsWindow(t, p, "POST", "/api/cards/"+a.ID+"/place", map[string]string{"column": "ready"}, nil); code != http.StatusConflict {
		t.Errorf("a part to Ready: %d, want 409", code)
	}
	var parts []cardwork.Card
	if code := callAsWindow(t, p, "POST", "/api/cards/"+m.ID+"/split", nil, &parts); code != http.StatusOK || len(parts) != 2 || parts[0].ID != a.ID {
		t.Errorf("split: %d, %+v", code, parts)
	}
	for _, card := range []cards.Card{a, b} {
		if _, err := NewClient(p).ShapeCard(card.ID, cards.Shape{TopicName: new("Gates")}); err != nil {
			t.Fatal(err)
		}
	}
	var topics []cards.Topic
	call(t, p, "GET", "/api/topics", nil, &topics)
	var plan cardwork.Card
	ready := "/api/topics/" + topics[0].ID + "/ready"
	if code := callAsWindow(t, p, "POST", ready, map[string]string{}, &plan); code != http.StatusOK || plan.Column != cards.Ready || plan.Start == nil || plan.Title != "Gates" || len(plan.Joined.Cards) != 2 {
		t.Fatalf("a topic to Ready: %d, %+v", code, plan)
	}
	for path, in := range map[string]any{"/api/cards/merge": merge, "/api/cards/" + plan.ID + "/split": nil, "/api/cards/" + plan.ID + "/give": nil, ready: map[string]string{}} {
		if code := call(t, p, "POST", path, in, nil); code != http.StatusForbidden {
			t.Errorf("%s as an agent: %d, want 403", path, code)
		}
	}
	if code := callAsWindow(t, p, "POST", "/api/cards/"+plan.ID+"/place", map[string]string{"column": "inbox"}, &plan); code != http.StatusOK || plan.Column != cards.Inbox {
		t.Errorf("back to Inbox: %d, %+v", code, plan)
	}
	var list []cardwork.Card
	if call(t, p, "GET", "/api/cards", nil, &list); len(list) != 2 {
		t.Errorf("the Board has %d cards, want the two of the topic", len(list))
	}
}

package core

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/cards"
)

func addCard(t *testing.T, p Paths, req addCardRequest) cards.Card {
	t.Helper()
	var c cards.Card
	if code := callAsWindow(t, p, "POST", "/api/cards", req, &c); code != http.StatusOK {
		t.Fatalf("add a card: %d", code)
	}
	return c
}

// TestACardFromInboxToTheArchive: the window's way of one card through every
// route, and what each wrong request gets.
func TestACardFromInboxToTheArchive(t *testing.T) {
	p, _, _ := notesCore(t)
	c := addCard(t, p, addCardRequest{Project: "APP", Title: "The gate", Text: "which gate?", Context: "the Board"})
	if c.Project != "app" || c.Column != cards.Inbox || c.Title != "The gate" || c.Notes[0].Context != "the Board" {
		t.Fatalf("the card: %+v (the Project takes its registered name)", c)
	}
	path := "/api/cards/" + c.ID
	window := func(method, path string, in any, want int) (out cards.Card) {
		t.Helper()
		if code := callAsWindow(t, p, method, path, in, &out); code != want {
			t.Errorf("%s %s %+v: %d, want %d", method, path, in, code, want)
		}
		return out
	}
	window("POST", "/api/cards", addCardRequest{Project: "nope", Text: "x"}, http.StatusNotFound)
	window("POST", "/api/cards", addCardRequest{Project: "app"}, http.StatusBadRequest)
	window("PUT", path, map[string]string{"project": "nope"}, http.StatusNotFound)
	window("PUT", path, map[string]string{"text": ""}, http.StatusBadRequest)
	if got := window("PUT", path, map[string]string{"project": "APP", "goal": "Say it"}, http.StatusOK); got.Project != "app" || got.Goal != "Say it" || got.Title != "The gate" {
		t.Errorf("edit: %+v", got)
	}

	var topic cards.Topic
	if code := callAsWindow(t, p, "POST", "/api/topics", map[string]string{"name": "Mail"}, &topic); code != http.StatusOK || len(topic.Yours) != 1 {
		t.Fatalf("add a topic: %d, %+v", code, topic)
	}
	if code := callAsWindow(t, p, "PUT", "/api/topics/"+topic.ID, map[string]string{"about": "the gate"}, &topic); code != http.StatusOK || topic.Name != "Mail" || topic.About != "the gate" {
		t.Errorf("change a topic: %d, %+v", code, topic)
	}
	for _, column := range []string{"work", "you", "done"} {
		window("POST", path+"/place", map[string]string{"column": column}, http.StatusBadRequest)
	}
	window("POST", path+"/place", map[string]string{"topic": "nope"}, http.StatusNotFound)
	if got := window("POST", path+"/place", map[string]string{"topic": topic.ID, "column": "ready"}, http.StatusOK); got.Column != cards.Ready || got.Topic != topic.ID || got.Approved == nil {
		t.Errorf("place: %+v", got)
	}

	if got := window("POST", path+"/close", map[string]string{"result": "merged"}, http.StatusOK); got.Column != cards.Done || got.Closed.How != cards.ByHand || got.Closed.Result != "merged" {
		t.Errorf("close: %+v", got)
	}
	window("POST", path+"/close", map[string]string{}, http.StatusConflict)
	window("PUT", path, map[string]string{"goal": "x"}, http.StatusConflict)
	window("POST", path+"/back", nil, http.StatusOK)

	if code := call(t, p, "POST", path+"/shape", map[string]any{"mark": map[string]string{"kind": "built", "reason": "it does", "proof": "PR #4"}}, nil); code != http.StatusOK {
		t.Fatalf("an agent marks the card: %d", code)
	}
	if got := window("DELETE", path+"/mark", nil, http.StatusOK); got.Mark != nil {
		t.Errorf("refuse the mark: %+v", got)
	}
	twin := addCard(t, p, addCardRequest{Project: "app", Text: "the gate, again"})
	if code := call(t, p, "POST", "/api/cards/"+twin.ID+"/shape", map[string]any{"mark": map[string]string{"kind": "duplicate", "of": c.ID, "reason": "the same"}}, nil); code != http.StatusOK {
		t.Fatalf("an agent marks the twin: %d", code)
	}
	window("POST", "/api/cards/"+twin.ID+"/close", map[string]string{"how": "duplicate"}, http.StatusOK)
	var board, archive []cards.Card
	callAsWindow(t, p, "GET", "/api/cards", nil, &board)
	callAsWindow(t, p, "GET", "/api/cards/archive", nil, &archive)
	if len(board) != 1 || board[0].ID != c.ID || len(archive) != 1 || archive[0].ID != twin.ID || archive[0].Archived == nil {
		t.Errorf("the Board %+v, the archive %+v", board, archive)
	}
	if got := window("GET", "/api/cards/"+twin.ID, nil, http.StatusOK); got.ID != twin.ID {
		t.Errorf("one of the archive: %+v", got)
	}
	window("DELETE", "/api/cards/"+twin.ID, nil, http.StatusOK)
	window("DELETE", "/api/cards/"+twin.ID, nil, http.StatusNotFound)
	window("DELETE", "/api/topics/"+topic.ID, nil, http.StatusOK)
	if got := window("GET", path, nil, http.StatusOK); got.Topic != "" {
		t.Errorf("a card of a deleted topic: %+v", got)
	}
}

// TestWhatAnAgentMayDo: on the Unix socket, which agents reach, a card is read,
// shaped and linked. What is the Operator's is refused there by the core, also
// for a program that does not use booster card.
func TestWhatAnAgentMayDo(t *testing.T) {
	p, _, _ := notesCore(t)
	c := addCard(t, p, addCardRequest{Project: "app", Title: "Mine", Text: "the Operator's words"})
	raw := addCard(t, p, addCardRequest{Project: "app", Text: "a raw note"})
	path := "/api/cards/" + c.ID
	var topic cards.Topic
	callAsWindow(t, p, "POST", "/api/topics", map[string]string{"name": "Mail"}, &topic)
	callAsWindow(t, p, "POST", path+"/place", map[string]string{"topic": topic.ID}, nil)
	var before, after []cards.Card
	call(t, p, "GET", "/api/cards", nil, &before)

	for _, r := range []struct {
		method, path string
		in           any
	}{
		{"POST", "/api/cards", addCardRequest{Project: "app", Text: "x"}},
		{"PUT", path, map[string]string{"text": "other words"}},
		{"POST", path + "/place", map[string]string{"column": "ready"}},
		{"POST", path + "/close", map[string]string{}},
		{"POST", path + "/back", nil},
		{"DELETE", path, nil},
		{"DELETE", path + "/mark", nil},
		{"DELETE", "/api/topics/" + topic.ID, nil},
		{"PUT", "/api/topics/" + topic.ID, map[string]string{"name": "Letters"}},
		{"POST", path + "/shape", map[string]string{"title": "The agent's"}},
		{"POST", path + "/shape", map[string]string{"topicName": "Another"}},
		{"POST", path + "/shape", map[string]bool{"later": true}},
		{"POST", "/api/notes", noteRequest{Project: "app", Text: "x"}},
		{"PUT", "/api/notes/" + c.ID, noteRequest{Project: "app", Text: "other words"}},
		{"DELETE", "/api/notes/" + c.ID, nil},
		{"PUT", "/api/notes/" + c.ID + "/done", nil},
		{"DELETE", "/api/notes/" + c.ID + "/done", nil},
		{"POST", "/api/notes/send", sendNotesRequest{Notes: []string{c.ID}}},
		{"POST", "/api/notes/start", startNotesRequest{Notes: []string{c.ID}}},
	} {
		if code := call(t, p, r.method, r.path, r.in, nil); code != http.StatusForbidden {
			t.Errorf("%s %s as an agent: %d, want 403", r.method, r.path, code)
		}
	}
	call(t, p, "GET", "/api/cards", nil, &after)
	if b, a := jsonOf(before), jsonOf(after); b != a {
		t.Errorf("the cards before %s\nand after %s", b, a)
	}

	client := NewClient(p)
	title, task := "The raw note, shaped", &cards.Task{Project: "APP", ID: "feat-gate"}
	if got, err := client.ShapeCard(raw.ID, cards.Shape{Title: &title}); err != nil || got.Title != title || got.Notes[0] != raw.Notes[0] {
		t.Errorf("ShapeCard = %+v, %v", got, err)
	}
	if got, err := client.LinkCard(c.ID, cards.Links{Task: task}); err != nil || got.Task == nil || got.Task.Project != "app" {
		t.Errorf("LinkCard = %+v, %v", got, err)
	}
	if _, err := client.LinkCard(c.ID, cards.Links{Task: &cards.Task{Project: "nope", ID: "x"}}); err == nil {
		t.Error("a link to a Task of no Project: no error")
	}
	if got, err := client.Card(raw.ID); err != nil || got.Title != title {
		t.Errorf("Card = %+v, %v", got, err)
	}
	if list, err := client.Cards(); err != nil || len(list) != 2 {
		t.Errorf("Cards = %+v, %v", list, err)
	}
	if list, err := client.ArchivedCards(); err != nil || list == nil || len(list) != 0 {
		t.Errorf("ArchivedCards = %+v, %v", list, err)
	}
	if list, err := client.Topics(); err != nil || len(list) != 1 || list[0].ID != topic.ID {
		t.Errorf("Topics = %+v, %v", list, err)
	}
}

func jsonOf(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// TestCardsArePrivate: over TCP only the window's token reads them, no answer
// is to be stored, also not a refusal, and the log has no word of one.
func TestCardsArePrivate(t *testing.T) {
	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	p, srv, _ := notesCore(t)
	c := addCard(t, p, addCardRequest{Project: "app", Title: "quicksilver", Text: "quicksilver"})
	info, err := ReadInfo(p)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range []struct{ method, path, body string }{
		{"GET", "/api/cards", ""}, {"GET", "/api/cards/archive", ""}, {"GET", "/api/topics", ""}, {"GET", "/api/notes", ""},
		{"GET", "/api/cards/" + c.ID, ""}, {"GET", "/api/cards/nope", ""}, {"PUT", "/api/cards/" + c.ID, `{"goal":"quicksilver"}`},
		{"POST", "/api/cards/" + c.ID + "/shape", `{"goal":"other"}`}, {"PUT", "/api/cards/" + c.ID, `{"goal":quicksilver`},
	} {
		for _, token := range []string{"", "Bearer " + info.Token} {
			req, _ := http.NewRequest(r.method, "http://"+info.Addr+r.path, strings.NewReader(r.body))
			req.Header.Set("Authorization", token)
			res, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			_ = res.Body.Close()
			if token == "" && res.StatusCode != http.StatusForbidden || token != "" && res.Header.Get("Cache-Control") != "no-store" {
				t.Errorf("%s %s with the token %q: %d, Cache-Control %q", r.method, r.path, token, res.StatusCode, res.Header.Get("Cache-Control"))
			}
		}
	}
	srv.Stop() // the log is the test's own again
	if strings.Contains(logged.String(), "quicksilver") {
		t.Errorf("the log:\n%s", logged.String())
	}
}

// TestAWindowHearsOfTheCards: a change comes with the next feed message.
func TestAWindowHearsOfTheCards(t *testing.T) {
	p, _, _ := notesCore(t)
	info, err := ReadInfo(p)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws://"+info.Addr+"/api/events?token="+info.Token, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	conn.SetReadLimit(1 << 20)
	c := addCard(t, p, addCardRequest{Project: "app", Text: "an idea"})
	name := "Mail"
	if _, err := NewClient(p).ShapeCard(c.ID, cards.Shape{TopicName: &name}); err != nil {
		t.Fatal(err)
	}
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatalf("no feed message has the card in its topic: %v", err)
		}
		var m struct {
			Type   string        `json:"type"`
			Cards  []cards.Card  `json:"cards"`
			Topics []cards.Topic `json:"topics"`
		}
		if json.Unmarshal(data, &m) == nil && m.Type == "feed" && len(m.Cards) == 1 && len(m.Topics) == 1 && m.Cards[0].Topic == m.Topics[0].ID {
			return
		}
	}
}

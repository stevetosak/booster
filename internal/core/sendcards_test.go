package core

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/session"
)

// call makes one request over the core's Unix socket and decodes a reply that is
// JSON into out.
func call(t *testing.T, p Paths, method, path string, in, out any) int {
	t.Helper()
	var body io.Reader
	if in != nil {
		b, _ := json.Marshal(in)
		body = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, "http://core"+path, body)
	resp, err := NewClient(p).http.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return answer(t, resp, out)
}

// callAsWindow makes one request as the window does, over TCP with the core's
// token, and decodes a reply that is JSON into out.
func callAsWindow(t *testing.T, p Paths, method, path string, in, out any) int {
	t.Helper()
	info, err := ReadInfo(p)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(in)
	req, _ := http.NewRequest(method, "http://"+info.Addr+path, bytes.NewReader(b))
	req.Header.Set("Authorization", "Bearer "+info.Token)
	req.Header.Set("Origin", testOrigin)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return answer(t, resp, out)
}

func answer(t *testing.T, resp *http.Response, out any) int {
	t.Helper()
	defer resp.Body.Close()
	if out != nil && resp.Header.Get("Content-Type") == "application/json" {
		if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
			t.Fatal(err)
		}
	}
	return resp.StatusCode
}

// screen waits until the session's screen shows want and returns it.
func screen(t *testing.T, srv *Server, id, want string) string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		a, err := srv.backend.Attach(id)
		if err != nil {
			t.Fatal(err)
		}
		snap := string(a.Snapshot())
		a.Detach()
		if strings.Contains(snap, want) {
			return snap
		}
		if time.Now().After(deadline) {
			t.Fatalf("no %q on the screen:\n%q", want, snap)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func cardsCore(t *testing.T) (Paths, *Server, string) {
	t.Helper()
	gittest.Isolate(t)
	app := gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	p, srv, _ := startCore(t)
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	return p, srv, app
}

func writeCard(t *testing.T, p Paths, text string) cards.Card {
	t.Helper()
	return addCard(t, p, addCardRequest{Project: "APP", Text: text, Context: "the Board"})
}

func createIn(t *testing.T, srv *Server, kind session.Kind, dir string) session.Info {
	t.Helper()
	info, err := srv.backend.Create(session.Spec{Kind: kind, Dir: dir, Size: session.Size{Cols: 200, Rows: 30}})
	if err != nil {
		t.Fatal(err)
	}
	return info
}

// openCards are the words of the Operator's cards that are still open.
func openCards(t *testing.T, p Paths) []string {
	t.Helper()
	var list []cards.Card
	callAsWindow(t, p, "GET", "/api/cards", nil, &list)
	texts := []string{}
	for _, c := range list {
		if c.Closed == nil && len(c.Notes) > 0 { // not one made from a Task
			texts = append(texts, c.Notes[0].Text)
		}
	}
	return texts
}

// TestACardIsSentToAnAgent: the agent gets the framed card as a prompt, and the
// card is closed as sent; a shell and a program without bracketed paste get
// nothing, and a card that was sent goes to none again.
func TestACardIsSentToAnAgent(t *testing.T) {
	p, srv, app := cardsCore(t)
	c := writeCard(t, p, "first line\nsecond line")
	shell, plain, agent := createIn(t, srv, "echo", app), createIn(t, srv, "agent", app), createIn(t, srv, "paste", app)
	send := func(to string, out any) int {
		return callAsWindow(t, p, "POST", "/api/cards/send", sendCardsRequest{Cards: []string{c.ID}, Session: to}, out)
	}
	screen(t, srv, shell.ID, "ready")
	screen(t, srv, agent.ID, "args:")

	if code := send(shell.ID, nil); code != http.StatusBadRequest {
		t.Errorf("send to a shell: %d, want 400", code)
	}
	if code := send(plain.ID, nil); code != http.StatusUnprocessableEntity {
		t.Errorf("send words of several lines to a program without bracketed paste: %d, want 422", code)
	}
	if code := send("nope", nil); code != http.StatusNotFound {
		t.Errorf("send to no session: %d, want 404", code)
	}
	if len(openCards(t, p)) != 1 {
		t.Fatal("a card that did not arrive is sent")
	}

	var sent []cards.Card
	if code := send(agent.ID, &sent); code != http.StatusOK {
		t.Fatalf("send: %d", code)
	}
	if len(sent) != 1 || sent[0].Closed == nil || sent[0].Closed.Session.ID != agent.ID {
		t.Fatalf("the sent card: %+v", sent)
	}
	screen(t, srv, agent.ID, "second line")
	screen(t, srv, agent.ID, "The Operator's note, written in booster while the window showed the Board:")
	if code := send(agent.ID, nil); code != http.StatusConflict {
		t.Errorf("send again: %d, want 409", code)
	}
}

// TestACardNeverTakesTheDraftAlong: with the Operator's unsent text in the
// input, which this agent cannot set aside, the card is refused and stays open.
func TestACardNeverTakesTheDraftAlong(t *testing.T) {
	p, srv, app := cardsCore(t)
	c := writeCard(t, p, "an idea")
	agent := createIn(t, srv, "paste", app)
	screen(t, srv, agent.ID, "args:")
	send := func() int {
		return callAsWindow(t, p, "POST", "/api/cards/send", sendCardsRequest{Cards: []string{c.ID}, Session: agent.ID}, nil)
	}
	if err := srv.backend.Write(agent.ID, []byte("half a text")); err != nil {
		t.Fatal(err)
	}
	screen(t, srv, agent.ID, "half a text")
	if code := send(); code != http.StatusConflict {
		t.Errorf("send into the Operator's text: %d, want 409", code)
	}
	if got := openCards(t, p); len(got) != 1 {
		t.Fatalf("open after a send that did not arrive: %q", got)
	}
	if err := srv.backend.Write(agent.ID, []byte("\r")); err != nil {
		t.Fatal(err)
	}
	if err := srv.backend.Report(agent.ID, agentstate.Report{Event: agentstate.Prompted}); err != nil {
		t.Fatal(err)
	}
	if code := send(); code != http.StatusOK {
		t.Errorf("send once the agent took the text: %d", code)
	}
}

// TestSeveralCardsArriveAsOnePrompt: a running agent gets the picked cards in
// one prompt, each in its own frame, and all are sent; when the delivery fails
// or one of them went elsewhere, none is.
func TestSeveralCardsArriveAsOnePrompt(t *testing.T) {
	p, srv, app := cardsCore(t)
	one, two, three, four := writeCard(t, p, "first idea"), writeCard(t, p, "second idea"), writeCard(t, p, "third idea"), writeCard(t, p, "fourth idea")
	shell, plain, agent := createIn(t, srv, "echo", app), createIn(t, srv, "agent", app), createIn(t, srv, "paste", app)
	screen(t, srv, shell.ID, "ready")
	screen(t, srv, agent.ID, "args:")
	send := func(to string, list ...cards.Card) (int, []cards.Card) {
		req := sendCardsRequest{Session: to}
		for _, c := range list {
			req.Cards = append(req.Cards, c.ID)
		}
		var sent []cards.Card
		return callAsWindow(t, p, "POST", "/api/cards/send", req, &sent), sent
	}

	if code, _ := send(shell.ID, one, two); code != http.StatusBadRequest {
		t.Errorf("send two to a shell: %d, want 400", code)
	}
	if code, _ := send(plain.ID, one, two); code != http.StatusUnprocessableEntity {
		t.Errorf("a delivery that fails: %d, want 422", code)
	}
	if got := openCards(t, p); len(got) != 4 {
		t.Fatalf("open after two sends that did not arrive: %q", got)
	}

	code, sent := send(agent.ID, three, one, two)
	if code != http.StatusOK || len(sent) != 3 {
		t.Fatalf("send three: %d, %+v", code, sent)
	}
	for _, c := range sent {
		if c.Closed == nil || c.Closed.Session.ID != agent.ID {
			t.Errorf("not closed as sent: %+v", c)
		}
	}
	got := screen(t, srv, agent.ID, "second idea")
	at := 0
	for _, want := range []string{"The Operator's 3 notes, written in booster.", "Note 1 of 3, for the Project app, written while the window showed the Board:", "third idea", "Note 2 of 3", "first idea", "Note 3 of 3", "second idea"} {
		i := strings.Index(got[at:], want)
		if i < 0 {
			t.Fatalf("no %q after the ones before it on the screen:\n%q", want, got)
		}
		at += i
	}

	// One that went out since the pick, or was removed, keeps the other open.
	if code, _ := send(agent.ID, four, one); code != http.StatusConflict {
		t.Errorf("send one that was sent already with another: %d, want 409", code)
	}
	gone := writeCard(t, p, "removed idea")
	callAsWindow(t, p, "DELETE", "/api/cards/"+gone.ID, nil, nil)
	if code, _ := send(agent.ID, four, gone); code != http.StatusNotFound {
		t.Errorf("send one that was removed with another: %d, want 404", code)
	}
	if got := openCards(t, p); len(got) != 1 || got[0] != "fourth idea" {
		t.Errorf("open at the end: %q", got)
	}
}

// TestACardStartsAnAgent: a new agent session gets the card as its first
// prompt.
func TestACardStartsAnAgent(t *testing.T) {
	p, srv, app := cardsCore(t)
	c := writeCard(t, p, "an idea")
	start := func(kind session.Kind, dir string, list []string) (int, startCardsReply) {
		var reply startCardsReply
		code := callAsWindow(t, p, "POST", "/api/cards/start", startCardsRequest{Cards: list, Spec: session.Spec{Kind: kind, Dir: dir, Size: session.Size{Cols: 200, Rows: 20}}}, &reply)
		return code, reply
	}
	if code, _ := start("echo", app, []string{c.ID}); code != http.StatusBadRequest {
		t.Errorf("start a shell with a card: %d, want 400", code)
	}
	code, reply := start("paste", app, []string{c.ID})
	if code != http.StatusOK {
		t.Fatalf("start: %d", code)
	}
	if reply.Session.ID == "" || len(reply.Cards) != 1 || reply.Cards[0].Closed == nil || reply.Cards[0].Closed.Session.ID != reply.Session.ID {
		t.Fatalf("reply: %+v", reply)
	}
	screen(t, srv, reply.Session.ID, "args:"+reply.Session.Agent+" The Operator's note, written in booster while the window showed the Board:")
	screen(t, srv, reply.Session.ID, "an idea|")

	two, three := writeCard(t, p, "second idea"), writeCard(t, p, "third idea")
	if code, _ := start("paste", filepath.Join(app, "nowhere"), []string{two.ID, three.ID}); code != http.StatusUnprocessableEntity || len(openCards(t, p)) != 2 {
		t.Errorf("a session that cannot start: %d, want 422 and both cards open: %q", code, openCards(t, p))
	}
	if code, _ := start("paste", app, []string{two.ID, c.ID}); code != http.StatusConflict || len(srv.backend.List()) != 1 {
		t.Errorf("start with one that was sent already: %d, want 409 and no new session", code)
	}
	code, reply = start("paste", app, []string{two.ID, three.ID})
	if code != http.StatusOK || len(reply.Cards) != 2 || len(openCards(t, p)) != 0 {
		t.Fatalf("start with two: %d, %+v, open %q", code, reply, openCards(t, p))
	}
	screen(t, srv, reply.Session.ID, "args:"+reply.Session.Agent+" The Operator's 2 notes, written in booster.")
	screen(t, srv, reply.Session.ID, "second idea")
	screen(t, srv, reply.Session.ID, "third idea|")
}

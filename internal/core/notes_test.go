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
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/notes"
	"github.com/stevetosak/booster/internal/session"
)

// call makes one request over the core's Unix socket and decodes a reply
// with status 200 into out.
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
// token, and decodes a reply with status 200 into out.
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
	if resp.StatusCode == http.StatusOK && out != nil {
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

func notesCore(t *testing.T) (Paths, *Server, string) {
	t.Helper()
	gittest.Isolate(t)
	app := gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	p, srv, _ := startCore(t)
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	return p, srv, app
}

func addNote(t *testing.T, p Paths, text string) notes.Note {
	t.Helper()
	var n notes.Note
	if code := callAsWindow(t, p, "POST", "/api/notes", noteRequest{Project: "APP", Text: text, Context: "the Board"}, &n); code != http.StatusOK {
		t.Fatalf("add a note: %d", code)
	}
	return n
}

// TestNotesOfTheWindow: a note is written, changed and removed; a note for no
// Project, or an empty one, is refused.
func TestNotesOfTheWindow(t *testing.T) {
	p, _, _ := notesCore(t)
	n := addNote(t, p, "tab titles get cut")
	if n.Project != "app" || n.Context != "the Board" {
		t.Fatalf("the note: %+v (the Project takes its registered name)", n)
	}
	for _, bad := range []noteRequest{{Project: "nope", Text: "x"}, {Text: "x"}, {Project: "app", Text: "  "}} {
		if code := callAsWindow(t, p, "POST", "/api/notes", bad, nil); code != http.StatusNotFound && code != http.StatusBadRequest {
			t.Errorf("add %+v: %d", bad, code)
		}
	}
	var edited notes.Note
	if code := callAsWindow(t, p, "PUT", "/api/notes/"+n.ID, noteRequest{Project: "app", Text: "tab titles get cut; show the full name"}, &edited); code != http.StatusOK || edited.Text != "tab titles get cut; show the full name" {
		t.Fatalf("edit: %d, %+v", code, edited)
	}
	var list []notes.Note
	callAsWindow(t, p, "GET", "/api/notes", nil, &list)
	if len(list) != 1 || list[0].Text != edited.Text {
		t.Fatalf("list: %+v", list)
	}
	var done notes.Note
	if code := callAsWindow(t, p, "PUT", "/api/notes/"+n.ID+"/done", nil, &done); code != http.StatusOK || done.Done == nil {
		t.Fatalf("done: %d, %+v", code, done)
	}
	if code := callAsWindow(t, p, "PUT", "/api/notes/"+n.ID, noteRequest{Project: "app", Text: "changed"}, nil); code != http.StatusConflict {
		t.Errorf("edit a done note: %d, want 409", code)
	}
	var back notes.Note
	if code := callAsWindow(t, p, "DELETE", "/api/notes/"+n.ID+"/done", nil, &back); code != http.StatusOK || back.Done != nil || back.Text != edited.Text {
		t.Fatalf("take done back: %d, %+v", code, back)
	}
	if code := callAsWindow(t, p, "DELETE", "/api/notes/"+n.ID, nil, nil); code != http.StatusOK {
		t.Fatalf("remove: %d", code)
	}
	if code := callAsWindow(t, p, "DELETE", "/api/notes/"+n.ID, nil, nil); code != http.StatusNotFound {
		t.Errorf("remove again: %d", code)
	}
}

// TestNotesArePrivate: over TCP only the window's token reads the notes, and
// the page's cache, which is on the disk, keeps none of them.
func TestNotesArePrivate(t *testing.T) {
	_, _, info := startCore(t)
	for token, want := range map[string]int{"": http.StatusForbidden, "Bearer " + info.Token: http.StatusOK} {
		req, _ := http.NewRequest(http.MethodGet, "http://"+info.Addr+"/api/notes", nil)
		req.Header.Set("Authorization", token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if res.StatusCode != want || want == http.StatusOK && res.Header.Get("Cache-Control") != "no-store" {
			t.Errorf("GET /api/notes with the token %q: %d, Cache-Control %q", token, res.StatusCode, res.Header.Get("Cache-Control"))
		}
	}
}

func createIn(t *testing.T, srv *Server, kind session.Kind, dir string) session.Info {
	t.Helper()
	info, err := srv.backend.Create(session.Spec{Kind: kind, Dir: dir, Size: session.Size{Cols: 200, Rows: 30}})
	if err != nil {
		t.Fatal(err)
	}
	return info
}

// openNotes are the texts of the notes that are still open.
func openNotes(t *testing.T, p Paths) []string {
	t.Helper()
	var list []notes.Note
	callAsWindow(t, p, "GET", "/api/notes", nil, &list)
	texts := []string{}
	for _, n := range list {
		if n.Sent == nil && n.Done == nil {
			texts = append(texts, n.Text)
		}
	}
	return texts
}

// TestANoteIsSentToAnAgent: the agent gets the framed note as a prompt and
// the note is sent; a shell, a program without bracketed paste and a sent
// note get nothing, and the note stays as it was.
func TestANoteIsSentToAnAgent(t *testing.T) {
	p, srv, app := notesCore(t)
	n := addNote(t, p, "first line\nsecond line")
	shell, plain, agent := createIn(t, srv, "echo", app), createIn(t, srv, "agent", app), createIn(t, srv, "paste", app)
	send := func(to string, out any) int {
		return callAsWindow(t, p, "POST", "/api/notes/send", sendNotesRequest{Notes: []string{n.ID}, Session: to}, out)
	}
	screen(t, srv, shell.ID, "ready")
	screen(t, srv, agent.ID, "args:")

	if code := send(shell.ID, nil); code != http.StatusBadRequest {
		t.Errorf("send to a shell: %d, want 400", code)
	}
	if code := send(plain.ID, nil); code != http.StatusUnprocessableEntity {
		t.Errorf("send a multi-line note to a program without bracketed paste: %d, want 422", code)
	}
	if code := send("nope", nil); code != http.StatusNotFound {
		t.Errorf("send to no session: %d, want 404", code)
	}
	if len(openNotes(t, p)) != 1 {
		t.Fatal("a note that did not arrive is sent")
	}

	var sent []notes.Note
	if code := send(agent.ID, &sent); code != http.StatusOK {
		t.Fatalf("send: %d", code)
	}
	if len(sent) != 1 || sent[0].Sent == nil || sent[0].Sent.Session != agent.ID {
		t.Fatalf("the sent note: %+v", sent)
	}
	screen(t, srv, agent.ID, "second line")
	screen(t, srv, agent.ID, "The Operator's note, written in booster while the window showed the Board:")
	if code := send(agent.ID, nil); code != http.StatusConflict {
		t.Errorf("send again: %d, want 409", code)
	}
}

// TestANoteNeverTakesTheDraftAlong: with the Operator's unsent text in the
// input, which this agent cannot set aside, the note is refused and stays open.
func TestANoteNeverTakesTheDraftAlong(t *testing.T) {
	p, srv, app := notesCore(t)
	n := addNote(t, p, "an idea")
	agent := createIn(t, srv, "paste", app)
	screen(t, srv, agent.ID, "args:")
	send := func() int {
		return callAsWindow(t, p, "POST", "/api/notes/send", sendNotesRequest{Notes: []string{n.ID}, Session: agent.ID}, nil)
	}
	if err := srv.backend.Write(agent.ID, []byte("half a text")); err != nil {
		t.Fatal(err)
	}
	screen(t, srv, agent.ID, "half a text")
	if code := send(); code != http.StatusConflict {
		t.Errorf("send into the Operator's text: %d, want 409", code)
	}
	if got := openNotes(t, p); len(got) != 1 {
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

// TestSeveralNotesArriveAsOnePrompt: a running agent gets the picked notes in
// one prompt, each in its own frame, and all are sent; when the delivery fails
// or one of them went elsewhere, none is.
func TestSeveralNotesArriveAsOnePrompt(t *testing.T) {
	p, srv, app := notesCore(t)
	one, two, three, four := addNote(t, p, "first idea"), addNote(t, p, "second idea"), addNote(t, p, "third idea"), addNote(t, p, "fourth idea")
	shell, plain, agent := createIn(t, srv, "echo", app), createIn(t, srv, "agent", app), createIn(t, srv, "paste", app)
	screen(t, srv, shell.ID, "ready")
	screen(t, srv, agent.ID, "args:")
	send := func(to string, list ...notes.Note) (int, []notes.Note) {
		req := sendNotesRequest{Session: to}
		for _, n := range list {
			req.Notes = append(req.Notes, n.ID)
		}
		var sent []notes.Note
		return callAsWindow(t, p, "POST", "/api/notes/send", req, &sent), sent
	}

	if code, _ := send(shell.ID, one, two); code != http.StatusBadRequest {
		t.Errorf("send two to a shell: %d, want 400", code)
	}
	if code, _ := send(plain.ID, one, two); code != http.StatusUnprocessableEntity {
		t.Errorf("a delivery that fails: %d, want 422", code)
	}
	if got := openNotes(t, p); len(got) != 4 {
		t.Fatalf("open after two sends that did not arrive: %q", got)
	}

	code, sent := send(agent.ID, three, one, two)
	if code != http.StatusOK || len(sent) != 3 {
		t.Fatalf("send three: %d, %+v", code, sent)
	}
	for _, n := range sent {
		if n.Sent == nil || n.Sent.Session != agent.ID {
			t.Errorf("not marked sent: %+v", n)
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
	gone := addNote(t, p, "removed idea")
	callAsWindow(t, p, "DELETE", "/api/notes/"+gone.ID, nil, nil)
	if code, _ := send(agent.ID, four, gone); code != http.StatusNotFound {
		t.Errorf("send one that was removed with another: %d, want 404", code)
	}
	if got := openNotes(t, p); len(got) != 1 || got[0] != "fourth idea" {
		t.Errorf("open at the end: %q", got)
	}
}

// TestANoteStartsAnAgent: a new agent session gets the note as its first
// prompt.
func TestANoteStartsAnAgent(t *testing.T) {
	p, srv, app := notesCore(t)
	n := addNote(t, p, "an idea")
	start := func(kind session.Kind, dir string, list []string) (int, startNotesReply) {
		var reply startNotesReply
		code := callAsWindow(t, p, "POST", "/api/notes/start", startNotesRequest{Notes: list, Spec: session.Spec{Kind: kind, Dir: dir, Size: session.Size{Cols: 200, Rows: 20}}}, &reply)
		return code, reply
	}
	if code, _ := start("echo", app, []string{n.ID}); code != http.StatusBadRequest {
		t.Errorf("start a shell with a note: %d, want 400", code)
	}
	code, reply := start("paste", app, []string{n.ID})
	if code != http.StatusOK {
		t.Fatalf("start: %d", code)
	}
	if reply.Session.ID == "" || len(reply.Notes) != 1 || reply.Notes[0].Sent == nil || reply.Notes[0].Sent.Session != reply.Session.ID {
		t.Fatalf("reply: %+v", reply)
	}
	screen(t, srv, reply.Session.ID, "args:"+reply.Session.Agent+" The Operator's note, written in booster while the window showed the Board:")
	screen(t, srv, reply.Session.ID, "an idea|")

	two, three := addNote(t, p, "second idea"), addNote(t, p, "third idea")
	if code, _ := start("paste", filepath.Join(app, "nowhere"), []string{two.ID, three.ID}); code != http.StatusUnprocessableEntity || len(openNotes(t, p)) != 2 {
		t.Errorf("a session that cannot start: %d, want 422 and both notes open: %q", code, openNotes(t, p))
	}
	if code, _ := start("paste", app, []string{two.ID, n.ID}); code != http.StatusConflict || len(srv.backend.List()) != 1 {
		t.Errorf("start with one that was sent already: %d, want 409 and no new session", code)
	}
	code, reply = start("paste", app, []string{two.ID, three.ID})
	if code != http.StatusOK || len(reply.Notes) != 2 || len(openNotes(t, p)) != 0 {
		t.Fatalf("start with two: %d, %+v, open %q", code, reply, openNotes(t, p))
	}
	screen(t, srv, reply.Session.ID, "args:"+reply.Session.Agent+" The Operator's 2 notes, written in booster.")
	screen(t, srv, reply.Session.ID, "second idea")
	screen(t, srv, reply.Session.ID, "third idea|")
}

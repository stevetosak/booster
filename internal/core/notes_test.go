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
	if code := call(t, p, "POST", "/api/notes", noteRequest{Project: "APP", Text: text, Context: "the Board"}, &n); code != http.StatusOK {
		t.Fatalf("add a note: %d", code)
	}
	return n
}

// TestNotesOverSocket: a note is written, changed and removed; a note for no
// Project, or an empty one, is refused.
func TestNotesOverSocket(t *testing.T) {
	p, _, _ := notesCore(t)
	n := addNote(t, p, "tab titles get cut")
	if n.Project != "app" || n.Context != "the Board" {
		t.Fatalf("the note: %+v (the Project takes its registered name)", n)
	}
	for _, bad := range []noteRequest{{Project: "nope", Text: "x"}, {Text: "x"}, {Project: "app", Text: "  "}} {
		if code := call(t, p, "POST", "/api/notes", bad, nil); code != http.StatusNotFound && code != http.StatusBadRequest {
			t.Errorf("add %+v: %d", bad, code)
		}
	}
	var edited notes.Note
	if code := call(t, p, "PUT", "/api/notes/"+n.ID, noteRequest{Project: "app", Text: "tab titles get cut; show the full name"}, &edited); code != http.StatusOK || edited.Text != "tab titles get cut; show the full name" {
		t.Fatalf("edit: %d, %+v", code, edited)
	}
	var list []notes.Note
	call(t, p, "GET", "/api/notes", nil, &list)
	if len(list) != 1 || list[0].Text != edited.Text {
		t.Fatalf("list: %+v", list)
	}
	if code := call(t, p, "DELETE", "/api/notes/"+n.ID, nil, nil); code != http.StatusOK {
		t.Fatalf("remove: %d", code)
	}
	if code := call(t, p, "DELETE", "/api/notes/"+n.ID, nil, nil); code != http.StatusNotFound {
		t.Errorf("remove again: %d", code)
	}
}

// TestANoteIsSentToAnAgent: the agent gets the framed note as a prompt and
// the note is sent; a shell, a program without bracketed paste and a sent
// note get nothing, and the note stays as it was.
func TestANoteIsSentToAnAgent(t *testing.T) {
	p, srv, app := notesCore(t)
	n := addNote(t, p, "first line\nsecond line")
	create := func(kind session.Kind) session.Info {
		info, err := srv.backend.Create(session.Spec{Kind: kind, Dir: app, Size: session.Size{Cols: 200, Rows: 20}})
		if err != nil {
			t.Fatal(err)
		}
		return info
	}
	shell, plain, agent := create("echo"), create("agent"), create("paste")
	screen(t, srv, shell.ID, "ready")
	screen(t, srv, agent.ID, "args:")

	if code := call(t, p, "POST", "/api/notes/"+n.ID+"/send", sendNoteRequest{Session: shell.ID}, nil); code != http.StatusBadRequest {
		t.Errorf("send to a shell: %d, want 400", code)
	}
	if code := call(t, p, "POST", "/api/notes/"+n.ID+"/send", sendNoteRequest{Session: plain.ID}, nil); code != http.StatusUnprocessableEntity {
		t.Errorf("send a multi-line note to a program without bracketed paste: %d, want 422", code)
	}
	if code := call(t, p, "POST", "/api/notes/"+n.ID+"/send", sendNoteRequest{Session: "nope"}, nil); code != http.StatusNotFound {
		t.Errorf("send to no session: %d, want 404", code)
	}
	var list []notes.Note
	call(t, p, "GET", "/api/notes", nil, &list)
	if list[0].Sent != nil {
		t.Fatalf("a note that did not arrive is sent: %+v", list[0].Sent)
	}

	var sent notes.Note
	if code := call(t, p, "POST", "/api/notes/"+n.ID+"/send", sendNoteRequest{Session: agent.ID}, &sent); code != http.StatusOK {
		t.Fatalf("send: %d", code)
	}
	if sent.Sent == nil || sent.Sent.Session != agent.ID {
		t.Fatalf("the sent note: %+v", sent)
	}
	screen(t, srv, agent.ID, "second line")
	screen(t, srv, agent.ID, "The Operator's note, written in booster while the window showed the Board:")
	if code := call(t, p, "POST", "/api/notes/"+n.ID+"/send", sendNoteRequest{Session: agent.ID}, nil); code != http.StatusConflict {
		t.Errorf("send again: %d, want 409", code)
	}
}

// TestANoteStartsAnAgent: a new agent session gets the note as its first
// prompt.
func TestANoteStartsAnAgent(t *testing.T) {
	p, srv, app := notesCore(t)
	n := addNote(t, p, "an idea")
	if code := call(t, p, "POST", "/api/notes/"+n.ID+"/start", session.Spec{Kind: "echo", Dir: app}, nil); code != http.StatusBadRequest {
		t.Errorf("start a shell with a note: %d, want 400", code)
	}
	var reply startNoteReply
	if code := call(t, p, "POST", "/api/notes/"+n.ID+"/start", session.Spec{Kind: "paste", Dir: app, Size: session.Size{Cols: 200, Rows: 20}}, &reply); code != http.StatusOK {
		t.Fatalf("start: %d", code)
	}
	if reply.Session.ID == "" || reply.Note.Sent == nil || reply.Note.Sent.Session != reply.Session.ID {
		t.Fatalf("reply: %+v", reply)
	}
	screen(t, srv, reply.Session.ID, "args:"+reply.Session.Agent+" The Operator's note, written in booster while the window showed the Board:")
	screen(t, srv, reply.Session.ID, "an idea|")
}

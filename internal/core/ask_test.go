package core

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/ask"
	"github.com/stevetosak/booster/internal/gittest"
)

// fakeClaude answers each question with "Because.", in the lines of claude -p
// --output-format stream-json.
const fakeClaude = `#!/bin/sh
echo '{"type":"system","subtype":"init","session_id":"s1"}'
while read -r line; do
  echo '{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"content_block_start","content_block":{"type":"text"}}}'
  echo '{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Because."}}}'
  echo '{"type":"result","subtype":"success","is_error":false,"result":"Because.","session_id":"s1"}'
done
`

// TestAskAboutCode asks about a quote of a checkout and watches the answer
// come, as the page does, and checks what the API refuses.
func TestAskAboutCode(t *testing.T) {
	gittest.Isolate(t)
	app := gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	program := filepath.Join(t.TempDir(), "claude")
	if err := os.WriteFile(program, []byte(fakeClaude), 0o755); err != nil {
		t.Fatal(err)
	}
	asker := ask.New(ask.Options{Program: program, Env: os.Environ()})
	p, _, info := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) { c.Asker = asker })
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	q := url.Values{"token": {info.Token}, "dir": {app}}
	conn, _, err := websocket.Dial(ctx, "ws://"+info.Addr+"/api/projects/app/ask?"+q.Encode(),
		&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {testOrigin}}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	next := func() ask.Event {
		t.Helper()
		_, b, err := conn.Read(ctx)
		var ev ask.Event
		if err != nil || json.Unmarshal(b, &ev) != nil {
			t.Fatalf("read: %v %s", err, b)
		}
		return ev
	}
	if ev := next(); ev.Type != "thread" || ev.Thread != nil {
		t.Fatalf("first event %+v, want no thread", ev)
	}

	path := "/api/projects/app/ask?dir=" + url.QueryEscape(app)
	quote := ask.Quote{Path: "README.md", From: 1, To: 1, Text: "# app", Language: "markdown"}
	if code, body := pageCall(t, info, "POST", path, askRequest{Quote: &quote, Question: "Why?"}); code != http.StatusOK {
		t.Fatalf("ask: %d %s", code, body)
	}
	answer := ""
	for {
		ev := next()
		if ev.Type == "text" {
			answer += ev.Text
			continue
		}
		if turn := ev.Thread.Turns[0]; turn.State != ask.Asking {
			if turn.State != ask.Done || answer != "Because." || ev.Thread.Quote.Path != "README.md" || ev.Thread.Dir != app {
				t.Fatalf("thread %+v, streamed %q", ev.Thread, answer)
			}
			break
		}
	}

	for _, c := range []struct {
		path string
		in   any
		want int
	}{
		{path, askRequest{Question: " "}, http.StatusBadRequest},
		{"/api/projects/app/ask?dir=" + url.QueryEscape(t.TempDir()), askRequest{Question: "Why?"}, http.StatusNotFound},
		{"/api/projects/none/ask?dir=" + url.QueryEscape(app), askRequest{Question: "Why?"}, http.StatusNotFound},
	} {
		if code, body := pageCall(t, info, "POST", c.path, c.in); code != c.want {
			t.Errorf("POST %s %+v: %d %s, want %d", c.path, c.in, code, body, c.want)
		}
	}
	if code, body := pageCall(t, info, "POST", "/api/projects/app/ask/stop?dir="+url.QueryEscape(app), nil); code != http.StatusOK {
		t.Errorf("stop: %d %s", code, body)
	}
}

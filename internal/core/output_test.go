package core

import (
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/transcript"
)

// TestOutputOfTheSessions: a search and a read reach only the transcripts of
// the sessions that the core has, by their ids and over its own API.
func TestOutputOfTheSessions(t *testing.T) {
	home := t.TempDir()
	p, _, info := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) { c.Transcripts = transcript.New([]string{"HOME=" + home}) })
	c := NewClient(p)
	create := func(kind session.Kind) session.Info {
		t.Helper()
		s, err := c.Create(session.Spec{Kind: kind, Dir: t.TempDir()})
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	claude, pi, silent, shell := create(session.KindClaude), create(session.KindPi), create(session.KindClaude), create(session.KindShell)
	write := func(path, text string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	projects := filepath.Join(home, ".claude", "projects", "-src")
	write(filepath.Join(projects, claude.Agent+".jsonl"), `{"type":"user","message":{"content":"Where does the layout go?"},"timestamp":"2026-12-12T09:00:00Z"}
{"type":"a-later-kind","layout":true}
{"type":"assistant","message":{"content":[{"type":"text","text":"Under <b>layout</b> in the settings file."}]},"timestamp":"2026-12-12T09:00:01Z"}
{"type":"assis`)
	write(filepath.Join(projects, "a-session-of-a-terminal.jsonl"), `{"type":"user","message":{"content":"the layout of another program"}}`)
	write(filepath.Join(home, ".pi", "agent", "sessions", "--src--", "t_"+pi.Agent+".jsonl"), `{"type":"message","message":{"role":"user","content":"Move the layout"},"timestamp":"2026-12-12T10:00:00Z"}`)

	search := func(text string, ids ...string) (int, transcript.Found, string) {
		t.Helper()
		code, body := pageCall(t, info, http.MethodGet, "/api/output?"+url.Values{"text": {text}, "session": ids}.Encode(), nil)
		var found transcript.Found
		if code == http.StatusOK {
			if err := json.Unmarshal(body, &found); err != nil {
				t.Fatal(err)
			}
		}
		return code, found, string(body)
	}
	code, found, body := search("LAYOUT", claude.ID, silent.ID, shell.ID, pi.ID)
	if code != http.StatusOK || len(found.Hits) != 3 || found.Hits[0].Session != pi.ID || found.Hits[1].Session != claude.ID || found.Hits[1].Turn != 1 || found.Hits[2].Who != transcript.You {
		t.Fatalf("%d %s", code, body)
	}
	if _, found, body := search("layout", pi.ID); len(found.Hits) != 1 {
		t.Errorf("one session alone: %s", body)
	}
	if code, _, body := search("layout"); code != http.StatusOK || body != `{"hits":[],"more":false}`+"\n" {
		t.Errorf("no session: %d %s", code, body)
	}

	code, b := pageCall(t, info, http.MethodGet, "/api/sessions/"+claude.ID+"/transcript", nil)
	var got conversation
	if code != http.StatusOK || json.Unmarshal(b, &got) != nil || len(got.Turns) != 2 || got.Turns[found.Hits[1].Turn].Text != "Under <b>layout</b> in the settings file." {
		t.Fatalf("the transcript: %d %s", code, b)
	}

	// What the core does not know it does not read, whatever the name leads to.
	for _, id := range []string{"none", claude.Agent, "a-session-of-a-terminal", filepath.Join(projects, "a-session-of-a-terminal.jsonl"), "../" + claude.ID, ""} {
		if code, _, body := search("layout", claude.ID, id); code != http.StatusNotFound || strings.Contains(body, "program") {
			t.Errorf("a search of %q: %d %s, want 404", id, code, body)
		}
		if code, b := pageCall(t, info, http.MethodGet, "/api/sessions/"+url.PathEscape(id)+"/transcript", nil); id != "" && (code != http.StatusNotFound || strings.Contains(string(b), "program")) {
			t.Errorf("the transcript of %q: %d %s, want 404", id, code, b)
		}
	}
	for _, s := range []session.Info{silent, shell} {
		if code, b := pageCall(t, info, http.MethodGet, "/api/sessions/"+s.ID+"/transcript", nil); code != http.StatusNotFound {
			t.Errorf("a %s with no transcript: %d %s, want 404", s.Kind, code, b)
		}
	}
	for _, path := range []string{"/api/output?text=layout&session=" + claude.ID, "/api/sessions/" + claude.ID + "/transcript"} {
		res, err := http.Get("http://" + info.Addr + path) // no token
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if res.StatusCode != http.StatusForbidden {
			t.Errorf("GET %s with no token: %d, want 403", path, res.StatusCode)
		}
		req, err := http.NewRequest(http.MethodGet, "http://"+info.Addr+path, nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+info.Token)
		if res, err = http.DefaultClient.Do(req); err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if got := res.Header.Get("Cache-Control"); res.StatusCode != http.StatusOK || got != "no-store" {
			t.Errorf("GET %s: %d, Cache-Control %q; the page's cache is on the disk", path, res.StatusCode, got)
		}
	}
}

// TestAReportedIDLeadsNowhereElse: the agent's session id comes from a report,
// and the core takes no path for one.
func TestAReportedIDLeadsNowhereElse(t *testing.T) {
	home := t.TempDir()
	if err := os.MkdirAll(filepath.Join(home, ".claude", "projects", "-src"), 0o700); err != nil {
		t.Fatal(err)
	}
	writeFile(t, home, "private.jsonl", `{"type":"user","message":{"content":"private words"}}`)
	p, _, info := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) { c.Transcripts = transcript.New([]string{"HOME=" + home}) })
	s, err := NewClient(p).Create(session.Spec{Kind: session.KindClaude, Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if code := call(t, p, http.MethodPost, "/api/sessions/"+s.ID+"/agent", map[string]string{"event": "started", "agent": "../../../private"}, nil); code != http.StatusBadRequest {
		t.Errorf("the report: %d, want 400", code)
	}
	if code, b := pageCall(t, info, http.MethodGet, "/api/sessions/"+s.ID+"/transcript", nil); code != http.StatusNotFound || strings.Contains(string(b), "words") {
		t.Errorf("%d %s, want 404", code, b)
	}
}

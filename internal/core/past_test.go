package core

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/bringback"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/transcript"
)

// TestAPastSessionOpens: a worker that ended is in the list and in the tree, and
// its transcript opens by the session's id, also when its folder is gone. One
// with no transcript says so.
func TestAPastSessionOpens(t *testing.T) {
	home, work := t.TempDir(), filepath.Join(t.TempDir(), "feat-cart")
	if err := os.Mkdir(work, 0o700); err != nil {
		t.Fatal(err)
	}
	p, _, info := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) { c.Transcripts = transcript.New([]string{"HOME=" + home}) })
	c := NewClient(p)
	end := func(dir string) session.Info {
		t.Helper()
		s, err := c.Create(session.Spec{Kind: session.KindClaude, Dir: dir, KalfaAgent: "kalfa", KalfaRole: kalfa.RoleWorker})
		if err != nil {
			t.Fatal(err)
		}
		if err := c.Close(s.ID); err != nil {
			t.Fatal(err)
		}
		return s
	}
	get := func(path string, into any) (int, string) {
		t.Helper()
		code, b := pageCall(t, info, http.MethodGet, path, nil)
		if code == http.StatusOK {
			if err := json.Unmarshal(b, into); err != nil {
				t.Fatal(err)
			}
		}
		return code, string(b)
	}
	s, silent := end(work), end(t.TempDir())
	if err := os.Remove(work); err != nil {
		t.Fatal(err)
	}
	projects := filepath.Join(home, ".claude", "projects", "-src")
	if err := os.MkdirAll(projects, 0o700); err != nil {
		t.Fatal(err)
	}
	writeFile(t, projects, s.Agent+".jsonl", `{"type":"user","message":{"content":"Paint the cart"},"timestamp":"2026-12-12T09:00:00Z"}`)

	var list overview.PastList
	for until := time.Now().Add(5 * time.Second); list.Found < 2; time.Sleep(20 * time.Millisecond) {
		if code, b := get("/api/past?agent=kalfa&limit=1", &list); code != http.StatusOK || time.Now().After(until) {
			t.Fatalf("the list: %d %s", code, b)
		}
	}
	if len(list.Sessions) != 1 || list.Sessions[0].ID != silent.ID {
		t.Errorf("the last one that ended: %+v", list.Sessions)
	}
	if _, b := get("/api/past?text=feat-cart", &list); list.Found != 1 || strings.Contains(b, s.Agent) {
		t.Errorf("the list gives the agent's own id, or not the one session: %s", b)
	}
	var tree overview.Tree
	if get("/api/agents", &tree); tree.Agents[0].Past != nil {
		t.Errorf("the tree has past sessions with no word: %+v", tree.Agents[0].Past)
	}
	if get("/api/agents?past=1", &tree); tree.Agents[0].Past == nil || len(tree.Agents[0].Past.Sessions) != 2 {
		t.Errorf("the past sessions of the tree: %+v", tree.Agents[0].Past)
	}

	var one overview.PastDetail
	if code, b := get("/api/past/"+s.ID, &one); code != http.StatusOK || !one.DirGone || !one.Conversation {
		t.Errorf("the past session: %d %s", code, b)
	}
	var said conversation
	if code, b := get("/api/sessions/"+s.ID+"/transcript", &said); code != http.StatusOK || len(said.Turns) != 1 || said.Turns[0].Text != "Paint the cart" {
		t.Errorf("its transcript: %d %s", code, b)
	}
	for _, path := range []string{"/api/past/none", "/api/past/" + s.Agent, "/api/sessions/" + silent.ID + "/transcript", "/api/sessions/" + s.Agent + "/transcript", "/api/output?text=cart&session=" + s.ID} {
		if code, b := get(path, &struct{}{}); code != http.StatusNotFound {
			t.Errorf("GET %s: %d %s, want 404", path, code, b)
		}
	}
}

func TestAPastSessionComesBackOverTheAPI(t *testing.T) {
	home, work := t.TempDir(), t.TempDir()
	p, _, info := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) {
		c.Transcripts = transcript.New([]string{"HOME=" + home})
		c.Returns = bringback.New(bringback.Sources{Past: c.Past.Find, Sessions: c.Backend.List, Projects: c.Projects.Overview, HasConversation: c.Transcripts.Has, Start: c.Backend.BringBack})
	})
	c := NewClient(p)
	was, err := c.Create(session.Spec{Kind: session.KindClaude, Dir: work, KalfaAgent: "kalfa", KalfaRole: kalfa.RoleWorker, StartedBy: "m"})
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Close(was.ID); err != nil {
		t.Fatal(err)
	}
	way := func(want string) (got bringback.Way) {
		t.Helper()
		for until := time.Now().Add(5 * time.Second); ; time.Sleep(20 * time.Millisecond) {
			code, b := pageCall(t, info, http.MethodGet, "/api/past/"+was.ID+"/back", nil)
			if code == http.StatusOK {
				if err := json.Unmarshal(b, &got); err != nil {
					t.Fatal(err)
				}
				if got.Open == (want == "") && strings.Contains(got.Why, want) {
					return got
				}
			}
			if time.Now().After(until) {
				t.Fatalf("the way back: %d %s, want %q", code, b, want)
			}
		}
	}
	size := map[string]any{"size": session.Size{Cols: 90, Rows: 30}}
	back := func(id string) (int, []byte) {
		return pageCall(t, info, http.MethodPost, "/api/sessions/"+id+"/back", size)
	}

	way("its conversation is gone")
	if code, b := back(was.ID); code != http.StatusConflict || !strings.Contains(string(b), "its conversation is gone") {
		t.Errorf("one with no conversation: %d %s", code, b)
	}
	projects := filepath.Join(home, ".claude", "projects", "-src")
	if err := os.MkdirAll(projects, 0o700); err != nil {
		t.Fatal(err)
	}
	writeFile(t, projects, was.Agent+".jsonl", `{"type":"user","message":{"content":"Paint the cart"},"timestamp":"2026-12-12T09:00:00Z"}`)
	way("")
	var got session.Info
	if code, b := back(was.ID); code != http.StatusOK || json.Unmarshal(b, &got) != nil {
		t.Fatalf("it does not come back: %d %s", code, b)
	}
	if got.ID != was.ID || got.Agent != was.Agent || got.KalfaRole != was.KalfaRole || got.StartedBy != "m" || got.Size.Cols != 90 {
		t.Errorf("it came back as %+v, was %+v", got, was)
	}
	if got := way("it runs already"); got.Session != was.ID {
		t.Errorf("the session in its way: %+v", got)
	}
	if code, b := back("none"); code != http.StatusNotFound {
		t.Errorf("an unknown one: %d %s, want 404", code, b)
	}
}

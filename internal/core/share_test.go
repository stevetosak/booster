package core

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/project"
)

// testPlaces stands in for kalfa: the Projects whose names begin with "shared" go to
// the other machines.
type testPlaces struct {
	projects func() ([]project.Project, error)
	dir      string
}

func (p testPlaces) Version() string {
	list, _ := p.projects()
	return fmt.Sprint(list)
}

func (p testPlaces) Ask(context.Context) (cards.Answer, error) {
	list, err := p.projects()
	out := cards.Layout{Rest: cards.Folder{Dir: filepath.Join(p.dir, "rest")}}
	for _, project := range list {
		folder := cards.Folder{Dir: filepath.Join(p.dir, "local", project.Name), Key: "host/" + project.Name}
		if strings.HasPrefix(project.Name, "shared") {
			folder = cards.Folder{Dir: filepath.Join(p.dir, "shared", project.Name), Key: folder.Key, Shared: true}
		}
		out.Homes = append(out.Homes, cards.Home{Project: project.Name, Key: folder.Key, Folder: folder})
	}
	return cards.Answer{Layout: out, Problems: []string{"a text of kalfa's"}}, err
}

// shareCore is a core with a Project that goes to the other machines and the
// Project app that stays.
func shareCore(t *testing.T) (p Paths, srv *Server, shared func() string, app string) {
	t.Helper()
	p, srv, app = cardsCore(t)
	if _, err := NewClient(p).AddProject(gittest.Repo(t, filepath.Join(filepath.Dir(app), "shared")), ""); err != nil {
		t.Fatal(err)
	}
	return p, srv, func() string {
		files, _ := filepath.Glob(filepath.Join(filepath.Dir(p.Socket), "shared", "*", "*.json"))
		var out strings.Builder
		for _, name := range files {
			b, err := os.ReadFile(name)
			if err != nil {
				t.Fatal(err)
			}
			out.Write(b)
		}
		return out.String()
	}, app
}

// TestTheWindowAsksBeforeTextGoes to the Operator's other machines: the answer has the
// whole text, and only the same call with the yes to it makes the change. An agent
// gets to none of it.
func TestTheWindowAsksBeforeTextGoes(t *testing.T) {
	p, _, shared, _ := shareCore(t)
	ask := func(method, path string, in map[string]any) {
		t.Helper()
		var refused shareReply
		if code := callAsWindow(t, p, method, path, in, &refused); code != http.StatusConflict || refused.Error == "" || refused.Share.Project != "shared" || !strings.Contains(fmt.Sprint(refused.Share.Cards), "quicksilver") || len(refused.Share.LeftOut) == 0 {
			t.Fatalf("%s %s: %d, %+v", method, path, code, refused)
		}
		if strings.Contains(shared(), "quicksilver") {
			t.Fatalf("%s %s: the text is there already", method, path)
		}
		in["share"] = "another yes"
		if code := callAsWindow(t, p, method, path, in, nil); code != http.StatusConflict {
			t.Errorf("%s %s with a yes to another text: %d", method, path, code)
		}
		in["share"] = refused.Share.Yes
		if code := call(t, p, method, path, in, nil); code != http.StatusForbidden {
			t.Errorf("%s %s by an agent with the yes: %d", method, path, code)
		}
		if code := callAsWindow(t, p, method, path, in, nil); code != http.StatusOK {
			t.Errorf("%s %s with the yes: %d", method, path, code)
		}
		if b := shared(); !strings.Contains(b, "quicksilver") || strings.Contains(b, "what stays") || strings.Contains(b, "app") {
			t.Errorf("%s %s: the files there say %s", method, path, b)
		}
	}
	add := func(project string) cards.Card {
		return addCard(t, p, addCardRequest{Project: project, Text: "quicksilver", Context: "what stays, of app", Of: "app"})
	}
	c := add("app")
	ask("PUT", "/api/cards/"+c.ID, map[string]any{"project": "shared"})
	callAsWindow(t, p, "DELETE", "/api/cards/"+c.ID, nil, nil)

	// An undo takes a yes too; this one brings nothing there.
	a, b := add("app"), add("app")
	var m cards.Card
	if code := callAsWindow(t, p, "POST", "/api/cards/merge", map[string]any{"cards": []string{a.ID, b.ID}}, &m); code != http.StatusOK {
		t.Fatalf("merge: %d", code)
	}
	ask("PUT", "/api/cards/"+m.ID, map[string]any{"project": "shared"})
	if code := callAsWindow(t, p, "PUT", "/api/cards/"+m.ID, map[string]any{"project": "app"}, nil); code != http.StatusOK {
		t.Fatalf("back to a Project that stays: %d", code)
	}
	var parts []cards.Card
	if code := callAsWindow(t, p, "POST", "/api/cards/"+m.ID+"/split", map[string]any{"share": "a yes"}, &parts); code != http.StatusOK || len(parts) != 2 {
		t.Errorf("split: %d, %+v", code, parts)
	}
}

// TestWhatASharedCardKeepsOfASession: the title of a session of a Project that
// stays is not in the file of a card that goes.
func TestWhatASharedCardKeepsOfASession(t *testing.T) {
	p, srv, shared, app := shareCore(t)
	for _, dir := range []string{app, filepath.Join(filepath.Dir(app), "shared"), t.TempDir()} {
		c := addCard(t, p, addCardRequest{Project: "shared", Text: "a note"})
		info := createIn(t, srv, "paste", dir)
		info.Title = "the session in " + dir
		got := srv.named(info)
		want := map[string]string{app: "app", filepath.Join(filepath.Dir(app), "shared"): "shared"}[dir]
		if got.Project != want || got.Title != info.Title {
			t.Errorf("the session in %s: %+v, want the Project %q", dir, got, want)
		}
		if _, err := srv.cards.Send([]string{c.ID}, func([]cards.Card) (cards.Session, error) { return got, nil }); err != nil {
			t.Fatal(err)
		}
		if in := strings.Contains(shared(), info.Title); in != (want == "shared") {
			t.Errorf("the title of the session in %s is in the file: %v", dir, in)
		}
	}
}

// TestTheTopicsOfACard: a card that goes to the other machines gets a topic of its
// own kind, also where the other kind has that name.
func TestTheTopicsOfACard(t *testing.T) {
	p, _, _, _ := shareCore(t)
	here, away := addCard(t, p, addCardRequest{Project: "app", Text: "a"}), addCard(t, p, addCardRequest{Project: "shared", Text: "b"})
	if here.Shared || !away.Shared {
		t.Errorf("shared: %v and %v", here.Shared, away.Shared)
	}
	var topic, twin cards.Topic
	if code := callAsWindow(t, p, "POST", "/api/topics", map[string]string{"name": "Mail", "card": here.ID}, &topic); code != http.StatusOK || topic.Of != "" {
		t.Fatalf("%d, %+v", code, topic)
	}
	callAsWindow(t, p, "POST", "/api/cards/"+here.ID+"/place", map[string]string{"topic": topic.ID}, nil)
	if code := callAsWindow(t, p, "POST", "/api/topics", map[string]string{"name": "Mail", "card": here.ID}, nil); code != http.StatusBadRequest {
		t.Errorf("the name twice: %d", code)
	}
	if code := callAsWindow(t, p, "POST", "/api/topics", map[string]string{"name": "Mail", "card": away.ID}, &twin); code != http.StatusOK {
		t.Fatalf("the name for the other kind: %d", code)
	}
	callAsWindow(t, p, "POST", "/api/cards/"+away.ID+"/place", map[string]string{"topic": twin.ID}, nil)
	if code := callAsWindow(t, p, "POST", "/api/cards/"+away.ID+"/place", map[string]string{"topic": topic.ID}, nil); code != http.StatusBadRequest {
		t.Errorf("in a topic of the other kind: %d", code)
	}
	topics, err := NewClient(p).Topics()
	if err != nil || len(topics) != 2 || topics[0].Of != cards.OfLocal || topics[1].Of != cards.OfShared {
		t.Errorf("the topics: %+v, %v", topics, err)
	}
}

// TestTheFeedHasWhatIsWrong with the files of the cards.
func TestTheFeedHasWhatIsWrong(t *testing.T) {
	_, srv, _, _ := shareCore(t)
	views, stop := srv.feed.Subscribe()
	defer stop()
	for v := range views {
		if slices.Equal(v.CardProblems, []string{"a text of kalfa's"}) {
			b, _ := json.Marshal(v)
			if !strings.Contains(string(b), `"cardProblems":["a text of kalfa's"]`) {
				t.Errorf("the feed: %s", b)
			}
			return
		}
	}
}

package core

import (
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/project"
)

const harbourKey = "github.com/acme/harbour"

// harbourCore is a core with the Project app, whose kalfa names the repository
// of the Agent harbour too; checkout is that repository, which is no Project.
func harbourCore(t *testing.T) (p Paths, window *listener, checkout string) {
	t.Helper()
	gittest.Isolate(t)
	active := gittest.Dir(t)
	app := gittest.Repo(t, filepath.Join(active, "app"))
	gittest.Run(t, app, "remote", "add", "origin", "git@github.com:acme/app.git")
	checkout = gittest.Repo(t, filepath.Join(active, "boats"))
	gittest.Run(t, checkout, "remote", "add", "origin", "git@github.com:acme/harbour.git")
	p, _, info := startCore(t)
	kalfaSays(t, p, "agent-list", map[string]any{"schema": 2, "agents": []any{
		map[string]any{"name": "app", "store": "github.com/acme/app"},
		map[string]any{"name": "harbour", "store": harbourKey},
	}})
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	window = listen(t, info)
	if e := window.until("the Project", func(e event) bool { return len(e.Projects) == 1 }); e.Offers == nil || len(e.Offers) != 0 {
		t.Fatalf("the offers before anything read the registry: %+v, want an empty list", e.Offers)
	}
	return p, window, checkout
}

func TestAnOfferBecomesAProject(t *testing.T) {
	p, window, checkout := harbourCore(t)
	var tree overview.Tree
	if code := callAsWindow(t, p, http.MethodGet, "/api/agents", nil, &tree); code != http.StatusOK {
		t.Fatalf("GET /api/agents: %d", code)
	}
	e := window.until("the offer", func(e event) bool { return len(e.Offers) > 0 })
	if len(e.Offers) != 1 || e.Offers[0].Key != harbourKey || !slices.Equal(e.Offers[0].Agents, []string{"harbour"}) || e.Offers[0].Away {
		t.Fatalf("the offers: %+v", e.Offers)
	}
	for _, away := range []bool{true, false} {
		if code := callAsWindow(t, p, http.MethodPost, "/api/offers/away", awayRequest{harbourKey, away}, nil); code != http.StatusOK {
			t.Fatalf("away %v: %d", away, code)
		}
		window.until("the offer put away or taken back", func(e event) bool { return len(e.Offers) == 1 && e.Offers[0].Away == away })
	}

	var plan offers.Plan
	if code := callAsWindow(t, p, http.MethodGet, "/api/offers/plan?"+url.Values{"key": {harbourKey}}.Encode(), nil, &plan); code != http.StatusOK || plan.Way != offers.WayAdd || plan.Dir != checkout {
		t.Fatalf("the plan: %d, %+v", code, plan)
	}
	var made project.Project
	if code := callAsWindow(t, p, http.MethodPost, "/api/offers/take", offers.Taking{Key: harbourKey, Way: plan.Way, Dir: plan.Dir}, &made); code != http.StatusOK || made != (project.Project{Name: "boats", Dir: checkout}) {
		t.Fatalf("take: %d, %+v", code, made)
	}
	window.until("the Project with no offer", func(e event) bool { return len(e.Projects) == 2 && len(e.Offers) == 0 })
	if code := callAsWindow(t, p, http.MethodGet, "/api/agents", nil, &tree); code != http.StatusOK || !slices.Equal(tree.Agents[1].Repositories, []overview.Repository{{Key: harbourKey, Project: "boats", Dir: checkout}}) {
		t.Errorf("the Agent in the tree: %d, %+v", code, tree.Agents)
	}
	if list, err := NewClient(p).List(); err != nil || len(list) != 0 {
		t.Errorf("the sessions after the add: %+v, %v, want none", list, err)
	}
	for what, c := range map[string]struct {
		path string
		in   any
		want int
	}{
		"take what is no offer":     {"/api/offers/take", offers.Taking{Key: harbourKey, Way: offers.WayAdd, Dir: checkout}, http.StatusNotFound},
		"stop what does not run":    {"/api/offers/stop", stopOfferRequest{harbourKey}, http.StatusNotFound},
		"put away no plain key":     {"/api/offers/away", awayRequest{"../harbour", true}, http.StatusBadRequest},
		"a body that is not JSON's": {"/api/offers/take", "x", http.StatusBadRequest},
	} {
		if code := callAsWindow(t, p, http.MethodPost, c.path, c.in, nil); code != c.want {
			t.Errorf("%s: %d, want %d", what, code, c.want)
		}
	}
}

// TestAgentsTakeNoOffer: what a program on the Unix socket asks for is refused
// and changes nothing.
func TestAgentsTakeNoOffer(t *testing.T) {
	p, window, checkout := harbourCore(t)
	if code := callAsWindow(t, p, http.MethodGet, "/api/agents", nil, nil); code != http.StatusOK {
		t.Fatal(code)
	}
	window.until("the offer", func(e event) bool { return len(e.Offers) == 1 })
	before, _ := os.ReadDir(filepath.Dir(checkout))
	for path, in := range map[string]any{
		"/api/offers/take": offers.Taking{Key: harbourKey, Way: offers.WayAdd, Dir: checkout},
		"/api/offers/stop": stopOfferRequest{harbourKey},
		"/api/offers/away": awayRequest{harbourKey, true},
	} {
		if code := call(t, p, http.MethodPost, path, in, nil); code != http.StatusForbidden {
			t.Errorf("POST %s on the socket: %d, want 403", path, code)
		}
	}
	if after, _ := os.ReadDir(filepath.Dir(checkout)); len(after) != len(before) {
		t.Errorf("the folder has %d entries and had %d", len(after), len(before))
	}
	if o, err := NewClient(p).Projects(); err != nil || len(o.Projects) != 1 {
		t.Errorf("the Projects: %+v, %v", o.Projects, err)
	}
	if _, err := os.Stat(filepath.Join(p.Dir, "offers.json")); !os.IsNotExist(err) {
		t.Errorf("an offer was put away: %v", err)
	}
}

// TestNoOfferWithoutARegistry: a kalfa with no Agents, one of another time and
// one that prints something else give no offer, and the tree still answers.
func TestNoOfferWithoutARegistry(t *testing.T) {
	for what, says := range map[string]any{
		"an empty registry":       map[string]any{"schema": 2, "agents": []any{}},
		"a schema from later":     map[string]any{"schema": 99, "agents": []any{map[string]any{"name": "harbour", "store": harbourKey}}},
		"a text and no document":  "unknown command: agent",
		"an Agent with no store":  map[string]any{"schema": 2, "agents": []any{map[string]any{"name": "new"}}},
		"a key that is not plain": map[string]any{"schema": 2, "agents": []any{map[string]any{"name": "odd", "store": "github.com/acme/../harbour"}}},
	} {
		t.Run(what, func(t *testing.T) {
			p, window, _ := harbourCore(t)
			kalfaSays(t, p, "agent-list", says)
			if code := callAsWindow(t, p, http.MethodGet, "/api/agents?refresh=1", nil, nil); code != http.StatusOK {
				t.Fatalf("GET /api/agents: %d", code)
			}
			if _, err := NewClient(p).AddProject(gittest.Repo(t, filepath.Join(gittest.Dir(t), "lib")), ""); err != nil {
				t.Fatal(err)
			}
			if e := window.until("another Project", func(e event) bool { return len(e.Projects) == 2 }); len(e.Offers) != 0 {
				t.Errorf("the offers: %+v", e.Offers)
			}
		})
	}
}

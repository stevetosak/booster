package core

import (
	"net/http"
	"testing"

	"github.com/stevetosak/booster/internal/setup"
)

func TestTheSetupOverTheAPI(t *testing.T) {
	p, window, _ := harbourCore(t)
	read := func() (steps map[setup.StepID]setup.Step) {
		t.Helper()
		var state setup.State
		if code := callAsWindow(t, p, http.MethodGet, "/api/setup?renew=1", nil, &state); code != http.StatusOK || len(state.Tools) == 0 {
			t.Fatalf("GET /api/setup: %d, %+v", code, state)
		}
		steps = map[setup.StepID]setup.Step{}
		for _, s := range state.Steps {
			steps[s.ID] = s
		}
		return steps
	}
	if _, there := read()[setup.StepRepositories]; there {
		t.Error("a step for missing repositories before the registry names one")
	}
	if code := callAsWindow(t, p, http.MethodGet, "/api/agents", nil, nil); code != http.StatusOK {
		t.Fatal(code)
	}
	window.until("the offer", func(e event) bool { return len(e.Offers) == 1 })
	if steps := read(); !steps[setup.StepProjects].Done || steps[setup.StepRepositories].ID == "" || steps[setup.StepRepositories].Done {
		t.Errorf("the steps: %+v", steps)
	}
	if code := callAsWindow(t, p, http.MethodPost, "/api/setup/skip", skipRequest{setup.StepSession, true}, nil); code != http.StatusOK || !read()[setup.StepSession].Skipped {
		t.Errorf("skip: %d", code)
	}
	var first firstSetup
	if code := callAsWindow(t, p, http.MethodGet, "/api/setup/first", nil, &first); code != http.StatusOK || first.Opens {
		t.Errorf("with a Project: %d, %+v", code, first)
	}
	if code := callAsWindow(t, p, http.MethodPost, "/api/setup/end", endSetupRequest{setup.PutAway}, nil); code != http.StatusOK {
		t.Errorf("end: %d", code)
	}
	for path, in := range map[string]any{"/api/setup/skip": skipRequest{"coffee", true}, "/api/setup/end": endSetupRequest{"later"}} {
		if code := callAsWindow(t, p, http.MethodPost, path, in, nil); code != http.StatusBadRequest {
			t.Errorf("POST %s with what it does not know: %d", path, code)
		}
		if code := call(t, p, http.MethodPost, path, in, nil); code != http.StatusForbidden {
			t.Errorf("POST %s on the socket: %d, want 403", path, code)
		}
	}
}

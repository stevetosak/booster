package core

import (
	"net/http"
	"testing"

	"github.com/stevetosak/booster/internal/elsewhere"
)

// TestNoAgentGoesOnWithTheWorkOfAnotherMachine: the click is the Operator's yes, so it
// comes from the window. A core that takes no such work refuses it there too.
func TestNoAgentGoesOnWithTheWorkOfAnotherMachine(t *testing.T) {
	p, _, info := startCore(t)
	listen(t, info).until("the work of the other machines", func(e event) bool { return e.Type == "elsewhere" })
	var v elsewhere.View
	if code := call(t, p, http.MethodGet, "/api/elsewhere", nil, &v); code != http.StatusOK || v.Stand != "off" || v.Works == nil || v.Clicks == nil {
		t.Errorf("the list: %d, %+v", code, v)
	}
	click := continueRequest{Project: "github.com/pier/harbor", Task: "feat-tides"}
	if code := call(t, p, http.MethodPost, "/api/elsewhere/continue", click, nil); code != http.StatusForbidden {
		t.Errorf("a click over the agents' socket: %d", code)
	}
	if code := callAsWindow(t, p, http.MethodPost, "/api/elsewhere/continue", click, nil); code != http.StatusUnprocessableEntity {
		t.Errorf("a click where no work is taken: %d", code)
	}
}

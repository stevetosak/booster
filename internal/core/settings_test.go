package core

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestSettingsReachTheWindow changes the layout from a window and by hand,
// and resets it; each window gets the settings at once and at each change.
func TestSettingsReachTheWindow(t *testing.T) {
	dir := coreDir(t)
	p, _, info := startCoreAt(t, dir, func(any, string) {})
	l := listen(t, info)
	isSettings := func(want string) func(event) bool {
		return func(e event) bool { return e.Type == "settings" && string(e.Settings) == want && e.Fault == "" }
	}
	l.until("the settings at once", isSettings(`{}`))

	layout := json.RawMessage(`{"slots":{"rightBottom":["files"]}}`)
	if code := call(t, p, http.MethodPut, "/api/settings/layout", layout, nil); code != http.StatusOK {
		t.Fatalf("PUT the layout: %d", code)
	}
	l.until("the layout from a window", isSettings(`{"layout":{"slots":{"rightBottom":["files"]}}}`))

	var st struct{ Settings json.RawMessage }
	if code := call(t, p, http.MethodGet, "/api/settings", nil, &st); code != http.StatusOK || string(st.Settings) != `{"layout":{"slots":{"rightBottom":["files"]}}}` {
		t.Fatalf("GET the settings: %d %s", code, st.Settings)
	}
	if code := call(t, p, http.MethodPut, "/api/settings/layout", json.RawMessage(`{"size":{"left":5}}`), nil); code != http.StatusBadRequest {
		t.Fatalf("PUT a layout the schema refuses: %d; want 400", code)
	}

	file := filepath.Join(dir, "settings.json")
	if err := os.WriteFile(file, []byte(`{"layout": {"size": {"left": 5}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	e := l.until("the fault of a hand edit", func(e event) bool { return e.Type == "settings" && e.Fault != "" })
	if string(e.Settings) != `{"layout":{"slots":{"rightBottom":["files"]}}}` || !strings.Contains(e.Fault, "/layout/size/left") {
		t.Fatalf("a faulty hand edit: %s %q; want the last good settings and the fault's place", e.Settings, e.Fault)
	}
	if code := call(t, p, http.MethodDelete, "/api/settings/layout", nil, nil); code != http.StatusConflict {
		t.Fatalf("DELETE over a faulty file: %d; want 409", code)
	}

	if err := os.WriteFile(file, []byte(`{"layout": {"size": {"left": 300}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	l.until("the fixed hand edit", isSettings(`{"layout":{"size":{"left":300}}}`))
	if code := call(t, p, http.MethodDelete, "/api/settings/layout", nil, nil); code != http.StatusOK {
		t.Fatalf("DELETE the layout: %d", code)
	}
	l.until("the reset layout", isSettings(`{}`))
}

func TestTheSettingsSchemaIsServed(t *testing.T) {
	p, _, _ := startCoreAt(t, coreDir(t), func(any, string) {})
	var schema struct {
		Properties map[string]struct {
			Title string `json:"title"`
		} `json:"properties"`
	}
	if code := call(t, p, http.MethodGet, "/api/settings/schema", nil, &schema); code != http.StatusOK || schema.Properties["theme"].Title != "Theme" {
		t.Fatalf("GET the schema: %d %+v", code, schema.Properties["theme"])
	}
}

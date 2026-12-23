package settings

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/watch"
)

func open(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "settings.json")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.Close)
	return s, path
}

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// next waits for the next State, or fails.
func next(t *testing.T, states <-chan State) State {
	t.Helper()
	select {
	case st := <-states:
		return st
	case <-time.After(3 * time.Second):
		t.Fatal("no State came")
		return State{}
	}
}

// quiet checks that no State comes for a while.
func quiet(t *testing.T, states <-chan State) {
	t.Helper()
	select {
	case st := <-states:
		t.Fatalf("a State came: %s %q", st.Settings, st.Fault)
	case <-time.After(3 * watch.Settle):
	}
}

const layout = `{"slots":{"rightTop":["files"]},"size":{"left":300}}`

func TestNoFileIsEmpty(t *testing.T) {
	s, path := open(t)
	if st := s.State(); string(st.Settings) != "{}" || st.File != path || st.Fault != "" {
		t.Fatalf("State = %s %q %q; want the file's path", st.Settings, st.File, st.Fault)
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("a file was made before the first change: %v", err)
	}
}

func TestSetKeepsTheOtherKeysAndTheirOrder(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	write(t, path, `{"$schema": "./x.json",   "layout": {"size": {"left": 250}}}`)
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.Set("layout", json.RawMessage(layout)); err != nil {
		t.Fatal(err)
	}
	want := `{
  "$schema": "./x.json",
  "layout": {
    "slots": {
      "rightTop": [
        "files"
      ]
    },
    "size": {
      "left": 300
    }
  }
}
`
	if got := readFile(t, path); got != want {
		t.Fatalf("file =\n%s\nwant\n%s", got, want)
	}
	if err := s.Remove("layout"); err != nil {
		t.Fatal(err)
	}
	if got := readFile(t, path); got != "{\n  \"$schema\": \"./x.json\"\n}\n" {
		t.Fatalf("after Remove the file = %q", got)
	}
}

func TestSetRefusesWhatTheSchemaRefuses(t *testing.T) {
	s, path := open(t)
	for _, c := range []struct{ key, value, says string }{
		{"layout", `{"size":{"left":900}}`, "at '/layout/size/left'"},
		{"layout", `{"slots":{"middle":["files"]}}`, "middle"},
		{"layout", `{"open":{"agents":{"leftTop":7}}}`, "/layout/open/agents/leftTop"},
		{"layuot", `{}`, "layuot"},
		{"layout", `{"slots":`, "not JSON"},
	} {
		err := s.Set(c.key, json.RawMessage(c.value))
		if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), c.says) {
			t.Errorf("Set(%s, %s) = %v; want ErrInvalid that says %q", c.key, c.value, err, c.says)
		}
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("a refused change was written: %v", err)
	}
}

// A key the schema refuses is named at its own place, with what it may be,
// also when a fault of a later key follows.
func TestUnknownKeyIsNamedWhereItIs(t *testing.T) {
	s, _ := open(t)
	for _, c := range []struct{ value, says string }{
		{`{"slots":{"middle":["files"]},"size":{"left":900}}`,
			"at '/layout/slots': additional properties 'middle' not allowed; a key here is one of 'leftTop', 'leftBottom', 'rightTop', 'rightBottom', 'bottom'"},
		{`{"open":{"agents":{"middle":"files"}},"size":{"left":900}}`,
			"at '/layout/open/agents': additional properties 'middle' not allowed; a key here is one of 'leftTop', 'leftBottom', 'rightTop', 'rightBottom', 'bottom'"},
		{`{"open":{"desk":{}},"size":{"left":900}}`,
			"at '/layout/open': additional properties 'desk' not allowed; a key here is one of 'board', 'agents', 'code', 'notes', 'settings'"},
	} {
		err := s.Set("layout", json.RawMessage(c.value))
		if err == nil || !slices.ContainsFunc(strings.Split(err.Error(), "\n"), func(l string) bool { return strings.HasSuffix(l, c.says) }) {
			t.Errorf("Set(layout, %s) = %v; want a line %q", c.value, err, c.says)
		}
	}
	err := s.Set("layuot", json.RawMessage(`{}`))
	if err == nil || !strings.Contains(err.Error(), "additional properties 'layuot' not allowed; a key here is one of '$schema', 'theme', 'window.transparency', 'layout', 'sessions.kind'") {
		t.Errorf("Set(layuot) = %v; want the keys of the file", err)
	}
}

func TestHandEditIsTaken(t *testing.T) {
	s, path := open(t)
	states, stop := s.Subscribe()
	defer stop()
	next(t, states) // the State at once
	write(t, path, `{"layout":`+layout+`}`)
	st := next(t, states)
	if st.Fault != "" || string(st.Settings) != `{"layout":`+layout+`}` {
		t.Fatalf("State = %s %q", st.Settings, st.Fault)
	}
}

func TestFaultyHandEditKeepsTheLastGoodSettings(t *testing.T) {
	s, path := open(t)
	if err := s.Set("layout", json.RawMessage(layout)); err != nil {
		t.Fatal(err)
	}
	states, stop := s.Subscribe()
	defer stop()
	good := next(t, states)

	write(t, path, "{\n  \"layout\": {\"size\": {\"left\": 300,}}\n}\n")
	st := next(t, states)
	if string(st.Settings) != string(good.Settings) {
		t.Fatalf("a faulty file moved the settings to %s", st.Settings)
	}
	if !strings.Contains(st.Fault, "settings.json: line 2, column 35") {
		t.Fatalf("fault = %q; want its line and column", st.Fault)
	}

	write(t, path, `{"layout": {"size": {"left": 9000}}}`)
	if st = next(t, states); !strings.Contains(st.Fault, "maximum") || string(st.Settings) != string(good.Settings) {
		t.Fatalf("State = %s %q; want the schema's fault and the last good settings", st.Settings, st.Fault)
	}

	err := s.Set("layout", json.RawMessage(`{}`))
	if !errors.Is(err, ErrFaulty) {
		t.Fatalf("Set over a faulty file = %v; want ErrFaulty", err)
	}
	if got := readFile(t, path); got != `{"layout": {"size": {"left": 9000}}}` {
		t.Fatalf("the faulty file was written over: %q", got)
	}

	write(t, path, `{"layout": {"size": {"left": 400}}}`)
	if st = next(t, states); st.Fault != "" || string(st.Settings) != `{"layout":{"size":{"left":400}}}` {
		t.Fatalf("after the fix State = %s %q", st.Settings, st.Fault)
	}
}

// A hand edit just before a change from a window, which the watch has not
// reported yet, is not lost: the change starts from the file as it is.
func TestChangeStartsFromTheFileOnTheDisk(t *testing.T) {
	s, path := open(t)
	write(t, path, `{"$schema": "x"}`)
	if err := s.Set("layout", json.RawMessage(`{}`)); err != nil {
		t.Fatal(err)
	}
	if got := string(s.State().Settings); got != `{"$schema":"x","layout":{}}` {
		t.Fatalf("Settings = %s", got)
	}
}

func TestOwnWriteSendsOneState(t *testing.T) {
	s, _ := open(t)
	states, stop := s.Subscribe()
	defer stop()
	next(t, states)
	if err := s.Set("layout", json.RawMessage(layout)); err != nil {
		t.Fatal(err)
	}
	next(t, states)
	quiet(t, states) // the watch sees the write, and the same content
}

// The file is there before the watch starts: on macOS the watch compares lists
// of the folder, so a file that comes and goes between two lists is not seen.
func TestRemovedFileIsEmpty(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	write(t, path, `{"layout":`+layout+`}`)
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	states, stop := s.Subscribe()
	defer stop()
	next(t, states)
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if st := next(t, states); string(st.Settings) != "{}" || st.Fault != "" {
		t.Fatalf("State = %s %q", st.Settings, st.Fault)
	}
}

func TestOpenWithAFaultyFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	write(t, path, `[1, 2]`)
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if st := s.State(); string(st.Settings) != "{}" || !strings.Contains(st.Fault, "not a JSON object") {
		t.Fatalf("State = %s %q", st.Settings, st.Fault)
	}
}

func TestParseKeepsOrderAndValues(t *testing.T) {
	o, err := parse([]byte(` {"b": [1, 2], "a": {"x": "<&>"}, "b": 3} `))
	if err != nil {
		t.Fatal(err)
	}
	if got := string(o.compact()); got != `{"b":3,"a":{"x":"<&>"}}` {
		t.Fatalf("compact = %s", got)
	}
	for _, bad := range []string{`{"a": 1} {}`, `"text"`, `{"a" 1}`} {
		if _, err := parse([]byte(bad)); err == nil {
			t.Errorf("parse(%s) took it", bad)
		}
	}
}

func TestGetGivesTheDefaultUntilASettingIsSet(t *testing.T) {
	s, _ := open(t)
	if got := Get[int](s, "terminal.scrollback"); got != 10000 {
		t.Errorf("default scrollback = %d, want 10000", got)
	}
	if got := Get[string](s, "ask.effort"); got != "medium" {
		t.Errorf("default effort = %q, want medium", got)
	}
	if err := s.Set("ask.effort", json.RawMessage(`"high"`)); err != nil {
		t.Fatal(err)
	}
	if got := Get[string](s, "ask.effort"); got != "high" {
		t.Errorf("effort = %q, want high", got)
	}
	if err := s.Remove("ask.effort"); err != nil {
		t.Fatal(err)
	}
	if got := Get[string](s, "ask.effort"); got != "medium" {
		t.Errorf("effort after Remove = %q, want medium", got)
	}
}

func TestEachSettingOfTheSchemaHasATitleAGroupAndAValidDefault(t *testing.T) {
	var doc struct {
		Properties map[string]struct {
			Title   string          `json:"title"`
			Group   string          `json:"x-group"`
			Default json.RawMessage `json:"default"`
		} `json:"properties"`
	}
	if err := json.Unmarshal(schemaJSON, &doc); err != nil {
		t.Fatal(err)
	}
	for key, p := range doc.Properties {
		if key == "$schema" {
			continue
		}
		if p.Title == "" || p.Group == "" {
			t.Errorf("%s: title %q, group %q", key, p.Title, p.Group)
		}
		if p.Default == nil {
			continue // layout: its defaults are the window's
		}
		if _, err := read([]byte(`{"` + key + `": ` + string(p.Default) + `}`)); err != nil {
			t.Errorf("%s: the default %s is refused: %v", key, p.Default, err)
		}
	}
}

func TestAValueOutOfItsChoicesIsRefused(t *testing.T) {
	s, _ := open(t)
	for key, v := range map[string]string{"window.transparency": `101`, "ask.model": `"gpt"`, "terminal.fontSize": `90`, "editor.autosave": `"yes"`, "sessions.kind": `"bash"`} {
		if err := s.Set(key, json.RawMessage(v)); !errors.Is(err, ErrInvalid) {
			t.Errorf("Set(%s, %s) = %v, want ErrInvalid", key, v, err)
		}
	}
}

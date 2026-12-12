package theme

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

func open(t *testing.T) (*Store, string) {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "themes")
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.Close)
	return s, dir
}

func write(t *testing.T, dir, name, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func find(st State, id string) (Theme, bool) {
	for _, th := range st.Themes {
		if th.ID == id {
			return th, true
		}
	}
	return Theme{}, false
}

// roles are the keys that the schema names in one of its parts.
func roles(t *testing.T, part string) []string {
	t.Helper()
	var doc struct {
		Properties map[string]struct {
			Properties map[string]json.RawMessage `json:"properties"`
		} `json:"properties"`
	}
	if err := json.Unmarshal(schemaJSON, &doc); err != nil {
		t.Fatal(err)
	}
	var out []string
	for k := range doc.Properties[part].Properties {
		out = append(out, k)
	}
	return out
}

func TestEveryPresetHasEveryColour(t *testing.T) {
	s, _ := open(t)
	st := s.State()
	if len(st.Faults) != 0 {
		t.Fatalf("faults: %v", st.Faults)
	}
	for _, id := range presetOrder {
		th, ok := find(st, id)
		if !ok || th.Own {
			t.Fatalf("%s: found %v, own %v", id, ok, th.Own)
		}
		for part, got := range map[string]map[string]string{"colors": th.Colors, "terminal": th.Terminal, "syntax": th.Syntax} {
			for _, k := range roles(t, part) {
				if got[k] == "" {
					t.Errorf("%s: %s.%s has no colour", id, part, k)
				}
			}
		}
	}
}

// The page draws tokens.css before a theme comes, so tosak Dark must hold
// the same values, or the window changes colour as it starts.
func TestTosakDarkHasTheValuesOfTokensCSS(t *testing.T) {
	css, err := os.ReadFile("../../frontend/src/theme/tokens.css")
	if err != nil {
		t.Fatal(err)
	}
	th, err := resolve(Base, nil)
	if err != nil {
		t.Fatal(err)
	}
	token := regexp.MustCompile(`--(color|syn)-([a-z0-9-]+):\s*([^;]+);`)
	seen := 0
	for _, m := range token.FindAllStringSubmatch(string(css), -1) {
		part, name, value := th.Colors, m[2], strings.TrimSpace(m[3])
		if m[1] == "syn" {
			part = th.Syntax
		}
		want, named := part[name]
		if strings.HasPrefix(value, "var(") || strings.HasPrefix(value, "color-mix(") {
			if named {
				t.Errorf("%s: tokens.css derives it, but the theme names it", m[0])
			}
			continue // derived from other tokens, so it follows them
		}
		seen++
		if want != value {
			t.Errorf("--%s-%s: tokens.css %q, tosak-dark %q", m[1], name, value, want)
		}
	}
	if seen != len(th.Colors)+len(th.Syntax) {
		t.Errorf("tokens.css has %d colours, tosak-dark %d", seen, len(th.Colors)+len(th.Syntax))
	}
}

func TestAnOwnThemeChangesItsFromAndTheTerminalFollowsTheRoles(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "themes")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	write(t, dir, "mine.json", `{"name": "Mine", "from": "tosak-dusk", "colors": {"stop": "#ff0000"}, "terminal": {"blue": "#0000ff"}}`)
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	th, ok := find(s.State(), "mine")
	dusk, _ := find(s.State(), "tosak-dusk")
	if !ok || !th.Own || th.Name != "Mine" {
		t.Fatalf("mine: %v %+v", ok, th)
	}
	if th.Colors["stop"] != "#ff0000" || th.Colors["paper"] != dusk.Colors["paper"] {
		t.Errorf("colours: stop %s, paper %s (dusk %s)", th.Colors["stop"], th.Colors["paper"], dusk.Colors["paper"])
	}
	if th.Terminal["red"] != "#ff0000" || th.Terminal["blue"] != "#0000ff" {
		t.Errorf("terminal: red %s (follows stop), blue %s (named)", th.Terminal["red"], th.Terminal["blue"])
	}
}

func TestAFileThatIsNoThemeIsNamedWithItsFault(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "themes")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	write(t, dir, "broken.json", `{"name": `)
	write(t, dir, "colour.json", `{"name": "C", "colors": {"accent": "pink-ish"}}`)
	write(t, dir, "role.json", `{"name": "R", "colors": {"acent": "#fff"}}`)
	write(t, dir, "number.json", `{"name": "N", "colors": {"paper": 3}}`)
	write(t, dir, "lost.json", `{"name": "L", "from": "nowhere"}`)
	write(t, dir, "a.json", `{"name": "A", "from": "b"}`)
	write(t, dir, "b.json", `{"name": "B", "from": "a"}`)
	write(t, dir, "tosak-dusk.json", `{"name": "D"}`)
	write(t, dir, "notes.txt", `not a theme`)
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	st := s.State()
	if len(st.Themes) != len(presetOrder) {
		t.Errorf("themes: %d, want only the presets", len(st.Themes))
	}
	want := map[string]string{
		"a.json": "goes round", "b.json": "goes round", "broken.json": "unexpected end",
		"colour.json": "/colors/accent", "lost.json": "nowhere, which is no theme",
		"number.json": "at '/colors/paper'", "role.json": "'acent' not allowed", "tosak-dusk.json": "a preset has this name",
	}
	if len(st.Faults) != len(want) {
		t.Errorf("faults: %+v", st.Faults)
	}
	for _, f := range st.Faults {
		if !strings.Contains(f.Fault, want[f.File]) || want[f.File] == "" {
			t.Errorf("%s: %q, want it to say %q", f.File, f.Fault, want[f.File])
		}
	}
}

func TestMakeWritesAThemeAndAHandEditShows(t *testing.T) {
	s, dir := open(t)
	states, stop := s.Subscribe()
	defer stop()
	<-states
	id, err := s.Make("tosak-contrast", "My Dark!")
	if err != nil || id != "my-dark" {
		t.Fatalf("Make = %q, %v", id, err)
	}
	if id2, _ := s.Make("tosak-dark", "My dark"); id2 != "my-dark-2" {
		t.Errorf("the second Make = %q, want my-dark-2", id2)
	}
	if _, err := s.Make("nowhere", "X"); err == nil {
		t.Error("Make from a theme that does not exist")
	}
	contrast, _ := find(s.State(), "tosak-contrast")
	if th, ok := find(s.State(), "my-dark"); !ok || th.Colors["paper"] != contrast.Colors["paper"] {
		t.Fatalf("my-dark: %v %+v", ok, th)
	}
	b, _ := os.ReadFile(filepath.Join(dir, "my-dark.json"))
	if !strings.Contains(string(b), `"colors": {}`) || !strings.Contains(string(b), `"from": "tosak-contrast"`) {
		t.Errorf("the file:\n%s", b)
	}

	write(t, dir, "my-dark.json", `{"name": "My Dark!", "from": "tosak-contrast", "colors": {"accent": "#123456"}}`)
	deadline := time.After(3 * time.Second)
	for {
		select {
		case st := <-states:
			if th, _ := find(st, "my-dark"); th.Colors["accent"] == "#123456" {
				return
			}
		case <-deadline:
			t.Fatal("the hand edit did not show")
		}
	}
}

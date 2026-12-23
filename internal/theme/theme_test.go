package theme

import (
	"encoding/json"
	"fmt"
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
		if th.Ground != "dark" && th.Ground != "light" {
			t.Errorf("%s: the ground is %q", id, th.Ground)
		}
		for part, got := range map[string]map[string]string{"colors": th.Colors, "glass": th.Glass, "terminal": th.Terminal, "syntax": th.Syntax} {
			for _, k := range roles(t, part) {
				if got[k] == "" {
					t.Errorf("%s: %s.%s has no colour", id, part, k)
				}
			}
		}
	}
}

// The page draws tokens.css before a theme comes, so the base must hold the
// same values, or the window changes colour as it starts.
func TestTheBaseHasTheValuesOfTokensCSS(t *testing.T) {
	css, err := os.ReadFile("../../frontend/src/theme/tokens.css")
	if err != nil {
		t.Fatal(err)
	}
	th, err := resolve(Base, nil)
	if err != nil {
		t.Fatal(err)
	}
	parts := map[string]map[string]string{"color": th.Colors, "glass": th.Glass, "syn": th.Syntax}
	token := regexp.MustCompile(`--(color|glass|syn)-([a-z0-9-]+):\s*([^;]+);`)
	seen := 0
	for _, m := range token.FindAllStringSubmatch(string(css), -1) {
		name, value := m[2], strings.TrimSpace(m[3])
		want, named := parts[m[1]][name]
		if strings.HasPrefix(value, "var(") || strings.HasPrefix(value, "color-mix(") {
			continue // derived from other tokens, so it follows them
		}
		seen++
		if !named || want != value {
			t.Errorf("--%s-%s: tokens.css %q, %s %q", m[1], name, value, Base, want)
		}
	}
	if want := len(th.Colors) + len(th.Glass) - 1 + len(th.Syntax); seen != want { // the well follows from paper-deep
		t.Errorf("tokens.css has %d colours, %s %d", seen, Base, want)
	}
	if well := strings.ReplaceAll(th.Glass["well"], th.Colors["paper-deep"], "var(--color-paper-deep)"); !strings.Contains(string(css), "--glass-well: "+well+";") {
		t.Errorf("tokens.css has another well than %s", well)
	}
}

func TestAnOwnThemeChangesItsFromAndTheTerminalFollowsTheRoles(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "themes")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	write(t, dir, "mine.json", `{"name": "Mine", "from": "plum", "colors": {"stop": "#ff0000"}, "glass": {"ink": "#eeeeee"}, "terminal": {"blue": "#0000ff"}}`)
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	th, ok := find(s.State(), "mine")
	plum, _ := find(s.State(), "plum")
	if !ok || !th.Own || th.Name != "Mine" {
		t.Fatalf("mine: %v %+v", ok, th)
	}
	if th.Colors["stop"] != "#ff0000" || th.Colors["paper"] != plum.Colors["paper"] {
		t.Errorf("colours: stop %s, paper %s (plum %s)", th.Colors["stop"], th.Colors["paper"], plum.Colors["paper"])
	}
	if th.Glass["ink"] != "#eeeeee" || th.Glass["tint"] != plum.Glass["tint"] || th.Ground != "dark" {
		t.Errorf("glass: ink %s, tint %s (plum %s), ground %s", th.Glass["ink"], th.Glass["tint"], plum.Glass["tint"], th.Ground)
	}
	if want := fmt.Sprintf("color-mix(in oklab, %s %d%%, transparent)", plum.Colors["paper-deep"], wellStrength); th.Glass["well"] != want {
		t.Errorf("the well is %s, want %s", th.Glass["well"], want)
	}
	if th.Terminal["red"] != "#ff0000" || th.Terminal["blue"] != "#0000ff" {
		t.Errorf("terminal: red %s (follows stop), blue %s (named)", th.Terminal["red"], th.Terminal["blue"])
	}
}

// Themes made from a preset that booster no longer ships go on, on the base.
func TestAThemeFromAnEndedPresetChangesTheBase(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "themes")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	for _, id := range ended {
		write(t, dir, "from-"+id+".json", `{"name": "Mine", "from": "`+id+`", "colors": {"accent": "#ff00aa"}}`)
	}
	write(t, dir, "tosak-dusk.json", `{"name": "My own dusk", "colors": {"accent": "#00ff00"}}`)
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	st := s.State()
	if len(st.Faults) != 0 {
		t.Fatalf("faults: %+v", st.Faults)
	}
	base, _ := find(st, Base)
	for _, id := range ended {
		th, ok := find(st, "from-"+id)
		if !ok || th.Colors["paper"] != base.Colors["paper"] || th.Colors["accent"] != "#ff00aa" {
			t.Errorf("from %s: %v, accent %s", id, ok, th.Colors["accent"])
		}
	}
	if th, ok := find(st, "tosak-dusk"); !ok || !th.Own || th.Colors["accent"] != "#00ff00" {
		t.Errorf("a file with the name of an ended preset: %v %+v", ok, th)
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
	write(t, dir, "plum.json", `{"name": "D"}`)
	write(t, dir, "turned.json", `{"name": "T", "agent": {"tint": "#123456"}}`)
	write(t, dir, "ground.json", `{"name": "G", "ground": "grey"}`)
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
		"number.json": "at '/colors/paper'", "role.json": "'acent' not allowed", "plum.json": "a preset has this name",
		"turned.json": "/agent/tint", "ground.json": "/ground",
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
	id, err := s.Make("smoke", "My Dark!")
	if err != nil || id != "my-dark" {
		t.Fatalf("Make = %q, %v", id, err)
	}
	if id2, _ := s.Make(Base, "My dark"); id2 != "my-dark-2" {
		t.Errorf("the second Make = %q, want my-dark-2", id2)
	}
	if _, err := s.Make("nowhere", "X"); err == nil {
		t.Error("Make from a theme that does not exist")
	}
	smoke, _ := find(s.State(), "smoke")
	if th, ok := find(s.State(), "my-dark"); !ok || th.Colors["paper"] != smoke.Colors["paper"] {
		t.Fatalf("my-dark: %v %+v", ok, th)
	}
	b, _ := os.ReadFile(filepath.Join(dir, "my-dark.json"))
	if !strings.Contains(string(b), `"glass": {}`) || !strings.Contains(string(b), `"from": "smoke"`) {
		t.Errorf("the file:\n%s", b)
	}

	write(t, dir, "my-dark.json", `{"name": "My Dark!", "from": "smoke", "colors": {"accent": "#123456"}}`)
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

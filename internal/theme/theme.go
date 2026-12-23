// Package theme keeps booster's themes: the presets that ship with it and
// the Operator's own, one JSON file each in a folder that it watches. A theme
// has the colours of two grounds, the well and the glass round it. It names
// only what it changes; "from" names the theme it changes, and Base is the end
// of every chain. A window gets each theme with every colour resolved.
package theme

import (
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/schema"
	"github.com/stevetosak/booster/internal/watch"
)

// Base is the theme every chain ends at, and the one in use when the
// settings name none or one that has a fault.
const Base = "deep-water"

var (
	// ErrInvalid means a request for a theme that cannot be made.
	ErrInvalid = errors.New("invalid theme")
	// ErrUnknown means a theme that does not exist.
	ErrUnknown = errors.New("no such theme")
)

//go:embed schema.json
var schemaJSON []byte

var checker = schema.MustCompile("theme.schema.json", schemaJSON)

//go:embed presets/*.json
var presetFiles embed.FS

// presetOrder is the order of the presets in Settings.
var presetOrder = []string{Base, "agent-light", "smoke", "plum", "ember", "frost"}

// ended are the presets that booster had before these. An own theme that
// changes one of them changes Base now.
var ended = []string{"tosak-dark", "tosak-dusk", "tosak-contrast"}

// presets are the files that ship, by their id.
var presets = func() map[string]file {
	out := map[string]file{}
	for _, id := range presetOrder {
		b, err := presetFiles.ReadFile("presets/" + id + ".json")
		if err != nil {
			panic(fmt.Sprintf("theme: the preset %s: %v", id, err))
		}
		f, err := readFile(b)
		if err != nil {
			panic(fmt.Sprintf("theme: the preset %s: %v", id, err))
		}
		out[id] = f
	}
	return out
}()

// wellStrength is how much of paper-deep the well has, in %, when a theme does
// not name its well.
const wellStrength = 54

// terminalRoles are the roles that the terminal's colours follow when a
// theme does not name them.
var terminalRoles = map[string]string{
	"black": "paper-3", "red": "stop", "green": "ok", "yellow": "waiting",
	"blue": "git-modified", "magenta": "unsaved", "cyan": "working", "white": "ink-2",
	"brightBlack": "faint", "brightRed": "stop", "brightGreen": "ok", "brightYellow": "waiting",
	"brightBlue": "git-modified", "brightMagenta": "unsaved", "brightCyan": "working", "brightWhite": "ink",
}

// file is a theme as its file has it.
type file struct {
	Name     string            `json:"name"`
	From     string            `json:"from,omitempty"`
	Ground   string            `json:"ground,omitempty"`
	Colors   map[string]string `json:"colors,omitempty"`
	Glass    map[string]string `json:"glass,omitempty"`
	Agent    map[string]string `json:"agent,omitempty"`
	Terminal map[string]string `json:"terminal,omitempty"`
	Syntax   map[string]string `json:"syntax,omitempty"`
}

func readFile(b []byte) (file, error) {
	if err := json.Unmarshal(b, new(any)); err != nil {
		return file{}, err
	}
	// The check comes before the decoder: for a value of a wrong type, it names the place, not a Go type.
	if err := checker.Check(b); err != nil {
		return file{}, err
	}
	var f file
	if err := json.Unmarshal(b, &f); err != nil {
		return file{}, err
	}
	return f, nil
}

// Theme is a theme with every colour resolved.
type Theme struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Own  bool   `json:"own"` // a file of the Operator's, not a preset
	// Ground is how bright the desktop behind the glass is held: "dark" or "light".
	Ground string `json:"ground"`
	// Colors are the well's, the popups' and the island's.
	Colors map[string]string `json:"colors"`
	// Glass are the colours of what lies on the glass.
	Glass map[string]string `json:"glass"`
	// Agent is what of Glass changes while an Agent is on the screen, before
	// its hue is turned by the Agent's; most themes have none.
	Agent    map[string]string `json:"agent,omitempty"`
	Terminal map[string]string `json:"terminal"`
	Syntax   map[string]string `json:"syntax"`
}

// Fault is why a file of the folder is not a theme.
type Fault struct {
	File  string `json:"file"`
	Fault string `json:"fault"`
}

// State is what a window gets: the themes, the presets first, and the faults
// of the files that are not themes.
type State struct {
	Themes []Theme `json:"themes"`
	Faults []Fault `json:"faults,omitempty"`
}

// Store holds the themes of an instance and watches its folder.
type Store struct {
	dir   string
	watch *watch.Folder // nil when the folder cannot be watched

	mu    sync.Mutex
	state State
	subs  map[chan State]struct{}
}

// Open reads the themes in dir, which it makes when there is none, and
// starts to watch it.
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	s := &Store{dir: dir, subs: map[chan State]struct{}{}}
	s.state = s.read()
	w, err := watch.New(dir, isThemeFile, s.reread)
	if err != nil {
		log.Printf("theme: a hand edit in %s is seen only after a restart: %v", dir, err)
		return s, nil
	}
	s.watch = w
	return s, nil
}

// Close ends the watch.
func (s *Store) Close() {
	if s.watch != nil {
		s.watch.Close()
	}
}

// Dir is the folder of the Operator's themes.
func (s *Store) Dir() string { return s.dir }

// State gives the themes and the faults.
func (s *Store) State() State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state
}

// Subscribe gives the State and then each new one; a subscriber that falls
// behind gets only the newest. stop ends it.
func (s *Store) Subscribe() (states <-chan State, stop func()) {
	c := make(chan State, 1)
	s.mu.Lock()
	defer s.mu.Unlock()
	c <- s.state
	s.subs[c] = struct{}{}
	return c, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.subs, c)
	}
}

// Make writes a new theme of the Operator's that changes nothing yet of the
// theme from, named name, and gives its id: its file's name without .json.
func (s *Store) Make(from, name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", fmt.Errorf("%w: a theme needs a name", ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !slices.ContainsFunc(s.state.Themes, func(t Theme) bool { return t.ID == from }) {
		return "", fmt.Errorf("%w: %q", ErrUnknown, from)
	}
	id := s.freeID(slug(name))
	// Every part is there, empty, for the Operator to fill.
	made := struct {
		Name     string            `json:"name"`
		From     string            `json:"from"`
		Colors   map[string]string `json:"colors"`
		Glass    map[string]string `json:"glass"`
		Terminal map[string]string `json:"terminal"`
		Syntax   map[string]string `json:"syntax"`
	}{name, from, map[string]string{}, map[string]string{}, map[string]string{}, map[string]string{}}
	b, err := json.MarshalIndent(made, "", "  ")
	if err != nil {
		return "", err
	}
	if err := jsonfile.WriteBytes(filepath.Join(s.dir, id+".json"), append(b, '\n')); err != nil {
		return "", err
	}
	s.set(s.read())
	return id, nil
}

// freeID is id, or id with the first number after it that no theme and no
// file has. Called with s.mu held.
func (s *Store) freeID(id string) string {
	taken := func(c string) bool {
		if _, ok := presets[c]; ok {
			return true
		}
		_, err := os.Stat(filepath.Join(s.dir, c+".json"))
		return !errors.Is(err, fs.ErrNotExist)
	}
	if !taken(id) {
		return id
	}
	for n := 2; ; n++ {
		if c := fmt.Sprintf("%s-%d", id, n); !taken(c) {
			return c
		}
	}
}

var notSlug = regexp.MustCompile(`[^a-z0-9]+`)

// slug is a file name for a theme's name: "My Dark!" is my-dark.
func slug(name string) string {
	s := strings.Trim(notSlug.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if s == "" {
		return "my-theme"
	}
	return s
}

func isThemeFile(name string) bool {
	return strings.HasSuffix(name, ".json") && !strings.HasPrefix(name, ".")
}

// reread reads the folder again once the watch saw it change.
func (s *Store) reread() {
	st := s.read()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.set(st)
}

// set takes st and gives it to the subscribers when it changed. Called with
// s.mu held.
func (s *Store) set(st State) {
	old, _ := json.Marshal(s.state)
	now, _ := json.Marshal(st)
	if bytes.Equal(old, now) {
		return
	}
	s.state = st
	for c := range s.subs {
		select {
		case <-c:
		default:
		}
		c <- st
	}
}

// read reads the folder and resolves every theme.
func (s *Store) read() State {
	files := map[string]file{}
	var st State
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		st.Faults = append(st.Faults, Fault{File: s.dir, Fault: err.Error()})
	}
	for _, e := range entries {
		if e.IsDir() || !isThemeFile(e.Name()) {
			continue
		}
		id := strings.TrimSuffix(e.Name(), ".json")
		if _, ok := presets[id]; ok {
			st.Faults = append(st.Faults, Fault{File: e.Name(), Fault: "a preset has this name; give the file another"})
			continue
		}
		b, err := os.ReadFile(filepath.Join(s.dir, e.Name()))
		if err == nil {
			files[id], err = readFile(b)
		}
		if err != nil {
			st.Faults = append(st.Faults, Fault{File: e.Name(), Fault: err.Error()})
			delete(files, id)
		}
	}
	for _, id := range presetOrder {
		t, _ := resolve(id, files) // the presets resolve: a test proves it
		st.Themes = append(st.Themes, t)
	}
	own := make([]Theme, 0, len(files))
	for id := range files {
		t, err := resolve(id, files)
		if err != nil {
			st.Faults = append(st.Faults, Fault{File: id + ".json", Fault: err.Error()})
			continue
		}
		own = append(own, t)
	}
	slices.SortFunc(own, func(a, b Theme) int { return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)) })
	slices.SortFunc(st.Faults, func(a, b Fault) int { return strings.Compare(a.File, b.File) })
	st.Themes = append(st.Themes, own...)
	return st
}

// resolve gives the theme id with the colours of its chain of "from".
func resolve(id string, own map[string]file) (Theme, error) {
	var chain []file
	seen := map[string]bool{}
	for at := id; ; {
		if seen[at] {
			return Theme{}, fmt.Errorf("\"from\" goes round to %s", at)
		}
		seen[at] = true
		f, ok := own[at]
		if !ok && slices.Contains(ended, at) {
			at = Base
		}
		if !ok {
			f, ok = presets[at]
		}
		if !ok {
			return Theme{}, fmt.Errorf("\"from\" names %s, which is no theme", at)
		}
		chain = append(chain, f)
		if at == Base {
			break
		}
		at = f.From
		if at == "" {
			at = Base
		}
	}
	_, preset := presets[id]
	t := Theme{ID: id, Name: chain[0].Name, Own: !preset, Colors: map[string]string{}, Glass: map[string]string{}, Agent: map[string]string{}, Terminal: map[string]string{}, Syntax: map[string]string{}}
	for _, f := range slices.Backward(chain) { // the base first, the theme itself last
		if f.Ground != "" {
			t.Ground = f.Ground
		}
		maps.Copy(t.Colors, f.Colors)
		maps.Copy(t.Glass, f.Glass)
		maps.Copy(t.Agent, f.Agent)
		maps.Copy(t.Terminal, f.Terminal)
		maps.Copy(t.Syntax, f.Syntax)
	}
	if t.Glass["well"] == "" {
		t.Glass["well"] = fmt.Sprintf("color-mix(in oklab, %s %d%%, transparent)", t.Colors["paper-deep"], wellStrength)
	}
	for name, role := range terminalRoles {
		if _, ok := t.Terminal[name]; !ok {
			t.Terminal[name] = t.Colors[role]
		}
	}
	return t, nil
}

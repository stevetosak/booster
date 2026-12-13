package offers

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

// bench is the offers over a scratch folder: active holds the Projects, and
// remotes the bare repositories that the stand-in ssh serves.
type bench struct {
	*Offers
	t        *testing.T
	base     string
	active   string
	remotes  string
	projects *project.Registry
	agents   []kalfa.Agent
	changes  chan struct{}
}

func newBench(t *testing.T) *bench {
	t.Helper()
	gittest.Isolate(t)
	base := gittest.Dir(t)
	b := &bench{t: t, base: base, active: filepath.Join(base, "active"), remotes: filepath.Join(base, "remotes"), changes: make(chan struct{}, 1)}
	b.projects = project.NewRegistry(filepath.Join(base, "config", "projects.json"))
	for _, dir := range []string{b.active, b.remotes} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	b.open()
	return b
}

// open starts the offers again over the same files, as a new core does.
func (b *bench) open() {
	b.t.Helper()
	changed := func() {
		select {
		case b.changes <- struct{}{}:
		default:
		}
	}
	o, err := Open(Options{
		File: filepath.Join(b.base, "state", "offers.json"), Agents: func() []kalfa.Agent { return b.agents }, Projects: b.projects,
		Home: filepath.Join(b.base, "home"), Env: sshEnv(b.t, b.remotes), OnChange: changed, OnAdded: changed,
	})
	if err != nil {
		b.t.Fatal(err)
	}
	b.Offers = o
	b.t.Cleanup(o.Close)
}

// checkout makes a repository with that origin at dir below active.
func (b *bench) checkout(dir, origin string) string {
	b.t.Helper()
	at := gittest.Repo(b.t, filepath.Join(b.active, dir))
	gittest.Run(b.t, at, "remote", "add", "origin", origin)
	return at
}

func (b *bench) project(dir, origin string) string {
	b.t.Helper()
	at := b.checkout(dir, origin)
	if _, err := b.projects.Add(at, ""); err != nil {
		b.t.Fatal(err)
	}
	return at
}

func (b *bench) list() []Offer {
	b.t.Helper()
	o, err := b.projects.Overview()
	if err != nil {
		b.t.Fatal(err)
	}
	return b.List(o.Projects)
}

func (b *bench) plan(key, dir string, reach project.Reach) Plan {
	b.t.Helper()
	p, err := b.Plan(key, dir, reach)
	if err != nil {
		b.t.Fatal(err)
	}
	return p
}

func keysOf(offers []Offer) []string {
	out := []string{}
	for _, o := range offers {
		out = append(out, o.Key)
	}
	return out
}

func TestListHasWhatNoProjectHas(t *testing.T) {
	b := newBench(t)
	if got := b.list(); got == nil || len(got) != 0 {
		t.Fatalf("with no registry: %v, want an empty list", got)
	}
	b.project("app", "git@github.com:acme/app.git")
	away := b.project("crane", "git@github.com:acme/crane.git")
	if err := os.Rename(away, filepath.Join(b.base, "crane")); err != nil { // its disk is away
		t.Fatal(err)
	}
	b.agents = []kalfa.Agent{
		{Name: "app", Store: "github.com/acme/app", Repositories: []string{"github.com/acme/app"}},
		{Name: "harbour", Store: "github.com/acme/harbour", Repositories: []string{"github.com/acme/harbour", "github.com/acme/charts"}},
		{Name: "crane", Store: "github.com/acme/crane", Repositories: []string{"github.com/acme/crane"}},
		{Name: "pilot", Store: "github.com/acme/pilot", Repositories: []string{"github.com/acme/charts"}}, // its store is not in the list
		{Name: "new"}, // no store yet
		{Name: "odd", Store: "local/odd", Repositories: []string{"local/odd", "github.com/acme/..", "github.com/acme/--bare", "gitlab.com/acme/a/b"}},
	}
	want := []Offer{
		{Key: "github.com/acme/harbour", Agents: []string{"harbour"}},
		{Key: "github.com/acme/charts", Agents: []string{"harbour", "pilot"}},
		{Key: "github.com/acme/pilot", Agents: []string{"pilot"}},
	}
	slices.SortFunc(want[1:], func(a, b Offer) int { return strings.Compare(a.Key, b.Key) })
	got := b.list()
	slices.SortFunc(got[1:], func(a, b Offer) int { return strings.Compare(a.Key, b.Key) })
	if !reflect.DeepEqual(got, want) {
		t.Errorf("List:\n%+v, want\n%+v", got, want)
	}
}

func TestAnOfferPutAwayStaysAway(t *testing.T) {
	b := newBench(t)
	b.agents = []kalfa.Agent{{Name: "harbour", Store: "github.com/acme/harbour"}}
	if err := b.PutAway("github.com/acme/harbour", true); err != nil {
		t.Fatal(err)
	}
	b.open()
	if got := b.list(); len(got) != 1 || !got[0].Away {
		t.Fatalf("after a restart: %+v, want it away", got)
	}
	if err := b.PutAway("github.com/acme/harbour", false); err != nil {
		t.Fatal(err)
	}
	b.open()
	if got := b.list(); len(got) != 1 || got[0].Away {
		t.Fatalf("taken back, after a restart: %+v", got)
	}
	if err := b.PutAway("../harbour", true); !errors.Is(err, project.ErrInvalid) {
		t.Errorf("no plain key: %v", err)
	}
}

func TestPlanFindsACheckoutByItsKey(t *testing.T) {
	b := newBench(t)
	b.project("app", "git@github.com:acme/app.git")
	b.checkout("harbour", "git@github.com:other/harbour.git") // the name, and another key
	old := b.checkout("old-name", "https://github.com/Acme/Harbour.git")

	want := Plan{Key: "github.com/acme/harbour", Way: WayAdd, Dir: old, Name: "old-name"}
	if got := b.plan("github.com/acme/harbour", "", ""); got != want {
		t.Errorf("Plan = %+v, want %+v", got, want)
	}
	b.agents = []kalfa.Agent{{Name: "harbour", Store: "github.com/acme/harbour"}}
	p, err := b.Take(Taking{Key: want.Key, Way: WayAdd, Dir: old})
	if err != nil || p == nil || *p != (project.Project{Name: "old-name", Dir: old}) {
		t.Fatalf("Take = %+v, %v", p, err)
	}
	if got := b.list(); len(got) != 0 {
		t.Errorf("after the add: %+v", got)
	}
}

func TestPlanOfAClone(t *testing.T) {
	b := newBench(t)
	const key = "github.com/acme/harbour"
	home := filepath.Join(b.base, "home")
	if got, want := b.plan(key, "", ""), (Plan{Key: key, Way: WayClone, Dir: filepath.Join(home, "harbour"), Name: "harbour", Address: "https://github.com/acme/harbour.git", Reach: project.ReachHTTPS}); got != want {
		t.Errorf("with no Project: %+v, want %+v", got, want)
	}
	b.project("app", "ssh://git@forge.example:2222/acme/app.git")
	b.project("lib", "ssh://git@forge.example:2222/acme/lib.git")
	b.project("docs", "https://forge.example/acme/docs.git")
	elsewhere := gittest.Repo(t, filepath.Join(b.base, "elsewhere", "harbour"))
	for _, c := range []struct {
		key           string
		reach, wantBy project.Reach
		want          string
	}{
		{key, "", project.ReachSSH, "git@github.com:acme/harbour.git"}, // as the other hosts, in the usual form
		{key, project.ReachHTTPS, project.ReachHTTPS, "https://github.com/acme/harbour.git"},
		{"forge.example/acme/harbour", "", project.ReachSSH, "ssh://git@forge.example:2222/acme/harbour.git"},
		{"forge.example/acme/harbour", project.ReachHTTPS, project.ReachHTTPS, "https://forge.example/acme/harbour.git"},
	} {
		got := b.plan(c.key, "", c.reach)
		want := Plan{Key: c.key, Way: WayClone, Dir: filepath.Join(b.active, "harbour"), Name: "harbour", Address: c.want, Reach: c.wantBy}
		if got != want {
			t.Errorf("Plan(%s, %q) = %+v, want %+v", c.key, c.reach, got, want)
		}
	}

	file := filepath.Join(b.base, "a-file")
	link := filepath.Join(b.base, "a-link")
	empty := filepath.Join(b.base, "empty")
	if err := errors.Join(os.WriteFile(file, nil, 0o600), os.Symlink(filepath.Join(b.base, "nowhere"), link), os.Mkdir(empty, 0o755)); err != nil {
		t.Fatal(err)
	}
	for what, c := range map[string]struct{ dir, want string }{
		"an empty folder":         {empty, "is there already"},
		"a file":                  {file, "is there already"},
		"a link that leads away":  {link, "is there already"},
		"another repository":      {elsewhere, "is there already"},
		"a Project":               {filepath.Join(b.active, "lib"), "is in the Project lib"},
		"a folder in a Project":   {filepath.Join(b.active, "lib", "harbour"), "inside the repository"},
		"the name of a Project":   {filepath.Join(b.base, "new", "APP"), "in use"},
		"the folder of Projects":  {b.active, "is there already"},
		"a way up to a Project":   {filepath.Join(b.active, "x", "..", "lib"), "is in the Project lib"},
		"the root of all folders": {"/", "is there already"},
	} {
		if got := b.plan(key, c.dir, ""); !strings.Contains(got.Refused, c.want) {
			t.Errorf("%s: %+v, want it refused with %q", what, got, c.want)
		}
	}
	for what, call := range map[string]func() (Plan, error){
		"a relative folder":    func() (Plan, error) { return b.Plan(key, "harbour", "") },
		"no plain key":         func() (Plan, error) { return b.Plan("github.com/acme/..", "", "") },
		"an unknown way there": func() (Plan, error) { return b.Plan(key, "", "ext") },
	} {
		if got, err := call(); !errors.Is(err, project.ErrInvalid) {
			t.Errorf("%s: %+v, %v", what, got, err)
		}
	}
}

func TestTakeRefusesWhatIsNoOffer(t *testing.T) {
	b := newBench(t)
	b.project("app", "git@github.com:acme/app.git")
	b.agents = []kalfa.Agent{{Name: "app", Store: "github.com/acme/app", Repositories: []string{"github.com/acme/app", "github.com/acme/harbour", "github.com/acme/../../x"}}}
	dir := filepath.Join(b.active, "harbour")
	for what, c := range map[string]struct {
		t    Taking
		want error
	}{
		"a repository of no Agent":     {Taking{Key: "github.com/acme/other", Way: WayClone, Dir: dir}, project.ErrNotFound},
		"one that is a Project":        {Taking{Key: "github.com/acme/app", Way: WayClone, Dir: dir}, project.ErrNotFound},
		"no plain key":                 {Taking{Key: "github.com/acme/../../x", Way: WayClone, Dir: dir}, project.ErrNotFound},
		"no folder":                    {Taking{Key: "github.com/acme/harbour", Way: WayClone}, project.ErrInvalid},
		"a relative folder":            {Taking{Key: "github.com/acme/harbour", Way: WayClone, Dir: "harbour"}, project.ErrInvalid},
		"a folder that is there":       {Taking{Key: "github.com/acme/harbour", Way: WayClone, Dir: b.active}, project.ErrInvalid},
		"another way than it was told": {Taking{Key: "github.com/acme/harbour", Way: WayAdd, Dir: dir}, project.ErrConflict},
	} {
		if p, err := b.Take(c.t); !errors.Is(err, c.want) {
			t.Errorf("%s: %+v, %v, want %v", what, p, err, c.want)
		}
	}
	if names := entries(t, b.active); !slices.Equal(names, []string{"app"}) {
		t.Errorf("the folder of the Projects has %v", names)
	}
}

func entries(t *testing.T, dir string) []string {
	t.Helper()
	list, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	out := []string{}
	for _, e := range list {
		out = append(out, e.Name())
	}
	return out
}

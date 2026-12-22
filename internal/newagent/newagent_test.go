package newagent

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/github"
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/kalfasetup"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

const standInKalfa = `#!/bin/sh
here=$(dirname "$0")
dry=""; name=""; prev=""
for a in "$@"; do
  [ "$a" = "--dry-run" ] && dry=1
  [ "$prev" = "--name" ] && name=$a
  prev=$a
done
refuse() { echo "{\"schema\":2,\"written\":false,\"refused\":{\"reason\":\"$1\",\"message\":\"$2\"}}"; echo "kalfa: $2" >&2; exit 1; }
case "$1 $2" in
"setup init")
  [ -e .git ] || { echo "kalfa: no repository here" >&2; exit 1; }
  printf 'write kalfa.yaml (commit it):\n  schema: 1\n'; [ -n "$dry" ] || echo "schema: 1" > kalfa.yaml
  grep -qs '^.kalfa/$' .gitignore || { echo 'add .kalfa/ to .gitignore (commit it)'; [ -n "$dry" ] || echo ".kalfa/" >> .gitignore; }
  if [ -f AGENTS.md ] && [ -f CLAUDE.md ]; then
    echo 'import AGENTS.md at the top of CLAUDE.md (commit it)'
    [ -n "$dry" ] || { printf '@AGENTS.md\n\n' | cat - CLAUDE.md > "$here/claude"; cp "$here/claude" CLAUDE.md; }
  fi
  printf '\nModules\nOn in every repository of this machine: agents\n' ;;
"agents list")
  list=$(while read -r n k; do printf '{"name":"%s","store":"%s","systems":[]},' "$n" "$k"; done < "$here/registry")
  echo "{\"schema\":2,\"agents\":[${list%,}],\"problems\":[]}" ;;
"agents add")
  key=$(git -C "$3" remote get-url origin 2>/dev/null | sed -n 's#^git@\([^:]*\):\(.*\)\.git$#\1/\2#p')
  shared=true; [ -n "$key" ] || { shared=false; key=local/$(basename "$3"); }
  name=${name:-$(basename "$3")}
  grep -q " $key$" "$here/registry" && refuse owned "$key has an owner already"
  grep -q "^$name " "$here/registry" && refuse name-taken "another Agent has the name $name"
  written=false; [ -n "$dry" ] || { written=true; echo "$name $key" >> "$here/registry"; }
  echo "{\"schema\":2,\"written\":$written,\"agent\":{\"name\":\"$name\",\"store\":\"$key\",\"systems\":[]},\"shared\":$shared,\"notes\":[\"$key no longer fits once it gets a remote\"]}" ;;
*) echo "kalfa $1: there is no command '$2'" >&2; exit 2 ;;
esac
`

type opened struct{ agent, prompt string }

type harbour struct {
	*Maker
	t        *testing.T
	root     string
	registry string
	bin      string
	projects *project.Registry
	opened   []opened
	lives    bool
	refuses  error
}

func newHarbour(t *testing.T, registry string) *harbour {
	t.Helper()
	gittest.Isolate(t)
	bin := gittest.Dir(t)
	write(t, filepath.Join(bin, "kalfa"), standInKalfa)
	write(t, filepath.Join(bin, "registry"), registry)
	h := harbourWith(t, &kalfa.Client{Command: filepath.Join(bin, "kalfa")})
	h.registry, h.bin = filepath.Join(bin, "registry"), bin
	return h
}

func harbourWith(t *testing.T, client *kalfa.Client) *harbour {
	t.Helper()
	h := &harbour{t: t, root: gittest.Dir(t), projects: project.NewRegistry(filepath.Join(t.TempDir(), "projects.json"))}
	kalfas := kalfasetup.New(kalfasetup.Options{Kalfa: client, Projects: h.projects, Changed: func(kalfa.Agent, bool) {}})
	brought, err := offers.Open(offers.Options{File: filepath.Join(t.TempDir(), "offers.json"), Agents: func() []kalfa.Agent { return nil }, Projects: h.projects, Home: h.root, Env: client.Env})
	if err != nil {
		t.Fatal(err)
	}
	h.Maker = New(Options{
		GitHub: &github.Client{Command: filepath.Join(filepath.Dir(client.Command), "gh"), Env: client.Env}, Offers: brought,
		Projects: h.projects, Kalfa: client, MakeAgent: kalfas.MakeAgent, Env: client.Env,
		Lives: func(string) bool { return h.lives },
		Open: func(_ context.Context, agent string, _ session.Size, prompt string) (session.Info, error) {
			if h.refuses != nil {
				return session.Info{}, h.refuses
			}
			h.opened = append(h.opened, opened{agent, prompt})
			return session.Info{ID: "s1", KalfaAgent: agent}, nil
		},
	})
	return h
}

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o755); err != nil {
		t.Fatal(err)
	}
}

func (h *harbour) planOf(dir, name string) Plan {
	h.t.Helper()
	p, err := h.Plan(context.Background(), Wish{Dir: dir, Name: name})
	if err != nil {
		h.t.Fatal(err)
	}
	return p
}

func (h *harbour) make(dir, about string, shown []Step) Outcome {
	h.t.Helper()
	out, err := h.Make(context.Background(), Wish{Dir: dir, About: about, Shown: shown})
	if err != nil {
		h.t.Fatal(err)
	}
	return out
}

func due(p Plan) (ids []StepID) {
	for _, s := range p.Steps {
		if !s.Done {
			ids = append(ids, s.ID)
		}
	}
	return ids
}

func (h *harbour) names() (projects []string, agents string) {
	h.t.Helper()
	list, err := h.projects.List()
	if err != nil {
		h.t.Fatal(err)
	}
	for _, p := range list {
		projects = append(projects, p.Name)
	}
	text, _ := os.ReadFile(h.registry)
	return projects, strings.TrimSpace(string(text))
}

func committed(t *testing.T, dir string) string {
	t.Helper()
	return strings.Join(strings.Fields(gittest.Run(t, dir, "show", "--format=", "--name-only", "HEAD")), " ")
}

var everyStep = []StepID{Folder, Repository, Setup, Commit, Project, Agent, Session}

func TestANewFolderBecomesAnAgent(t *testing.T) {
	h := newHarbour(t, "")
	dir := filepath.Join(h.root, "code", "pier")
	plan := h.planOf(dir, "")
	if !slices.Equal(due(plan), everyStep) || plan.Name != "pier" || plan.Refused != nil {
		t.Fatalf("the plan: %+v", plan)
	}
	text := ""
	for _, s := range plan.Steps {
		text += s.Says + "\n" + strings.Join(s.Notes, "\n") + "\n"
	}
	for _, says := range []string{"Makes the folder " + dir, "write kalfa.yaml", "add .kalfa/ to .gitignore", "first commit, with kalfa.yaml and .gitignore and nothing else", "on this machine only"} {
		if !strings.Contains(text, says) {
			t.Errorf("the plan does not say %q:\n%s", says, text)
		}
	}
	if _, err := os.Stat(filepath.Dir(dir)); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("a plan made something: %v", err)
	}

	out := h.make(dir, "  My sailing log.\n", plan.Steps)
	if out.Failed != "" || out.Why != "" || out.Session == nil || out.Agent == nil || out.Agent.Agent.Name != "pier" {
		t.Fatalf("the outcome: %+v", out)
	}
	if got := committed(t, dir); got != ".gitignore kalfa.yaml" {
		t.Errorf("the first commit has %q", got)
	}
	if left := gittest.Run(t, dir, "status", "--porcelain"); left != "" {
		t.Errorf("left after the commit: %q", left)
	}
	if projects, agents := h.names(); !slices.Equal(projects, []string{"pier"}) || agents != "pier local/pier" {
		t.Errorf("Projects %v, Agents %q", projects, agents)
	}
	if len(h.opened) != 1 || h.opened[0].agent != "pier" || !strings.Contains(h.opened[0].prompt, "\n\nMy sailing log.\n\n") || !strings.Contains(h.opened[0].prompt, "the stack and the first docs") {
		t.Errorf("the main session: %q", h.opened)
	}
}

func TestTheWorkInAnExistingRepositoryStaysOutOfTheCommit(t *testing.T) {
	h := newHarbour(t, "")
	dir := gittest.Repo(t, filepath.Join(h.root, "pier"))
	write(t, filepath.Join(dir, "log.md"), "one\n")
	write(t, filepath.Join(dir, ".gitignore"), "tmp/\n")
	write(t, filepath.Join(dir, "AGENTS.md"), "rules\n")
	write(t, filepath.Join(dir, "CLAUDE.md"), "more rules\n")
	gittest.Run(t, dir, "add", ".")
	gittest.Run(t, dir, "commit", "-q", "-m", "log")
	write(t, filepath.Join(dir, "log.md"), "one\ntwo\n")
	write(t, filepath.Join(dir, ".gitignore"), "tmp/\nmine/\n")
	write(t, filepath.Join(dir, "staged.md"), "staged\n")
	gittest.Run(t, dir, "add", "staged.md")

	plan := h.planOf(dir, "")
	if want := []StepID{Setup, Commit, Project, Agent, Session}; !slices.Equal(due(plan), want) {
		t.Fatalf("the steps to do: %v", due(plan))
	}
	says := plan.Steps[3]
	if says.Says != "Commits kalfa.yaml and CLAUDE.md on the branch main, and nothing else" || len(says.Notes) != 1 || !strings.HasPrefix(says.Notes[0], ".gitignore had changes of yours") {
		t.Errorf("the commit says %+v", says)
	}
	if out := h.make(dir, "", plan.Steps); out.Failed != "" || out.Why != "" {
		t.Fatalf("the outcome: %+v", out)
	}
	if got := committed(t, dir); got != "CLAUDE.md kalfa.yaml" {
		t.Errorf("the commit has %q", got)
	}
	if got := gittest.Run(t, dir, "status", "--porcelain"); got != " M .gitignore\n M log.md\nA  staged.md\n" {
		t.Errorf("the work after it: %q", got)
	}
	if len(h.opened) != 1 || h.opened[0].prompt != "" {
		t.Errorf("a session with no text has a prompt: %q", h.opened)
	}
}

func TestAFolderWithFilesAndNoRepository(t *testing.T) {
	h := newHarbour(t, "")
	dir := filepath.Join(h.root, "pier")
	write(t, filepath.Join(dir, "AGENTS.md"), "rules\n")
	write(t, filepath.Join(dir, "CLAUDE.md"), "more rules\n")
	write(t, filepath.Join(dir, "docs", "log.md"), "one\n")
	plan := h.planOf(dir, "keeper")
	if !slices.Equal(due(plan), everyStep[1:]) || plan.Name != "keeper" || !strings.HasSuffix(plan.Steps[2].Notes[0], "; import AGENTS.md at the top of CLAUDE.md") {
		t.Fatalf("the plan: %+v", plan)
	}
	if text, _ := os.ReadFile(filepath.Join(dir, "CLAUDE.md")); isThere(filepath.Join(dir, ".git")) || string(text) != "more rules\n" {
		t.Fatalf("a plan changed the folder")
	}
	out, err := h.Make(context.Background(), Wish{Dir: dir, Name: "keeper", About: "The log", Shown: plan.Steps})
	if err != nil || out.Failed != "" || out.Why != "" {
		t.Fatalf("the outcome: %+v, %v", out, err)
	}
	if got := committed(t, dir); got != ".gitignore kalfa.yaml" {
		t.Errorf("the commit has %q", got)
	}
	if !strings.Contains(h.opened[0].prompt, "Read the repository first") {
		t.Errorf("the prompt: %q", h.opened[0].prompt)
	}
}

func TestACommitThatIsStoppedKeepsWhatIsDoneAndGoesOn(t *testing.T) {
	h := newHarbour(t, "")
	dir := gittest.Repo(t, filepath.Join(h.root, "pier"))
	write(t, filepath.Join(dir, "AGENTS.md"), "rules\n")
	write(t, filepath.Join(dir, "CLAUDE.md"), "more rules\n")
	hook := filepath.Join(dir, ".git", "hooks", "pre-commit")
	write(t, hook, "#!/bin/sh\necho 'no identity here'\nexit 1\n")
	out := h.make(dir, "The log", h.planOf(dir, "").Steps)
	if out.Failed != Commit || !strings.Contains(out.Why, "no identity here") || out.Session != nil {
		t.Fatalf("the outcome: %+v", out)
	}
	if want := []StepID{Commit, Project, Agent, Session}; !slices.Equal(due(out.Plan), want) {
		t.Errorf("the steps that are left: %v", due(out.Plan))
	}
	if says := out.Plan.Steps[3]; !strings.Contains(says.Says, "kalfa.yaml and .gitignore on") || len(says.Notes) != 1 || !strings.HasPrefix(says.Notes[0], "CLAUDE.md had changes of yours") {
		t.Errorf("the commit of the second try says %+v", says)
	}
	if projects, agents := h.names(); len(projects) != 0 || agents != "" || len(h.opened) != 0 {
		t.Errorf("the steps after it ran: %v, %q, %v", projects, agents, h.opened)
	}
	if err := os.Remove(hook); err != nil {
		t.Fatal(err)
	}
	if out = h.make(dir, "The log", out.Plan.Steps); out.Failed != "" || out.Why != "" || len(h.opened) != 1 {
		t.Fatalf("the second try: %+v", out)
	}
	if got := committed(t, dir); got != ".gitignore kalfa.yaml" {
		t.Errorf("the commit has %q", got)
	}
}

func TestASessionThatDoesNotStartIsTriedAgainWithItsPrompt(t *testing.T) {
	h := newHarbour(t, "")
	h.refuses = errors.New("no claude")
	dir := filepath.Join(h.root, "pier")
	out := h.make(dir, "The log", h.planOf(dir, "").Steps)
	if out.Failed != Session || out.Why != "no claude" || out.Agent == nil || !out.Plan.Owned || !slices.Equal(due(out.Plan), []StepID{Session}) {
		t.Fatalf("the outcome: %+v", out)
	}
	h.refuses = nil
	if out = h.make(dir, "The log", out.Plan.Steps); out.Failed != "" || len(h.opened) != 1 || !strings.Contains(h.opened[0].prompt, "the first docs") {
		t.Errorf("the second try: %+v, %q", out, h.opened)
	}
}

func TestNothingIsDoneThatWasNotShown(t *testing.T) {
	h := newHarbour(t, "")
	dir := filepath.Join(h.root, "pier")
	shown := h.planOf(dir, "").Steps
	write(t, filepath.Join(dir, "log.md"), "one\n")
	out := h.make(dir, "", shown)
	if out.Failed != "" || out.Why == "" || !slices.Equal(due(out.Plan), everyStep[1:]) {
		t.Errorf("the outcome: %+v", out)
	}
	if isThere(filepath.Join(dir, ".git")) {
		t.Error("a repository was made")
	}
}

func TestWhatIsRefusedAndWhy(t *testing.T) {
	h := newHarbour(t, "pier local/other\nreef local/reef\nshoal local/shoal\n")
	adrift := gittest.Repo(t, filepath.Join(h.root, "adrift"))
	gittest.Run(t, adrift, "checkout", "-q", "--detach")
	gittest.Repo(t, filepath.Join(h.root, "reef"))
	for _, c := range []struct {
		dir   string
		field Field
		says  string
	}{
		{"pier", FieldName, "another Agent has the name pier"},
		{"adrift", FieldFolder, "on no branch"},
		{"shoal", FieldFolder, "The Agent shoal has a repository with this folder name"},
		{"reef/inside", FieldFolder, "is inside the repository"},
		{"", FieldFolder, "holds repositories"},
	} {
		plan := h.planOf(filepath.Join(h.root, c.dir), "")
		if plan.Refused == nil || plan.Refused.Field != c.field || !strings.Contains(plan.Refused.Says, c.says) {
			t.Errorf("%q: %+v", c.dir, plan.Refused)
		}
		if out := h.make(filepath.Join(h.root, c.dir), "", plan.Steps); out.Why == "" || out.Session != nil {
			t.Errorf("%q was made: %+v", c.dir, out)
		}
	}
	if plan := h.planOf(filepath.Join(h.root, "reef"), ""); !plan.Owned || plan.Name != "reef" || !slices.Equal(due(plan), []StepID{Project, Session}) {
		t.Errorf("a repository with an Agent: %+v", plan)
	}
	for _, w := range []Wish{
		{Dir: "pier"},
		{Dir: h.root + "/a\nb/pier"},
		{},
		{Dir: h.root + "/new", Name: "--dry-run"},
		{Dir: h.root + "/new", GitHub: "public"},
		{Dir: h.root + "/new", From: "sailor/pier\n--upload-pack=x"},
		{Dir: h.root + "/new", About: "a\x1b[31m"},
		{Dir: h.root + "/new", About: "a\x00b"},
		{Dir: h.root + "/new", About: strings.Repeat("a", maxAbout+1)},
	} {
		if _, err := h.Make(context.Background(), w); !errors.Is(err, project.ErrInvalid) {
			t.Errorf("%.40q, %q, %.10q: %v, want ErrInvalid", w.Dir, w.Name, w.About, err)
		}
	}
}

func TestWithTheRealKalfa(t *testing.T) {
	program := os.Getenv("BOOSTER_TEST_KALFA")
	if program == "" {
		t.Skip("BOOSTER_TEST_KALFA names no kalfa")
	}
	gittest.Isolate(t)
	home := gittest.Dir(t)
	write(t, filepath.Join(home, "bin", "kalfa"), "#!/bin/sh\nexec node '"+program+"' \"$@\"\n")
	env := []string{"HOME=" + home, "PATH=" + os.Getenv("PATH"), "GIT_CONFIG_GLOBAL=" + os.DevNull, "GIT_CONFIG_NOSYSTEM=1",
		"GIT_AUTHOR_NAME=a", "GIT_AUTHOR_EMAIL=a@booster.invalid", "GIT_COMMITTER_NAME=a", "GIT_COMMITTER_EMAIL=a@booster.invalid"}
	h := harbourWith(t, &kalfa.Client{Command: filepath.Join(home, "bin", "kalfa"), Env: env})
	dir := filepath.Join(h.root, "pier")
	write(t, filepath.Join(dir, "AGENTS.md"), "rules\n")
	write(t, filepath.Join(dir, "CLAUDE.md"), "more rules\n")
	plan := h.planOf(dir, "")
	if !slices.Equal(due(plan), everyStep[1:]) || strings.Count(plan.Steps[2].Notes[0], ";") != 2 {
		t.Fatalf("the plan: %+v", plan)
	}
	if out := h.make(dir, "The log", plan.Steps); out.Failed != "" || out.Why != "" || out.Agent.Agent.Store != "local/pier" {
		t.Fatalf("the outcome: %+v", out)
	}
	if got := committed(t, dir); got != ".gitignore kalfa.yaml" {
		t.Errorf("the commit has %q", got)
	}
	if plan = h.planOf(dir, ""); !plan.Owned || plan.Name != "pier" || !slices.Equal(due(plan), []StepID{Session}) {
		t.Errorf("the plan after it: %+v", plan)
	}
}

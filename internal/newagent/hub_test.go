package newagent

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/gittest"
)

func newHub(t *testing.T, registry string) *harbour {
	t.Helper()
	h := newHarbour(t, registry)
	for _, name := range []string{"gh", "ssh"} {
		script, err := os.ReadFile(filepath.Join("..", "github", "testdata", name+"-stand-in.sh"))
		if err != nil {
			t.Fatal(err)
		}
		write(t, filepath.Join(h.bin, name), string(script))
	}
	config := filepath.Join(h.bin, "gitconfig")
	write(t, config, "[init]\n\tdefaultBranch = trunk\n")
	t.Setenv("GIT_CONFIG_GLOBAL", config)
	t.Setenv("PATH", h.bin+":"+os.Getenv("PATH"))
	t.Setenv("GIT_SSH_COMMAND", "ssh")
	t.Setenv("GIT_SSH", "")
	return h
}

func (h *harbour) mood(of, mood string) { write(h.t, filepath.Join(h.bin, of+"-mood"), mood) }

func (h *harbour) onHub(name string) string {
	return filepath.Join(h.bin, "hub", strings.ToLower(name)+".git")
}

func (h *harbour) repo(dir string) string {
	h.t.Helper()
	gittest.Repo(h.t, dir)
	gittest.Run(h.t, dir, "branch", "-q", "-m", "trunk")
	return dir
}

func (h *harbour) serve(name string, files map[string]string) string {
	h.t.Helper()
	bare := h.onHub(name)
	if err := os.MkdirAll(filepath.Dir(bare), 0o755); err != nil {
		h.t.Fatal(err)
	}
	if files == nil {
		gittest.Run(h.t, h.bin, "init", "-q", "--bare", "-b", "trunk", bare)
		return bare
	}
	work := h.repo(filepath.Join(gittest.Dir(h.t), "work"))
	for file, text := range files {
		write(h.t, filepath.Join(work, file), text)
	}
	gittest.Run(h.t, work, "add", ".")
	gittest.Run(h.t, work, "commit", "-q", "-m", "files")
	gittest.Run(h.t, h.bin, "clone", "-q", "--bare", work, bare)
	return bare
}

func (h *harbour) calls(of string) (n int) {
	text, _ := os.ReadFile(filepath.Join(h.bin, "gh.log"))
	return strings.Count(string(text), of)
}

func (h *harbour) wish(w Wish) Plan {
	h.t.Helper()
	p, err := h.Plan(context.Background(), w)
	if err != nil {
		h.t.Fatal(err)
	}
	return p
}

func (h *harbour) yes(w Wish) Outcome {
	h.t.Helper()
	w.Shown = h.wish(w).Steps
	out, err := h.Make(context.Background(), w)
	if err != nil {
		h.t.Fatal(err)
	}
	return out
}

func stepOf(p Plan, id StepID) Step {
	i := slices.IndexFunc(p.Steps, func(s Step) bool { return s.ID == id })
	if i < 0 {
		return Step{}
	}
	return p.Steps[i]
}

func refs(t *testing.T, bare string) string {
	t.Helper()
	return strings.Join(strings.Fields(gittest.Run(t, bare, "for-each-ref", "--format=%(refname)")), " ")
}

var withHub = []StepID{Folder, Repository, Setup, Commit, Project, Remote, Push, Agent, Session}

func TestANewFolderGetsItsPrivateRepositoryBeforeItsAgent(t *testing.T) {
	h := newHub(t, "")
	dir := filepath.Join(h.root, "code", "pier")
	plan := h.wish(Wish{Dir: dir})
	if !slices.Equal(due(plan), withHub) || plan.GitHub == nil || *plan.GitHub != (GitHub{On: true, Can: true, Owner: "sailor", Name: "pier"}) {
		t.Fatalf("the plan: %+v, %+v", plan, plan.GitHub)
	}
	if got := stepOf(plan, Remote).Says + " | " + stepOf(plan, Push).Says + " | " + stepOf(plan, Agent).Says; got != "Makes the private repository sailor/pier on GitHub | Pushes the commit of the setup to it, and nothing else | Adds the Agent pier to kalfa's list, for github.com/sailor/pier" {
		t.Errorf("the steps say %s", got)
	}
	if isThere(h.onHub("sailor/pier")) || h.calls("repo create") != 0 {
		t.Fatal("a plan made the repository")
	}
	out := h.yes(Wish{Dir: dir, About: "The log", GitHub: SwitchOn})
	if out.Why != "" || !out.Agent.Shared {
		t.Fatalf("the outcome: %+v", out)
	}
	if got := refs(t, h.onHub("sailor/pier")); got != "refs/heads/trunk" {
		t.Errorf("on GitHub: %s", got)
	}
	if got := committed(t, h.onHub("sailor/pier")); got != ".gitignore kalfa.yaml" {
		t.Errorf("the commit there has %q", got)
	}
	if got := strings.TrimSpace(gittest.Run(t, dir, "remote", "get-url", "origin")) + " " + strings.TrimSpace(gittest.Run(t, dir, "rev-parse", "--abbrev-ref", "trunk@{upstream}")); got != "git@github.com:sailor/pier.git origin/trunk" {
		t.Errorf("the remote: %s", got)
	}
	if _, agents := h.names(); agents != "pier github.com/sailor/pier" {
		t.Errorf("the Agents: %q", agents)
	}
	if after := h.wish(Wish{Dir: dir}); !after.Owned || after.GitHub != nil || !slices.Equal(due(after), []StepID{Session}) {
		t.Errorf("the plan after it: %+v", after)
	}
}

func TestWhatIsPushedOfAnExistingRepository(t *testing.T) {
	h := newHub(t, "")
	dir := h.repo(filepath.Join(h.root, "reef"))
	write(t, filepath.Join(dir, "log.md"), "one\n")
	write(t, filepath.Join(dir, "keys", "pier.pem"), "secret\n")
	gittest.Run(t, dir, "add", ".")
	gittest.Run(t, dir, "commit", "-q", "-m", "log")
	gittest.Run(t, dir, "tag", "-a", "-m", "v1", "v1")
	gittest.Run(t, dir, "config", "push.followTags", "true")
	gittest.Run(t, dir, "rm", "-q", "keys/pier.pem")
	write(t, filepath.Join(dir, ".env"), "TOKEN=1\n")
	write(t, filepath.Join(dir, ".env.example"), "TOKEN=\n")
	gittest.Run(t, dir, "add", ".")
	gittest.Run(t, dir, "commit", "-q", "-m", "env")
	gittest.Run(t, dir, "branch", "trial")
	write(t, filepath.Join(dir, "log.md"), "two\n")
	write(t, filepath.Join(dir, "new.md"), "new\n")

	plan := h.wish(Wish{Dir: dir})
	names := ".env and keys/pier.pem (in an older commit)"
	if plan.GitHub == nil || plan.GitHub.On || !plan.GitHub.Can || !strings.Contains(plan.GitHub.Says, names) || slices.Contains(due(plan), Push) {
		t.Fatalf("a history with names of secrets: %+v, %+v", due(plan), plan.GitHub)
	}
	if h.calls("\n") != 0 {
		t.Error("GitHub was asked while it is off")
	}
	plan = h.wish(Wish{Dir: dir, GitHub: SwitchOn})
	pushes := stepOf(plan, Push)
	if pushes.Says != "Pushes the branch trunk to it: its 3 commits and that of the setup" || !strings.HasSuffix(pushes.Warning, names) || !slices.Equal(pushes.Notes, []string{"Stays here: the branch trial and 2 files with changes that are not committed"}) {
		t.Errorf("the push says %+v", pushes)
	}
	if out := h.yes(Wish{Dir: dir, GitHub: SwitchOn}); out.Why != "" {
		t.Fatalf("the outcome: %+v", out)
	}
	if got := refs(t, h.onHub("sailor/reef")); got != "refs/heads/trunk" {
		t.Errorf("on GitHub: %s", got)
	}
	if got := gittest.Run(t, dir, "status", "--porcelain"); got != " M log.md\n?? new.md\n" {
		t.Errorf("the work after it: %q", got)
	}
}

func TestWithoutGitHubTheAgentIsLocal(t *testing.T) {
	for _, c := range []struct {
		mood   string
		wanted Switch
		can    bool
		says   string
	}{
		{"", SwitchOff, true, ""},
		{"loggedout", SwitchDefault, false, "gh has no login for this folder. Log in there with: gh auth login"},
		{"offline", SwitchDefault, false, "error connecting to api.github.com"},
		{"missing", SwitchDefault, false, "is not on this machine. Install it"},
	} {
		t.Run(c.mood+string(c.wanted), func(t *testing.T) {
			h := newHub(t, "")
			h.mood("gh", c.mood)
			if c.mood == "missing" {
				if err := os.Remove(filepath.Join(h.bin, "gh")); err != nil {
					t.Fatal(err)
				}
			}
			dir := filepath.Join(h.root, "pier")
			plan := h.wish(Wish{Dir: dir, GitHub: c.wanted})
			if g := plan.GitHub; g == nil || g.On || g.Can != c.can || !strings.Contains(g.Says, c.says) || (c.says == "") != (g.Says == "") {
				t.Fatalf("the switch: %+v", g)
			}
			if !slices.Equal(due(plan), everyStep) || !strings.Contains(strings.Join(stepOf(plan, Agent).Notes, ""), "on this machine only") {
				t.Errorf("the plan: %+v", plan)
			}
			if out := h.yes(Wish{Dir: dir, GitHub: SwitchOff}); out.Why != "" || out.Agent.Agent.Store != "local/pier" {
				t.Errorf("the outcome: %+v", out)
			}
		})
	}
}

func TestANameThatIsTakenOnGitHub(t *testing.T) {
	h := newHub(t, "keeper github.com/sailor/buoy\n")
	h.serve("sailor/pier", map[string]string{"README.md": "a pier\n"})
	write(t, filepath.Join(h.serve("sailor/reef", nil), "public"), "")
	for _, c := range []struct{ name, says string }{
		{"pier", "sailor/pier is on GitHub already. Choose another name there"},
		{"reef", "sailor/reef is on GitHub already"},
		{"buoy", "The Agent keeper has sailor/buoy already"},
		{"--public", "is no name on GitHub"},
		{"a/b", "is no name on GitHub"},
		{"boat.git", "is no name on GitHub"},
	} {
		w := Wish{Dir: filepath.Join(h.root, "boat"), Repository: c.name}
		if plan := h.wish(w); plan.Refused == nil || plan.Refused.Field != FieldRepository || !strings.Contains(plan.Refused.Says, c.says) {
			t.Errorf("%s: %+v", c.name, plan.Refused)
		}
		if out := h.yes(w); out.Why == "" || isThere(w.Dir) {
			t.Errorf("%s was made: %+v", c.name, out)
		}
	}
	h.serve("sailor/shoal", nil)
	dir := filepath.Join(h.root, "shoal")
	if says := stepOf(h.wish(Wish{Dir: dir}), Remote).Says; says != "Takes the private repository sailor/shoal, which is on GitHub already and empty" {
		t.Errorf("an empty one of its own: %q", says)
	}
	if out := h.yes(Wish{Dir: dir}); out.Why != "" || h.calls("repo create") != 0 || refs(t, h.onHub("sailor/shoal")) != "refs/heads/trunk" {
		t.Errorf("the outcome: %+v", out)
	}
	if out := h.yes(Wish{Dir: filepath.Join(h.root, "My Boat"), Name: "boat"}); out.Why != "" || !isThere(h.onHub("sailor/My-Boat")) || out.Agent.Agent.Store != "github.com/sailor/my-boat" {
		t.Errorf("a folder whose name GitHub does not take: %+v", out)
	}
}

func TestAPushThatFailsIsTriedAgainWithNoSecondRepository(t *testing.T) {
	h := newHub(t, "")
	dir := filepath.Join(h.root, "pier")
	h.mood("ssh", "denied")
	out := h.yes(Wish{Dir: dir})
	if out.Failed != Push || !strings.Contains(out.Why, "Permission denied (publickey)") {
		t.Fatalf("the outcome: %+v", out)
	}
	if !slices.Equal(due(out.Plan), []StepID{Push, Agent, Session}) || !stepOf(out.Plan, Remote).Done || out.Plan.GitHub == nil || !out.Plan.GitHub.Fixed {
		t.Errorf("what is left: %+v", out.Plan)
	}
	if _, agents := h.names(); agents != "" {
		t.Errorf("an Agent before the push: %q", agents)
	}
	h.mood("ssh", "")
	if out = h.yes(Wish{Dir: dir}); out.Why != "" || h.calls("repo create") != 1 || out.Agent.Agent.Store != "github.com/sailor/pier" {
		t.Errorf("the second try: %+v", out)
	}
}

func TestARepositoryThatGitHubRefuses(t *testing.T) {
	h := newHub(t, "")
	h.mood("gh", "nocreate")
	out := h.yes(Wish{Dir: filepath.Join(h.root, "pier")})
	if out.Failed != Remote || !strings.Contains(out.Why, "the quota of repositories is used up") || !slices.Equal(due(out.Plan), []StepID{Remote, Push, Agent, Session}) {
		t.Fatalf("the outcome: %+v", out)
	}
}

func TestGitHubThatGoesAwayAfterTheYesIsNotLeftOutSilently(t *testing.T) {
	for _, c := range []struct {
		of     string
		failed StepID
	}{{"gh", Remote}, {"ssh", Push}} {
		t.Run(c.of, func(t *testing.T) {
			h := newHub(t, "")
			dir := filepath.Join(h.root, "pier")
			shown := h.wish(Wish{Dir: dir}).Steps
			h.mood(c.of, "cut")
			w := Wish{Dir: dir, GitHub: SwitchOn, Shown: shown}
			out, err := h.Make(context.Background(), w)
			if err != nil || out.Failed != c.failed {
				t.Fatalf("the outcome: %+v, %v", out, err)
			}
			if r := out.Plan.Refused; r == nil || r.Reason != reasonNoAnswer || !strings.Contains(r.Says, "error connecting") || !out.Plan.GitHub.On || !out.Plan.GitHub.Can {
				t.Fatalf("the plan with no GitHub: %+v, %+v", r, out.Plan.GitHub)
			}
			if again := h.yes(w); again.Why == "" {
				t.Errorf("a second yes with no GitHub: %+v", again)
			}
			h.mood("gh", "")
			h.mood("ssh", "")
			if out = h.yes(w); out.Why != "" || out.Agent.Agent.Store != "github.com/sailor/pier" || refs(t, h.onHub("sailor/pier")) != "refs/heads/trunk" {
				t.Errorf("with GitHub back: %+v", out)
			}
		})
	}
}

func TestAnotherLoginThanTheShownOneMakesNothing(t *testing.T) {
	h := newHub(t, "")
	dir := filepath.Join(h.root, "pier")
	shown := h.wish(Wish{Dir: dir}).Steps
	write(t, filepath.Join(h.bin, "gh-login"), "captain")
	out, err := h.Make(context.Background(), Wish{Dir: dir, Shown: shown})
	if err != nil || out.Why == "" || isThere(dir) || h.calls("repo create") != 0 {
		t.Fatalf("the outcome: %+v, %v", out, err)
	}
}

func TestARepositoryWithARemoteOrALocalAgentGetsNoOther(t *testing.T) {
	h := newHub(t, "reef local/reef\n")
	h.repo(filepath.Join(h.root, "reef"))
	if plan := h.wish(Wish{Dir: filepath.Join(h.root, "reef"), GitHub: SwitchOn}); !plan.Owned || plan.GitHub != nil {
		t.Errorf("an Agent of this machine alone: %+v", plan)
	}
	for name, origin := range map[string]string{"shoal": "git@codeberg.org:sailor/shoal.git", "pier": "git@github.com:sailor/pier.git"} {
		dir := h.repo(filepath.Join(h.root, name))
		gittest.Run(t, dir, "remote", "add", "origin", origin)
		h.serve("sailor/"+name, map[string]string{"README.md": "there\n"})
		plan := h.wish(Wish{Dir: dir, GitHub: SwitchOn})
		if plan.GitHub != nil || !stepOf(plan, Remote).Done || !slices.Equal(due(plan), []StepID{Setup, Commit, Project, Agent, Session}) || !strings.Contains(strings.Join(stepOf(plan, Commit).Notes, ""), "stays on this machine") {
			t.Errorf("%s: %+v", name, plan)
		}
	}
}

func TestARepositoryOnGitHubIsClonedAndGetsItsAgent(t *testing.T) {
	h := newHub(t, "")
	bare := h.serve("sailor/lighthouse", map[string]string{"README.md": "a \"lamp\"\n", "AGENTS.md": "rules\n", "CLAUDE.md": "more rules\n", ".gitignore": "tmp/\n", "docs/a.md": "a\n"})
	before := refs(t, bare) + gittest.Run(t, bare, "rev-parse", "trunk")
	for _, from := range []string{"sailor/lighthouse", " https://github.com/Sailor/lighthouse/ ", "git@github.com:sailor/lighthouse.git", "github.com/sailor/lighthouse"} {
		if plan := h.wish(Wish{From: from}); plan.Refused != nil || plan.Dir != filepath.Join(h.root, "lighthouse") || plan.Name != "lighthouse" {
			t.Fatalf("%q: %+v, %+v", from, plan, plan.Refused)
		}
	}
	w := Wish{From: "sailor/lighthouse", Dir: filepath.Join(h.root, "lamps", "lamp"), Name: "keeper", About: "The lamp"}
	plan := h.wish(w)
	if !slices.Equal(due(plan), []StepID{Clone, Setup, Commit, Project, Agent, Session}) || plan.GitHub != nil || isThere(filepath.Join(h.root, "lamps")) {
		t.Fatalf("the plan: %+v", plan)
	}
	if got := stepOf(plan, Clone).Says + " | " + stepOf(plan, Commit).Says + " | " + stepOf(plan, Setup).Notes[0]; got != "Clones sailor/lighthouse, a private repository on GitHub, to "+w.Dir+" | Commits kalfa.yaml, .gitignore and CLAUDE.md on the branch trunk, and nothing else | kalfa's words: write kalfa.yaml; add .kalfa/ to .gitignore; import AGENTS.md at the top of CLAUDE.md" {
		t.Errorf("the steps say %s", got)
	}
	out := h.yes(w)
	if out.Why != "" || out.Agent.Agent.Store != "github.com/sailor/lighthouse" || out.Agent.Agent.Name != "keeper" || !strings.Contains(h.opened[0].prompt, "Read the repository first") {
		t.Fatalf("the outcome: %+v", out)
	}
	if got := committed(t, w.Dir); got != ".gitignore CLAUDE.md kalfa.yaml" {
		t.Errorf("the commit has %q", got)
	}
	if after := refs(t, bare) + gittest.Run(t, bare, "rev-parse", "trunk"); after != before {
		t.Errorf("the repository on GitHub changed: %s", after)
	}
	if again := h.wish(Wish{From: "sailor/lighthouse"}); !again.Owned || again.Dir != w.Dir || !slices.Equal(due(again), []StepID{Session}) {
		t.Errorf("one that is here already: %+v", again)
	}
	choices, err := h.Repositories(context.Background())
	if err != nil || len(choices.Repositories) != 1 || choices.Repositories[0].Dir != w.Dir || !choices.Repositories[0].Private {
		t.Errorf("the list: %+v, %v", choices, err)
	}
}

func TestAnEmptyRepositoryOnGitHubGetsTheFirstCommit(t *testing.T) {
	h := newHub(t, "")
	h.serve("sailor/pier", nil)
	out := h.yes(Wish{From: "sailor/pier", About: "The log"})
	if out.Why != "" || refs(t, h.onHub("sailor/pier")) != "refs/heads/trunk" || !strings.Contains(h.opened[0].prompt, "the first docs") {
		t.Fatalf("the outcome: %+v", out)
	}
}

func TestWhatCannotBeCloned(t *testing.T) {
	h := newHub(t, "")
	h.serve("sailor/reef", map[string]string{"README.md": "a reef\n"})
	write(t, filepath.Join(h.root, "taken", "a.md"), "mine\n")
	for _, c := range []struct {
		wish  Wish
		field Field
		says  string
	}{
		{Wish{From: "sailor/nowhere"}, FieldRepository, "GitHub shows no repository sailor/nowhere"},
		{Wish{From: "reef"}, FieldRepository, "names no repository"},
		{Wish{From: "https://codeberg.org/sailor/reef"}, FieldRepository, "codeberg.org is not GitHub"},
		{Wish{From: "--upload-pack=x/reef"}, FieldRepository, "is no name on GitHub"},
		{Wish{From: "sailor/reef", Dir: filepath.Join(h.root, "taken")}, FieldFolder, "is there already and is no checkout of"},
	} {
		plan := h.wish(c.wish)
		if plan.Refused == nil || plan.Refused.Field != c.field || !strings.Contains(plan.Refused.Says, c.says) || len(plan.Steps) != 0 {
			t.Errorf("%+v: %+v", c.wish, plan.Refused)
		}
		if out := h.yes(c.wish); out.Why == "" {
			t.Errorf("%+v was made", c.wish)
		}
	}
	h.mood("gh", "loggedout")
	h.Maker.opts.GitHub.Command = filepath.Join(h.bin, "./gh")
	if plan := h.wish(Wish{From: "sailor/other"}); plan.Refused == nil || !strings.Contains(plan.Refused.Says, "gh auth login") {
		t.Errorf("with no login: %+v", plan.Refused)
	}
}

func TestACloneCanBeStoppedAndLeavesNothing(t *testing.T) {
	h := newHub(t, "")
	h.serve("sailor/reef", map[string]string{"README.md": "a reef\n"})
	if err := h.Stop(); err == nil {
		t.Error("Stop with nothing that runs gives no error")
	}
	h.mood("ssh", "slow")
	w := Wish{From: "sailor/reef"}
	w.Shown = h.wish(w).Steps
	ended := make(chan Outcome, 1)
	go func() {
		out, err := h.Make(context.Background(), w)
		if err != nil {
			out.Why = fmt.Sprint(err)
		}
		ended <- out
	}()
	for end := time.Now().Add(10 * time.Second); !isThere(filepath.Join(h.bin, "asked")); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the clone did not begin")
		}
	}
	if now := h.Running(); now.Step != Clone || !now.Stops {
		t.Errorf("what runs: %+v", now)
	}
	if err := h.Stop(); err != nil {
		t.Fatal(err)
	}
	out := <-ended
	if out.Failed != Clone || out.Why != "Stopped" || len(due(out.Plan)) != 6 {
		t.Errorf("the outcome: %+v", out)
	}
	left, _ := os.ReadDir(h.root)
	if len(left) != 0 || h.Running().Step != "" {
		t.Errorf("left: %v, %+v", left, h.Running())
	}
	h.Close()
	h.mood("ssh", "")
	if out := h.yes(Wish{From: "sailor/reef"}); out.Failed != Clone || isThere(filepath.Join(h.root, "reef")) {
		t.Errorf("a core that stops begins a step: %+v", out)
	}
}

func TestNamesThatCanHoldASecret(t *testing.T) {
	for file, want := range map[string]bool{
		".env": true, "a/.env.local": true, "keys/pier.PEM": true, "id_ed25519": true, "infra/prod.tfvars": true, "config/secrets.yaml": true, "credentials.json": true, "a/credentials": true,
		".env.example": false, ".env.sample": false, "id_ed25519.pub": false, "secrets.go": false, "secrets.md": false, "docs/environment.md": false, "keys.ts": false, "tokens.css": false, "app.key.example": false,
	} {
		if got := isSuspect(file); got != want {
			t.Errorf("isSuspect(%q) = %v", file, got)
		}
	}
}

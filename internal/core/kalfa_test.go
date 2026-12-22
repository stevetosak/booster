package core

import (
	"context"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/kalfasetup"
	"github.com/stevetosak/booster/internal/keeper"
	"github.com/stevetosak/booster/internal/newagent"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/setup"
)

const newerKalfa = `#!/bin/sh
here=$(dirname "$0")
dry=""; name=""; prev=""
for a in "$@"; do
  [ "$a" = "--dry-run" ] && dry=1
  [ "$prev" = "--name" ] && name=$a
  prev=$a
done
refuse() { echo "{\"schema\":2,\"written\":false,\"refused\":{\"reason\":\"$1\",\"message\":\"$2\"}}"; echo "kalfa: $2" >&2; exit 1; }
agent() { echo "{\"schema\":2,\"written\":$1,\"agent\":{\"name\":\"$2\",\"store\":\"github.com/acme/$3\",\"systems\":[]},\"shared\":true,\"notes\":[]}"; }
case "$1 $2" in
"planner task") echo '{"schema":2,"tasks":[]}' ;;
"planner plan") echo '{"schema":2,"plans":[],"problems":[]}' ;;
"defer list") echo '{"schema":2,"items":[],"problems":[]}' ;;
"agents request") echo '{"schema":2,"requests":[],"problems":[]}' ;;
"agents list")
  list=$(while read -r n k; do printf '{"name":"%s","store":"github.com/acme/%s","systems":[]},' "$n" "$k"; done < "$here/registry")
  echo "{\"schema\":2,\"agents\":[${list%,}],\"problems\":[]}" ;;
"agents add")
  repo=$(basename "$3"); name=${name:-$repo}
  [ "$name" = taken ] && refuse name-taken "another Agent has the name taken"
  [ -n "$dry" ] && { agent false "$name" "$repo"; exit; }
  echo "$*" >> "$here/wrote"; echo "$name $repo" >> "$here/registry"; agent true "$name" "$repo" ;;
"agents remove")
  [ "$3" = busy ] && refuse live-threads "Agent busy has live request threads"
  [ -n "$dry" ] && { agent false "$3" "$3"; exit; }
  echo "$*" >> "$here/wrote"; grep -v "^$3 " "$here/registry" > "$here/registry.next"; mv "$here/registry.next" "$here/registry"; agent true "$3" "$3" ;;
"setup modules")
  on='[]'; [ -f "$here/meter-on" ] && on='["machine"]'
  echo "{\"schema\":2,\"modules\":[{\"name\":\"meter\",\"on\":$on,\"default\":false}],\"unknown\":[],\"problems\":[]}" ;;
"setup doctor")
  waits='["hooks: write kalfa-hook"]'; is=false; [ -f "$here/installed" ] && { waits='[]'; is=true; }
  echo "{\"schema\":2,\"harnesses\":[{\"name\":\"claude\",\"settings\":\"/s\",\"installed\":$is,\"changes\":$waits}]}" ;;
"setup enable" | "setup disable")
  [ "$3" = meter ] || refuse unknown-module "no Module '$3'"
  [ -n "$dry" ] && { echo '{"schema":2,"module":"meter","changes":true,"written":false,"settings":"/c","notes":[]}'; exit; }
  echo "$*" >> "$here/wrote"; if [ "$2" = enable ]; then : > "$here/meter-on"; else rm -f "$here/meter-on"; fi
  echo '{"schema":2,"module":"meter","changes":true,"written":true,"settings":"/c","notes":[]}' ;;
"setup init")
  echo "write kalfa.yaml (commit it):"
  [ -n "$dry" ] || { echo "$*" >> "$here/wrote"; echo "schema: 1" > kalfa.yaml; } ;;
"setup install") echo "$*" >> "$here/wrote"; : > "$here/installed"; echo "claude: hooks written" ;;
*) echo "kalfa $1: there is no command '$2'" >&2; exit 2 ;;
esac
`

func kalfaCore(t *testing.T, registry string) (p Paths, wrote func() []string) {
	t.Helper()
	gittest.Isolate(t)
	boats := gittest.Repo(t, filepath.Join(gittest.Dir(t), "boats"))
	gittest.Run(t, boats, "remote", "add", "origin", "git@github.com:acme/boats.git")
	p, _, _ = startCore(t)
	for name, text := range map[string]string{"registry": registry, "kalfa.next": newerKalfa} {
		if err := os.WriteFile(filepath.Join(p.Dir, name), []byte(text), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Rename(filepath.Join(p.Dir, "kalfa.next"), filepath.Join(p.Dir, "kalfa")); err != nil {
		t.Fatal(err)
	}
	if _, err := NewClient(p).AddProject(boats, ""); err != nil {
		t.Fatal(err)
	}
	return p, func() []string {
		text, _ := os.ReadFile(filepath.Join(p.Dir, "wrote"))
		return strings.Split(strings.TrimSpace(string(text)), "\n")
	}
}

func agentsOf(t *testing.T, p Paths) (names []string) {
	t.Helper()
	var tree overview.Tree
	if code := callAsWindow(t, p, http.MethodGet, "/api/agents", nil, &tree); code != http.StatusOK {
		t.Fatalf("GET /api/agents: %d", code)
	}
	for _, a := range tree.Agents {
		names = append(names, a.Name)
	}
	return names
}

func TestAProjectGetsAnAgentAndLosesIt(t *testing.T) {
	p, wrote := kalfaCore(t, "")
	if got := agentsOf(t, p); len(got) != 0 {
		t.Fatalf("the Agents before: %v", got)
	}
	var plan kalfa.AgentChange
	if code := callAsWindow(t, p, http.MethodGet, "/api/projects/boats/agent", nil, &plan); code != http.StatusOK || plan.Written || plan.Agent.Name != "boats" || !plan.Shared {
		t.Fatalf("the plan: %d, %+v", code, plan)
	}
	if code := callAsWindow(t, p, http.MethodGet, "/api/projects/boats/agent?name=taken", nil, &plan); code != http.StatusOK || plan.Refused == nil || plan.Refused.Reason != "name-taken" {
		t.Errorf("the plan with a name in use: %d, %+v", code, plan)
	}
	if got := wrote(); !slices.Equal(got, []string{""}) {
		t.Fatalf("a plan wrote: %q", got)
	}
	var made kalfa.AgentChange
	if code := callAsWindow(t, p, http.MethodPost, "/api/projects/boats/agent", makeAgentRequest{"harbour"}, &made); code != http.StatusOK || !made.Written || made.Agent.Name != "harbour" {
		t.Fatalf("make: %d, %+v", code, made)
	}
	if got := agentsOf(t, p); !slices.Equal(got, []string{"harbour"}) {
		t.Errorf("the tree right after: %v", got)
	}
	var gone kalfa.AgentChange
	if code := callAsWindow(t, p, http.MethodDelete, "/api/agents/harbour", nil, &gone); code != http.StatusOK || !gone.Written {
		t.Fatalf("remove: %d, %+v", code, gone)
	}
	if got := agentsOf(t, p); len(got) != 0 {
		t.Errorf("the tree after the removal: %v", got)
	}
}

func TestKalfaKeepsAnAgentWithLiveThreads(t *testing.T) {
	p, _ := kalfaCore(t, "busy boats\n")
	for method, path := range map[string]string{http.MethodGet: "/api/agents/busy/removal", http.MethodDelete: "/api/agents/busy"} {
		var said kalfa.AgentChange
		if code := callAsWindow(t, p, method, path, nil, &said); code != http.StatusOK || said.Written || said.Refused == nil || said.Refused.Message != "Agent busy has live request threads" {
			t.Errorf("%s %s: %d, %+v", method, path, code, said)
		}
	}
	if got := agentsOf(t, p); !slices.Equal(got, []string{"busy"}) {
		t.Errorf("the Agents: %v", got)
	}
}

func TestTheModulesAndTheInstall(t *testing.T) {
	p, wrote := kalfaCore(t, "")
	var state kalfasetup.State
	read := func() kalfasetup.State {
		t.Helper()
		if code := callAsWindow(t, p, http.MethodGet, "/api/kalfa", nil, &state); code != http.StatusOK || state.Stand != kalfasetup.Ready || len(state.Modules) != 1 {
			t.Fatalf("GET /api/kalfa: %d, %+v", code, state)
		}
		return state
	}
	read()
	for _, on := range []bool{true, false} {
		var change kalfa.ModuleChange
		if code := callAsWindow(t, p, http.MethodPost, "/api/kalfa/modules/meter/switch", switchRequest{on}, &change); code != http.StatusOK || !change.Written {
			t.Fatalf("the switch to %v: %d, %+v", on, code, change)
		}
		if got := read().Modules[0]; (len(got.On) > 0) != on {
			t.Errorf("after the switch to %v: %+v", on, got)
		}
	}
	if code := callAsWindow(t, p, http.MethodPost, "/api/kalfa/install", installRequest{[]kalfasetup.Shown{{Name: "claude", Changes: []string{"another change"}}}}, nil); code != http.StatusConflict {
		t.Errorf("an install that shows other changes: %d, want 409", code)
	}
	if slices.Contains(wrote(), "setup install") {
		t.Fatal("kalfa installed what the window did not show")
	}
	shown := installRequest{[]kalfasetup.Shown{{Name: "claude", Changes: state.Harnesses[0].Changes}}}
	if code := callAsWindow(t, p, http.MethodPost, "/api/kalfa/install", shown, &state); code != http.StatusOK || !state.InPlace() {
		t.Errorf("the install: %d, %+v", code, state)
	}
}

func TestAgentsSetUpNothingInKalfa(t *testing.T) {
	p, wrote := kalfaCore(t, "harbour other\n")
	for _, c := range []struct {
		method, path string
		in           any
	}{
		{http.MethodPost, "/api/projects/boats/agent", makeAgentRequest{"boats"}},
		{http.MethodPost, "/api/agents", newagent.Wish{Dir: filepath.Join(p.Dir, "pier")}},
		{http.MethodDelete, "/api/agents/making", nil},
		{http.MethodGet, "/api/github/repositories", nil},
		{http.MethodDelete, "/api/agents/harbour", nil},
		{http.MethodPost, "/api/kalfa/modules/meter/switch", switchRequest{true}},
		{http.MethodPost, "/api/kalfa/install", installRequest{[]kalfasetup.Shown{{Name: "claude", Changes: []string{"hooks: write kalfa-hook"}}}}},
	} {
		if code := call(t, p, c.method, c.path, c.in, nil); code != http.StatusForbidden {
			t.Errorf("%s %s on the socket: %d, want 403", c.method, c.path, code)
		}
	}
	if got := wrote(); !slices.Equal(got, []string{""}) {
		t.Errorf("kalfa wrote: %q", got)
	}
}

func TestWhatTheWindowAsksOfKalfaIsChecked(t *testing.T) {
	p, wrote := kalfaCore(t, "")
	for _, c := range []struct {
		method, path string
		in           any
		want         int
	}{
		{http.MethodPost, "/api/projects/pier/agent", makeAgentRequest{}, http.StatusNotFound},
		{http.MethodPost, "/api/projects/boats/agent", makeAgentRequest{"--dry-run"}, http.StatusBadRequest},
		{http.MethodPost, "/api/projects/boats/agent", makeAgentRequest{"a; b"}, http.StatusBadRequest},
		{http.MethodDelete, "/api/agents/Harbour", nil, http.StatusBadRequest},
		{http.MethodPost, "/api/kalfa/modules/--json/switch", switchRequest{true}, http.StatusBadRequest},
	} {
		if code := callAsWindow(t, p, c.method, c.path, c.in, nil); code != c.want {
			t.Errorf("%s %s: %d, want %d", c.method, c.path, code, c.want)
		}
	}
	if got := wrote(); !slices.Equal(got, []string{""}) {
		t.Errorf("kalfa wrote: %q", got)
	}
}

func TestTheWindowMakesAnAgentFromANewFolder(t *testing.T) {
	gittest.Isolate(t)
	p, _, _ := startCoreAt(t, coreDir(t), func(any, string) {}, func(cfg *Config) {
		cfg.Keeper = keeper.New(keeper.Sources{
			Agents: func(context.Context) (agents []kalfa.Agent, err error) {
				o, err := cfg.Projects.Overview()
				for _, p := range o.Projects {
					agents = append(agents, kalfa.Agent{Name: p.Name, Store: p.Worktrees[0].Key})
				}
				return agents, err
			},
			Projects: cfg.Projects.Overview, Sessions: cfg.Backend.List, Start: cfg.Backend.Create,
		}, keeper.Options{})
	})
	for name, text := range map[string]string{"registry": "", "kalfa.next": newerKalfa} {
		if err := os.WriteFile(filepath.Join(p.Dir, name), []byte(text), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Rename(filepath.Join(p.Dir, "kalfa.next"), filepath.Join(p.Dir, "kalfa")); err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(gittest.Dir(t), "pier")
	var plan newagent.Plan
	if code := callAsWindow(t, p, http.MethodGet, "/api/folders/agent?dir="+url.QueryEscape(dir), nil, &plan); code != http.StatusOK || len(plan.Steps) != 7 || plan.Name != "pier" {
		t.Fatalf("the plan: %d, %+v", code, plan)
	}
	wish := newagent.Wish{Dir: dir, Size: session.Size{Cols: 90, Rows: 20}, Shown: plan.Steps}
	if code := call(t, p, http.MethodPost, "/api/agents", wish, nil); code != http.StatusForbidden {
		t.Errorf("an agent on the socket: %d, want 403", code)
	}
	if _, err := os.Stat(dir); err == nil {
		t.Fatal("the folder was made before the yes")
	}
	for _, bad := range []newagent.Wish{{Dir: "pier"}, {Dir: dir, Name: "Not Good"}} {
		if code := callAsWindow(t, p, http.MethodPost, "/api/agents", bad, nil); code != http.StatusBadRequest {
			t.Errorf("%+v: %d, want 400", bad, code)
		}
	}
	var out newagent.Outcome
	if code := callAsWindow(t, p, http.MethodPost, "/api/agents", wish, &out); code != http.StatusOK || out.Why != "" || out.Session == nil {
		t.Fatalf("the yes: %d, %+v", code, out)
	}
	if s := out.Session; s.Dir != dir || s.KalfaAgent != "pier" || s.KalfaRole != kalfa.RoleMain || s.Size.Cols != 90 {
		t.Errorf("the main session: %+v", s)
	}
	if got := agentsOf(t, p); !slices.Equal(got, []string{"pier"}) {
		t.Errorf("the tree right after: %v", got)
	}
}

func TestAnOlderKalfaLeavesTheRest(t *testing.T) {
	p, window, _ := harbourCore(t)
	kalfaSays(t, p, "setup-modules", map[string]any{"schema": 2, "modules": []any{map[string]any{"name": "docs", "on": []any{}}}})
	var state kalfasetup.State
	if code := callAsWindow(t, p, http.MethodGet, "/api/kalfa", nil, &state); code != http.StatusOK || state.Stand != kalfasetup.Old || state.Update == nil || state.Update.URL == "" {
		t.Errorf("the state: %d, %+v", code, state)
	}
	if code := callAsWindow(t, p, http.MethodPost, "/api/projects/app/agent", makeAgentRequest{}, nil); code != http.StatusUnprocessableEntity {
		t.Errorf("an Agent from an older kalfa: %d", code)
	}
	if got := agentsOf(t, p); !slices.Equal(got, []string{"app", "harbour"}) {
		t.Errorf("the tree: %v", got)
	}
	window.until("the offer", func(e event) bool { return len(e.Offers) == 1 })
	var steps setup.State
	if code := callAsWindow(t, p, http.MethodGet, "/api/setup", nil, &steps); code != http.StatusOK {
		t.Errorf("GET /api/setup: %d", code)
	}
}

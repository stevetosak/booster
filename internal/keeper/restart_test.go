package keeper

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/session/ptyhost"
)

// machine is what outlives a core: the saved session list, the Agents'
// checkouts and the conversations of a stand-in for Claude Code, which
// resumes only a conversation that has had a turn.
type machine struct {
	t     *testing.T
	dir   string
	names []string // of the Agents, each with a store of its own
}

const standIn = `if [ "$1" = resume ] && [ ! -e "$0/$2" ]; then exit 1; fi; printf '%s\n' "$1"; cat`

func newMachine(t *testing.T, names ...string) *machine {
	m := &machine{t: t, dir: gittest.Dir(t), names: names}
	for _, n := range append(names, "talks") {
		if err := os.Mkdir(filepath.Join(m.dir, n), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return m
}

func (m *machine) state() string { return filepath.Join(m.dir, "sessions.json") }

// core is a session host with its keeper.
type core struct {
	*ptyhost.Host
	*Keeper
	m   *machine
	now time.Time
}

// start starts a core as booster's command does: the saved sessions, then a
// round of the keeper.
func (m *machine) start() *core {
	m.t.Helper()
	c := &core{m: m, now: time.Now()}
	talks := filepath.Join(m.dir, "talks")
	c.Host = ptyhost.New(ptyhost.Options{
		Programs: map[session.Kind]ptyhost.Program{
			session.KindClaude: {Argv: []string{"bash", "-c", standIn, talks}, Start: []string{"new", "{id}"}, Resume: []string{"resume", "{id}"}},
			session.KindShell:  {Argv: []string{"cat"}},
		},
		Env: os.Environ(), StateFile: m.state(),
		OnEnd: func(info session.Info, closed bool) { c.Ended(info, closed) },
	})
	var agents []kalfa.Agent
	var checkouts []project.Detail
	for _, n := range m.names {
		agents = append(agents, kalfa.Agent{Name: n, Store: "h/o/" + n})
		checkouts = append(checkouts, project.Detail{Worktrees: []project.Worktree{{Dir: filepath.Join(m.dir, n), Key: "h/o/" + n}}})
	}
	c.Keeper = New(Sources{
		Agents:   func(context.Context) ([]kalfa.Agent, error) { return agents, nil },
		Projects: func() (project.Overview, error) { return project.Overview{Projects: checkouts}, nil },
		Sessions: c.List, Due: c.DueMains, Drop: c.DropMain, Start: c.Create,
	}, Options{})
	c.Keeper.now = func() time.Time { return c.now }
	m.t.Cleanup(c.Shutdown)
	c.Restore()
	c.settle()
	return c
}

// settle waits until each failed resume has started new, then runs a round.
func (c *core) settle() []session.Info {
	c.m.t.Helper()
	waitFor(c.m.t, "every session shows what it runs", func() bool {
		for _, s := range c.List() {
			if c.screen(s.ID) == "" && s.Kind != session.KindShell {
				return false
			}
		}
		return true
	})
	return c.Keep(ctx)
}

// screen is how the stand-in was started: "new" or "resume".
func (c *core) screen(id string) string {
	a, err := c.Attach(id)
	if err != nil {
		return ""
	}
	defer a.Detach()
	for _, how := range []string{"new", "resume"} {
		if strings.Contains(string(a.Snapshot()), how) {
			return how
		}
	}
	return ""
}

// talk gives a main session its first turn, so the next core can resume it.
func (c *core) talk(s session.Info) {
	c.m.t.Helper()
	if err := os.WriteFile(filepath.Join(c.m.dir, "talks", s.Agent), nil, 0o600); err != nil {
		c.m.t.Fatal(err)
	}
}

// exit ends the program by itself, and waits until the session left the list.
func (c *core) exit(id string) {
	c.m.t.Helper()
	waitFor(c.m.t, "the program runs", func() bool { return c.screen(id) != "" })
	if err := c.Write(id, []byte{4}); err != nil { // Ctrl-D: cat ends
		c.m.t.Fatal(err)
	}
	c.gone(id)
}

func (c *core) close(id string) {
	c.m.t.Helper()
	if err := c.Close(id); err != nil {
		c.m.t.Fatal(err)
	}
	c.gone(id)
}

func (c *core) gone(id string) {
	c.m.t.Helper()
	waitFor(c.m.t, id+" left the list", func() bool { return !strings.Contains(fmt.Sprint(c.list()), id) })
}

// list is the running sessions as "id agent/role".
func (c *core) list() []string {
	out := []string{}
	for _, s := range c.List() {
		out = append(out, fmt.Sprintf("%s %s/%s", s.ID, s.KalfaAgent, s.KalfaRole))
	}
	return out
}

func same(t *testing.T, what string, got, want []string) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("%s:\n got %q\nwant %q", what, got, want)
	}
}

// TestARestartBringsBackExactlyTheOpenMainSessions: one with a turn resumes,
// one with none starts new, one the Operator closed stays closed, and an Agent
// that nobody opened has none.
func TestARestartBringsBackExactlyTheOpenMainSessions(t *testing.T) {
	m := newMachine(t, "infra", "kalfa", "doma", "pult")
	c := m.start()
	infra, kalfa, doma := open(t, c.Keeper, "infra"), open(t, c.Keeper, "kalfa"), open(t, c.Keeper, "doma")
	c.talk(infra)
	c.talk(doma)
	c.close(doma.ID)
	before := c.list()
	same(t, "before the restart", before, []string{infra.ID + " infra/main", kalfa.ID + " kalfa/main"})

	for range 2 { // what a restart brought back, the next one brings back too
		c.Shutdown()
		c = m.start()
		same(t, "after the restart", c.list(), before)
		if how := c.screen(infra.ID) + " " + c.screen(kalfa.ID); how != "resume new" {
			t.Errorf("infra and kalfa started %q, want resumed and new", how)
		}
		c.now = c.now.Add(time.Hour)
		check(t, "an hour later", c.Keep(ctx))
	}

	again := open(t, c.Keeper, "doma")
	c.Shutdown()
	c = m.start()
	same(t, "with doma opened again", c.list(), append(before, again.ID+" doma/main"))
}

// TestARestartWhileOneIsDown: a main session that ended by itself and was not
// started again yet is still open, so the next core has it.
func TestARestartWhileOneIsDown(t *testing.T) {
	m := newMachine(t, "infra", "kalfa")
	c := m.start()
	infra := open(t, c.Keeper, "infra")
	c.exit(infra.ID)
	check(t, "at once after its start", c.Keep(ctx))
	same(t, "while it is down", c.list(), []string{})
	c.Shutdown()
	c = m.start()
	same(t, "after the restart", c.list(), []string{infra.ID + " infra/main"})

	// And in the same core a round starts it, as a session of its own.
	c.now = c.now.Add(time.Hour)
	c.exit(infra.ID)
	check(t, "an hour later", c.Keep(ctx), "infra@"+filepath.Join(m.dir, "infra"))
}

// TestAnOrchestratorIsNoMainSession: the next core has it with its role, as it
// has a worker; but it opens no Agent, and one that ends is not started again.
func TestAnOrchestratorIsNoMainSession(t *testing.T) {
	m := newMachine(t, "infra")
	c := m.start()
	o, err := c.Create(session.Spec{Kind: session.KindClaude, Dir: filepath.Join(m.dir, "infra"), Size: size, KalfaAgent: "infra", KalfaRole: kalfa.RoleOrchestrator})
	if err != nil {
		t.Fatal(err)
	}
	c.settle()
	want := []string{o.ID + " infra/orchestrator"}
	same(t, "before the restart", c.list(), want)
	c.Shutdown()
	c = m.start()
	same(t, "after the restart", c.list(), want)

	c.exit(o.ID)
	c.now = c.now.Add(time.Hour)
	check(t, "an hour after it ended by itself", c.Keep(ctx))
	if d := c.DueMains(); len(d) != 0 {
		t.Errorf("due: %+v", d)
	}
	c.Shutdown()
	same(t, "the next start", m.start().list(), []string{})
}

// TestAMainSessionThatTheCoreCannotStartIsNotLost: its checkout is away while
// the core starts, over two cores.
func TestAMainSessionThatTheCoreCannotStartIsNotLost(t *testing.T) {
	m := newMachine(t, "infra", "kalfa")
	c := m.start()
	open(t, c.Keeper, "infra")
	dir := filepath.Join(m.dir, "infra")
	for range 2 {
		c.Shutdown()
		if err := os.Rename(dir, dir+".away"); err != nil {
			t.Fatal(err)
		}
		c = m.start()
		same(t, "with the checkout away", c.list(), []string{})
		if err := os.Rename(dir+".away", dir); err != nil {
			t.Fatal(err)
		}
	}
	c.now = c.now.Add(time.Hour)
	check(t, "once it is back", c.Keep(ctx), "infra@"+dir)
	if d := c.DueMains(); len(d) != 0 {
		t.Errorf("still due: %+v", d)
	}
}

// TestTheFirstStartAfterTheOldVersion: the saved list as the version before
// this one left it, when its keeper had a main session for each Agent it
// could, is the only thing that says which ones ran.
func TestTheFirstStartAfterTheOldVersion(t *testing.T) {
	m := newMachine(t, "infra", "kalfa", "work", "doma")
	old := `{
  "version": 1,
  "sessions": [
    {"id": "aaaaaaa1", "kind": "claude", "dir": "%[1]s/infra", "agent": "11111111-1111-4111-8111-111111111111", "name": "Mail", "size": {"cols": 120, "rows": 36}, "started": "2026-12-12T09:00:00Z", "kalfaAgent": "infra", "kalfaRole": "main"},
    {"id": "aaaaaaa2", "kind": "claude", "dir": "%[1]s/kalfa", "agent": "22222222-2222-4222-8222-222222222222", "size": {"cols": 120, "rows": 36}, "started": "2026-12-12T09:00:01Z", "kalfaAgent": "kalfa", "kalfaRole": "main"},
    {"id": "aaaaaaa3", "kind": "claude", "dir": "%[1]s/work", "agent": "33333333-3333-4333-8333-333333333333", "size": {"cols": 120, "rows": 36}, "started": "2026-12-12T09:00:02Z", "kalfaAgent": "work", "kalfaRole": "worker", "startedBy": "aaaaaaa2"},
    {"id": "aaaaaaa4", "kind": "shell", "dir": "%[1]s", "size": {"cols": 120, "rows": 36}, "started": "2026-12-12T09:00:03Z"}
  ]
}`
	if err := os.WriteFile(m.state(), fmt.Appendf(nil, old, m.dir), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(m.dir, "talks", "11111111-1111-4111-8111-111111111111"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	want := []string{"aaaaaaa1 infra/main", "aaaaaaa2 kalfa/main", "aaaaaaa3 work/worker", "aaaaaaa4 /"}
	c := m.start()
	same(t, "the first start", c.list(), want)
	c.now = c.now.Add(time.Hour)
	check(t, "an hour later", c.Keep(ctx))
	c.Shutdown()
	same(t, "the next start", m.start().list(), want)
	// The old version reads the list of this one too.
	var saved struct{ Version int }
	if _, err := jsonfile.Read(m.state(), &saved); err != nil || saved.Version != 1 {
		t.Errorf("the saved list: version %d, %v", saved.Version, err)
	}
}

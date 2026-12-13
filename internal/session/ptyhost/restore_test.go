package ptyhost

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/session"
)

// The test agent prints how it was started, then echoes its input until
// Ctrl-D. The picky one cannot resume, as Claude Code cannot resume a session
// id with no conversation.
const (
	agentScript = `printf 'args:%s\n' "$*"; cat`
	pickyScript = `if [ "$1" = resume ]; then exit 3; fi; printf 'args:%s\n' "$*"; cat`
	kindAgent   = session.Kind("agent")
	kindPicky   = session.Kind("picky")
	kindShell   = session.Kind("shell")
)

// testSize is wide enough for a whole agent id on one line.
var testSize = session.Size{Cols: 80, Rows: 10}

func restoreOptions(t *testing.T) Options {
	t.Helper()
	agent := func(script string) Program {
		return Program{Argv: []string{"bash", "-c", script, "agent"}, Start: []string{"start", idArg}, Resume: []string{"resume", idArg}}
	}
	return Options{
		Programs: map[session.Kind]Program{
			kindAgent: agent(agentScript),
			kindPicky: agent(pickyScript),
			kindShell: {Argv: []string{"bash", "-c", `printf 'shell\n'; cat`}},
		},
		Env:       os.Environ(),
		StateFile: filepath.Join(t.TempDir(), "state", "sessions.json"),
	}
}

func create(t *testing.T, h *Host, kind session.Kind, dir string) session.Info {
	t.Helper()
	info, err := h.Create(session.Spec{Kind: kind, Dir: dir, Size: testSize})
	if err != nil {
		t.Fatal(err)
	}
	return info
}

func savedIDs(t *testing.T, path string) []string {
	t.Helper()
	var f stateFile
	if _, err := jsonfile.Read(path, &f); err != nil {
		t.Fatal(err)
	}
	ids := []string{}
	for _, r := range f.Sessions {
		ids = append(ids, r.ID)
	}
	return ids
}

func eventually(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("not within 5 s: %s", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestProgramCommand(t *testing.T) {
	claude := Program{Argv: []string{"claude"}, Start: []string{"--session-id", idArg}, Resume: []string{"--resume", idArg}, Prompt: []string{promptArg}}
	pi := Program{Argv: []string{"pi"}, Start: []string{"--session-id", idArg}, Prompt: []string{"--", promptArg}}
	cases := []struct {
		p      Program
		resume bool
		prompt string
		want   []string
	}{
		{claude, false, "", []string{"claude", "--session-id", "u"}},
		{claude, true, "", []string{"claude", "--resume", "u"}},
		{claude, false, "do {id}", []string{"claude", "--session-id", "u", "do {id}"}},
		{claude, true, "do it", []string{"claude", "--resume", "u"}}, // a resume never gets it again
		{pi, true, "", []string{"pi", "--session-id", "u"}},
		{pi, false, "do it", []string{"pi", "--session-id", "u", "--", "do it"}},
		{Program{Argv: []string{"bash", "-l"}}, true, "", []string{"bash", "-l"}},
	}
	for _, c := range cases {
		if got := c.p.command("u", c.resume, c.prompt); !reflect.DeepEqual(got, c.want) {
			t.Errorf("command(resume %v, %q) = %q, want %q", c.resume, c.prompt, got, c.want)
		}
	}
	uuid := regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	if id := newAgentID(); !uuid.MatchString(id) || id == newAgentID() {
		t.Errorf("newAgentID: %q", id)
	}
}

// TestSavedListFollowsTheSessions: a session the Operator closes and one
// whose program ends leave the list; Shutdown keeps it.
func TestSavedListFollowsTheSessions(t *testing.T) {
	opts := restoreOptions(t)
	h := New(opts)
	t.Cleanup(h.Shutdown)
	dir := t.TempDir()
	a := create(t, h, kindAgent, dir)
	b := create(t, h, kindShell, dir)
	c := create(t, h, kindAgent, dir)
	if a.Agent == "" || b.Agent != "" || a.Agent == c.Agent {
		t.Fatalf("agent ids: %q, %q, %q", a.Agent, b.Agent, c.Agent)
	}
	if got := savedIDs(t, opts.StateFile); !reflect.DeepEqual(got, []string{a.ID, b.ID, c.ID}) {
		t.Fatalf("saved %v", got)
	}
	if err := h.Close(b.ID); err != nil {
		t.Fatal(err)
	}
	waitSnapshot(t, h, c.ID, "args:start "+c.Agent).Detach()
	if err := h.Write(c.ID, []byte{4}); err != nil { // Ctrl-D: cat ends
		t.Fatal(err)
	}
	eventually(t, "only a stays saved", func() bool { return reflect.DeepEqual(savedIDs(t, opts.StateFile), []string{a.ID}) })

	h.Shutdown()
	if got := savedIDs(t, opts.StateFile); !reflect.DeepEqual(got, []string{a.ID}) {
		t.Fatalf("after Shutdown: saved %v, want [%s]", got, a.ID)
	}
}

func TestRestoreResumesAfterShutdown(t *testing.T) {
	opts := restoreOptions(t)
	first := New(opts)
	dir := t.TempDir()
	a := create(t, first, kindAgent, dir)
	s := create(t, first, kindShell, dir)
	first.Shutdown()

	next := New(opts)
	t.Cleanup(next.Shutdown)
	started, errs := next.Restore()
	if len(errs) != 0 || len(started) != 2 {
		t.Fatalf("Restore: %+v, %v", started, errs)
	}
	resumed := waitSnapshot(t, next, a.ID, "args:resume "+a.Agent)
	resumed.Detach()
	// The shell is a new one, and its screen says why.
	again := waitSnapshot(t, next, s.ID, "shell")
	again.Detach()
	const notice = "core started again"
	if !strings.Contains(string(again.Snapshot()), notice) || strings.Contains(string(resumed.Snapshot()), notice) {
		t.Errorf("the notice belongs to the shell alone:\nthe shell %q\nthe agent %q", again.Snapshot(), resumed.Snapshot())
	}
	list := next.List()
	if len(list) != 2 || list[0].ID != a.ID || list[0].Agent != a.Agent || !list[0].Started.Equal(a.Started) || list[1].ID != s.ID {
		t.Fatalf("List after Restore: %+v", list)
	}
}

// TestAFirstPromptIsNotSentAgain: a new agent gets its first prompt on its
// command line; the agent resumed after a core restart does not.
func TestAFirstPromptIsNotSentAgain(t *testing.T) {
	opts := restoreOptions(t)
	p := opts.Programs[kindAgent]
	p.Prompt = []string{"--", promptArg}
	opts.Programs[kindAgent] = p
	first := New(opts)
	dir := t.TempDir()
	a, err := first.Create(session.Spec{Kind: kindAgent, Dir: dir, Size: testSize, Prompt: "do the note"})
	if err != nil {
		t.Fatal(err)
	}
	waitSnapshot(t, first, a.ID, "args:start "+a.Agent+" -- do the note").Detach()
	if _, err := first.Create(session.Spec{Kind: kindShell, Dir: dir, Size: testSize, Prompt: "do the note"}); !errors.Is(err, session.ErrNoPrompt) {
		t.Errorf("a shell with a first prompt: %v, want ErrNoPrompt", err)
	}
	first.Shutdown()

	next := New(opts)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	att := waitSnapshot(t, next, a.ID, "args:resume "+a.Agent)
	defer att.Detach()
	if snap := string(att.Snapshot()); strings.Contains(snap, "do the note") {
		t.Errorf("the resumed agent got the first prompt again:\n%q", snap)
	}
}

func TestRestoreStartsNewWhenTheResumeFails(t *testing.T) {
	opts := restoreOptions(t)
	first := New(opts)
	p := create(t, first, kindPicky, t.TempDir())
	first.Shutdown()

	next := New(opts)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	eventually(t, "the agent starts new", func() bool {
		a, err := next.Attach(p.ID) // the failed resume may still be the one listed
		if err != nil {
			return false
		}
		defer a.Detach()
		return strings.Contains(string(a.Snapshot()), "args:start "+p.Agent)
	})
	if got := savedIDs(t, opts.StateFile); !reflect.DeepEqual(got, []string{p.ID}) {
		t.Fatalf("saved %v", got)
	}
}

func TestCloseAfterRestoreDoesNotRestart(t *testing.T) {
	opts := restoreOptions(t)
	first := New(opts)
	a := create(t, first, kindAgent, t.TempDir())
	first.Shutdown()

	next := New(opts)
	t.Cleanup(next.Shutdown)
	next.Restore()
	if err := next.Close(a.ID); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the list is empty", func() bool { return len(next.List()) == 0 && len(savedIDs(t, opts.StateFile)) == 0 })
	time.Sleep(200 * time.Millisecond)
	if list := next.List(); len(list) != 0 {
		t.Fatalf("a closed session came back: %+v", list)
	}
}

func TestRestoreDropsWhatCannotStart(t *testing.T) {
	opts := restoreOptions(t)
	err := jsonfile.Write(opts.StateFile, stateFile{Version: stateVersion, Sessions: []record{
		{ID: "gone", Kind: kindShell, Dir: filepath.Join(t.TempDir(), "gone"), Size: testSize},
		{ID: "odd", Kind: "nosuch", Dir: t.TempDir(), Size: testSize},
	}})
	if err != nil {
		t.Fatal(err)
	}
	h := New(opts)
	t.Cleanup(h.Shutdown)
	if started, errs := h.Restore(); len(started) != 0 || len(errs) != 2 {
		t.Fatalf("Restore: %+v, %v", started, errs)
	}
	if got := savedIDs(t, opts.StateFile); len(got) != 0 {
		t.Fatalf("saved %v, want none", got)
	}
}

// TestAKalfaAgentReachesTheProgramAndStaysAfterARestart: the Agent and the
// role are in the program's environment and in the list, and a session that
// the next core restores keeps both.
func TestAKalfaAgentReachesTheProgramAndStaysAfterARestart(t *testing.T) {
	opts := restoreOptions(t)
	opts.Programs[kindAgent] = Program{Argv: []string{"bash", "-c", `printf 'for:%s/%s\n' "$KALFA_AGENT" "$KALFA_AGENT_ROLE"; cat`, "agent"}, Start: []string{"start", idArg}, Resume: []string{"resume", idArg}}
	first := New(opts)
	ids := map[string]string{} // by role
	check := func(when string, h *Host) {
		t.Helper()
		got := map[string]string{}
		for _, s := range h.List() {
			waitSnapshot(t, h, s.ID, "for:infra/"+s.KalfaRole).Detach()
			if s.KalfaAgent == "infra" {
				got[s.KalfaRole] = s.ID
			}
		}
		if !reflect.DeepEqual(got, ids) {
			t.Fatalf("%s: %v, want %v", when, got, ids)
		}
	}
	for _, role := range []string{"main", "orchestrator"} {
		info, err := first.Create(session.Spec{Kind: kindAgent, Dir: t.TempDir(), Size: testSize, KalfaAgent: "infra", KalfaRole: role})
		if err != nil {
			t.Fatal(err)
		}
		ids[role] = info.ID
	}
	check("List", first)
	first.Shutdown()

	next := New(opts)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	check("List after Restore", next)
}

// TestTheStartingSessionStaysAfterARestart: a session names the one that
// started it, also once that one has ended and after a core restart.
func TestTheStartingSessionStaysAfterARestart(t *testing.T) {
	opts := restoreOptions(t)
	first := New(opts)
	dir := t.TempDir()
	starter := create(t, first, kindAgent, dir)
	started, err := first.Create(session.Spec{Kind: kindAgent, Dir: dir, Size: testSize, StartedBy: starter.ID})
	if err != nil || started.StartedBy != starter.ID || starter.StartedBy != "" {
		t.Fatalf("Create: %+v by %+v, %v", started, starter, err)
	}
	if err := first.Close(starter.ID); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the starter left the list", func() bool { return len(first.List()) == 1 })
	first.Shutdown()

	next := New(opts)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	if l := next.List(); len(l) != 1 || l[0].ID != started.ID || l[0].StartedBy != starter.ID {
		t.Fatalf("List after Restore: %+v", l)
	}
}

func TestABadKalfaAgentIsRefused(t *testing.T) {
	h := New(restoreOptions(t))
	t.Cleanup(h.Shutdown)
	dir := t.TempDir()
	for _, c := range []struct {
		name        string
		kind        session.Kind
		agent, role string
	}{
		{"an upper-case name", kindAgent, "Infra", ""},
		{"an unknown role", kindAgent, "infra", "boss"},
		{"a role with no Agent", kindAgent, "", "main"},
		{"a program that is no agent", kindShell, "infra", "main"},
	} {
		_, err := h.Create(session.Spec{Kind: c.kind, Dir: dir, Size: testSize, KalfaAgent: c.agent, KalfaRole: c.role})
		if !errors.Is(err, session.ErrBadAgent) {
			t.Errorf("%s: %v, want ErrBadAgent", c.name, err)
		}
	}
	if n := len(h.List()); n != 0 {
		t.Fatalf("%d sessions started", n)
	}
}

// TestAMainSessionIsDueUntilOneRunsOrTheOperatorClosesIt: the saved list keeps
// the main session of an Agent whose program ended by itself, and no other
// session that ended.
func TestAMainSessionIsDueUntilOneRunsOrTheOperatorClosesIt(t *testing.T) {
	opts := restoreOptions(t)
	h := New(opts)
	t.Cleanup(h.Shutdown)
	start := func(role string) session.Info {
		t.Helper()
		info, err := h.Create(session.Spec{Kind: kindAgent, Dir: t.TempDir(), Size: testSize, KalfaAgent: "infra", KalfaRole: role})
		if err != nil {
			t.Fatal(err)
		}
		waitSnapshot(t, h, info.ID, "args:start").Detach()
		return info
	}
	exit := func(s session.Info) {
		t.Helper()
		if err := h.Write(s.ID, []byte{4}); err != nil { // Ctrl-D: cat ends
			t.Fatal(err)
		}
	}
	check := func(what string, due, saved []string) {
		t.Helper()
		eventually(t, what, func() bool {
			got := []string{}
			for _, s := range h.DueMains() {
				got = append(got, s.ID)
			}
			return reflect.DeepEqual(got, due) && reflect.DeepEqual(savedIDs(t, opts.StateFile), saved)
		})
	}
	exit(start("worker"))
	check("a worker that ended is not due", []string{}, []string{})
	first, second := start("main"), start("main")
	exit(first)
	check("only the second main session is left, and none is due beside it", []string{}, []string{second.ID})
	exit(second)
	check("the second one is due, and saved", []string{second.ID}, []string{second.ID})
	third := start("main")
	check("a new one takes its place", []string{}, []string{third.ID})
	if err := h.Close(third.ID); err != nil {
		t.Fatal(err)
	}
	check("the Operator closed it", []string{}, []string{})

	exit(start("main"))
	eventually(t, "it is due", func() bool { return len(h.DueMains()) == 1 })
	h.DropMain("infra")
	check("it was given up", []string{}, []string{})
}

// TestCloseReturnsOnceTheSessionLeftTheList: the next reader of the list, such
// as an Agent that is opened again at once, does not get the closed session.
func TestCloseReturnsOnceTheSessionLeftTheList(t *testing.T) {
	opts := restoreOptions(t)
	var told atomic.Bool
	opts.OnEnd = func(session.Info, bool) {
		time.Sleep(50 * time.Millisecond) // the list changed before this
		told.Store(true)
	}
	h := New(opts)
	t.Cleanup(h.Shutdown)
	info, err := h.Create(session.Spec{Kind: kindAgent, Dir: t.TempDir(), Size: testSize})
	if err != nil {
		t.Fatal(err)
	}
	if err := h.Close(info.ID); err != nil {
		t.Fatal(err)
	}
	if list := h.List(); len(list) != 0 || !told.Load() {
		t.Errorf("after the close: %+v, the end told: %v", list, told.Load())
	}
}

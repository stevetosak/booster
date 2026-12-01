package ptyhost

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// TestRenameOutlivesTheCore: the next core has the name, also of an agent
// that did not resume and started new.
func TestRenameOutlivesTheCore(t *testing.T) {
	o := restoreOptions(t)
	h := New(o)
	ids := map[session.Kind]string{}
	for _, kind := range []session.Kind{kindAgent, kindPicky, kindShell} {
		ids[kind] = create(t, h, kind, t.TempDir()).ID
		if err := h.Rename(ids[kind], " my\n"+string(kind)); err != nil {
			t.Fatal(err)
		}
	}
	if err := h.Rename("none", "x"); !errors.Is(err, session.ErrNoSession) {
		t.Errorf("Rename of no session: %v", err)
	}
	h.Shutdown()

	next := New(o)
	defer next.Shutdown()
	if _, errs := next.Restore(); len(errs) > 0 {
		t.Fatal(errs)
	}
	eventually(t, "the agent that did not resume starts new", func() bool {
		a, err := next.Attach(ids[kindPicky])
		if err != nil {
			return false // the failed resume ended
		}
		defer a.Detach()
		return strings.Contains(string(a.Snapshot()), "args:start")
	})
	for _, s := range next.List() {
		if s.Name != "my "+string(s.Kind) {
			t.Errorf("%s: name %q", s.Kind, s.Name)
		}
	}
	if err := next.Rename(ids[kindAgent], ""); err != nil {
		t.Fatal(err)
	}
	for _, s := range next.List() {
		if s.ID == ids[kindAgent] && s.Name != "" {
			t.Errorf("the name taken away: %q", s.Name)
		}
	}
}

// TestSessionInALinkedFolder is in the folder behind the link.
func TestSessionInALinkedFolder(t *testing.T) {
	h := New(restoreOptions(t))
	defer h.Shutdown()
	real, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(real, link); err != nil {
		t.Fatal(err)
	}
	if s := create(t, h, kindShell, link); s.Dir != real {
		t.Errorf("the session is in %s, want %s", s.Dir, real)
	}
}

// TestOnChange: each change of the list is told.
func TestOnChange(t *testing.T) {
	o := restoreOptions(t)
	var changes atomic.Int32
	o.OnChange = func() { changes.Add(1) }
	o.Programs["titled"] = Program{Argv: []string{"bash", "-c", `read -r; printf '\033]0;✳ ready\007'; cat`, "titled"}, Start: []string{idArg}, Source: agentstate.Titles}
	o.Programs["shelly"] = Program{Argv: []string{"bash", "-c", `read -r; printf '\033]0;folder\007'; cat`}}
	h := New(o)
	defer h.Shutdown()

	told := func(what string, do func()) {
		t.Helper()
		before := changes.Load()
		do()
		eventually(t, "a change told after "+what, func() bool { return changes.Load() > before })
	}
	var agent, shell session.Info
	told("a start", func() { agent = create(t, h, "titled", t.TempDir()) })
	told("a shell's start", func() { shell = create(t, h, "shelly", t.TempDir()) })
	told("a rename", func() { _ = h.Rename(agent.ID, "x") })
	told("a report", func() { report(t, h, agent.ID, agentstate.Report{Event: agentstate.Prompted}) })
	told("another agent id", func() { report(t, h, agent.ID, agentstate.Report{Event: agentstate.Renewed, Agent: "other"}) })
	told("a title", func() { _ = h.Write(agent.ID, []byte("go\r")) })
	eventually(t, "the title without its glyph", func() bool { return titleOf(h, agent.ID) == "ready" })
	told("a shell's title", func() { _ = h.Write(shell.ID, []byte("go\r")) })
	eventually(t, "the shell's title", func() bool { return titleOf(h, shell.ID) == "folder" })
	told("a question", func() { report(t, h, agent.ID, agentstate.Report{Event: agentstate.Asked}) })
	told("Esc", func() { _ = h.Write(agent.ID, []byte("\x1b")) })
	told("an end", func() { _ = h.Close(shell.ID) })
}

func titleOf(h *Host, id string) string {
	for _, s := range h.List() {
		if s.ID == id {
			return s.Title
		}
	}
	return ""
}

package ptyhost

import (
	"errors"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/session"
)

func infoOf(t *testing.T, h *Host, id string) session.Info {
	t.Helper()
	for _, s := range h.List() {
		if s.ID == id {
			return s
		}
	}
	t.Fatalf("no session %s", id)
	return session.Info{}
}

// TestTheWorkShowsInTheListAndStaysAfterARestart: what the agent and the tap
// report is in the list, and the next core goes on from it.
func TestTheWorkShowsInTheListAndStaysAfterARestart(t *testing.T) {
	opts := restoreOptions(t)
	var changes atomic.Int32
	opts.OnChange = func() { changes.Add(1) }
	h := New(opts)
	agent := create(t, h, kindAgent, t.TempDir())
	shell := create(t, h, kindShell, t.TempDir())
	if h.Limits() != nil || agent.Usage != nil {
		t.Fatalf("at the start: limits %+v, usage %+v", h.Limits(), agent.Usage)
	}
	before := changes.Load()
	resets := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	usage := agentwork.Usage{Model: "Opus 5.5", Context: agentwork.Context{Tokens: 7}}
	limits := agentwork.Limits{FiveHour: &agentwork.Window{Percent: 35, ResetsAt: resets}}
	for _, r := range []agentwork.Report{
		{Usage: &usage, Limits: &limits},
		{Subagent: &agentwork.SubagentReport{Event: agentwork.Started, ID: "a1", Type: "Explore"}},
		{Files: []string{"/src/b.go"}},
		{Files: []string{"/src/a.go"}, By: "a1"},
	} {
		if err := h.ReportWork(agent.ID, r); err != nil {
			t.Fatal(err)
		}
	}
	check := func(h *Host, runs bool) {
		t.Helper()
		i := infoOf(t, h, agent.ID)
		if i.Usage == nil || *i.Usage != usage || i.FilesWritten != 2 || len(i.Subagents) != 1 || i.Subagents[0].Type != "Explore" || i.Subagents[0].Ended.IsZero() != runs {
			t.Errorf("Info: %+v", i)
		}
		if got := h.Limits(); !reflect.DeepEqual(got, &limits) {
			t.Errorf("Limits: %+v", got)
		}
		files, err := h.Files(agent.ID)
		if err != nil || len(files) != 2 || files[0].Path != "/src/b.go" || files[1].Subagent != "a1" {
			t.Errorf("Files: %+v, %v", files, err)
		}
	}
	check(h, true)
	eventually(t, "the changes are told", func() bool { return changes.Load() > before })
	if n := changes.Load() - before; n != 1 {
		t.Errorf("four reports at once told %d changes, want 1", n)
	}
	again := agentwork.Limits{FiveHour: &agentwork.Window{Percent: 35, ResetsAt: resets}}
	if err := h.ReportWork(agent.ID, agentwork.Report{Usage: &usage, Limits: &again}); err != nil || h.told.Load() {
		t.Errorf("a status line that says the same again is told as a change (%v)", err)
	}

	for id, want := range map[string]error{"none": session.ErrNoSession, shell.ID: session.ErrBadReport} {
		if err := h.ReportWork(id, agentwork.Report{Usage: &usage}); !errors.Is(err, want) {
			t.Errorf("ReportWork(%s): %v, want %v", id, err, want)
		}
	}
	if err := h.ReportWork(agent.ID, agentwork.Report{Files: []string{"a.go"}}); !errors.Is(err, session.ErrBadReport) {
		t.Errorf("a bad report: %v", err)
	}
	if files, err := h.Files(shell.ID); err != nil || len(files) != 0 {
		t.Errorf("a shell's files: %+v, %v", files, err)
	}
	if _, err := h.Files("none"); !errors.Is(err, session.ErrNoSession) {
		t.Errorf("no session's files: %v", err)
	}
	h.Shutdown()

	next := New(opts)
	t.Cleanup(next.Shutdown)
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	check(next, false)
}

// TestTheToolShowsOnlyInATurn: after an Esc no hook says that the tool ended.
func TestTheToolShowsOnlyInATurn(t *testing.T) {
	h := New(restoreOptions(t))
	t.Cleanup(h.Shutdown)
	agent := create(t, h, kindAgent, t.TempDir())
	tool := func() string {
		if now := infoOf(t, h, agent.ID).Tool; now != nil {
			return now.Name + " " + now.Detail
		}
		return ""
	}
	start := agentwork.Report{Tool: &agentwork.ToolReport{Event: agentwork.Started, ID: "t1", Name: "Bash", Detail: "make check"}}
	report(t, h, agent.ID, agentstate.Report{Event: agentstate.Prompted})
	if err := h.ReportWork(agent.ID, start); err != nil {
		t.Fatal(err)
	}
	if got := tool(); got != "Bash make check" {
		t.Errorf("while it works: %q", got)
	}
	report(t, h, agent.ID, agentstate.Report{Event: agentstate.Asked, Detail: "Bash"})
	if got := tool(); got != "Bash make check" {
		t.Errorf("while it asks for the tool: %q", got)
	}
	report(t, h, agent.ID, agentstate.Report{Event: agentstate.Finished})
	if got := tool(); got != "" {
		t.Errorf("after the turn: %q", got)
	}
}

// TestTheWorkStaysWhenTheAgentStartsNew: an agent that could not resume keeps
// the work, as it keeps its name.
func TestTheWorkStaysWhenTheAgentStartsNew(t *testing.T) {
	opts := restoreOptions(t)
	first := New(opts)
	p := create(t, first, kindPicky, t.TempDir())
	if err := first.ReportWork(p.ID, agentwork.Report{Files: []string{"/src/a.go"}}); err != nil {
		t.Fatal(err)
	}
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
	if got := infoOf(t, next, p.ID).FilesWritten; got != 1 {
		t.Errorf("%d files after the new start, want 1", got)
	}
}

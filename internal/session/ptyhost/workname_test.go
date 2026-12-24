package ptyhost

import (
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/session"
)

// TestOnReport: of the prompts that begin a turn only those that the Operator
// typed are their own; not one that the core typed or gave at the start, and not
// one that the program gave itself.
func TestOnReport(t *testing.T) {
	o := restoreOptions(t)
	p := o.Programs[kindAgent]
	p.Prompt = []string{"--", promptArg}
	o.Programs[kindAgent] = p
	var told []string
	o.OnReport = func(_ string, r agentstate.Report, own bool) {
		if own {
			told = append(told, r.Prompt)
		}
	}
	h := New(o)
	defer h.Shutdown()
	a, err := h.Create(session.Spec{Kind: kindAgent, Dir: t.TempDir(), Size: testSize, Prompt: "kalfa worker: do it"})
	if err != nil {
		t.Fatal(err)
	}
	report(t, h, a.ID, agentstate.Report{Event: agentstate.Started, Agent: a.Agent})
	for _, r := range []agentstate.Report{
		{Event: agentstate.Prompted, Prompt: "kalfa worker: do it"},
		{Event: agentstate.Prompted, Prompt: "draw the harbor map"},
		{Event: agentstate.Prompted, Prompt: "a background task ended", Woken: true, Untyped: true},
		{Event: agentstate.Prompted, Prompt: "a message of another session", Untyped: true},
		{Event: agentstate.Prompted, Prompt: "and the piers"},
	} {
		report(t, h, a.ID, r)
		report(t, h, a.ID, agentstate.Report{Event: agentstate.Finished})
	}
	if want := []string{"draw the harbor map", "and the piers"}; !slices.Equal(told, want) {
		t.Errorf("the Operator's own: %q, want %q", told, want)
	}
}

// TestTheWorkNameOutlivesTheCore, and the Operator's name stands before it.
func TestTheWorkNameOutlivesTheCore(t *testing.T) {
	o := restoreOptions(t)
	changes := 0
	o.OnChange = func() { changes++ }
	first := New(o)
	a := create(t, first, kindAgent, t.TempDir())
	before := changes
	first.SetWorkName(a.ID, " Harbor\nmap ")
	if changes != before+1 {
		t.Errorf("%d changes told of one name", changes-before)
	}
	first.SetWorkName(a.ID, "Harbor map") // the same
	first.SetWorkName("gone", "Harbor map")
	if changes != before+1 {
		t.Error("a change told with no other name")
	}
	first.Shutdown()

	// An older build reads the same file, so the name is a field beside the others.
	if b, err := os.ReadFile(o.StateFile); err != nil || !strings.Contains(string(b), `"workName"`) {
		t.Fatalf("the state file: %v", err)
	}
	next := New(o)
	defer next.Shutdown()
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	called := func() string { return infoOf(t, next, a.ID).Called() }
	if got := called(); got != "Harbor map" {
		t.Errorf("after the restart it is called %q", got)
	}
	if err := next.Rename(a.ID, "My map"); err != nil {
		t.Fatal(err)
	}
	next.SetWorkName(a.ID, "Ferry times")
	if got := called(); got != "My map" {
		t.Errorf("with the Operator's name it is called %q", got)
	}
	if err := next.Rename(a.ID, ""); err != nil {
		t.Fatal(err)
	}
	if got := called(); got != "Ferry times" {
		t.Errorf("with the Operator's name emptied it is called %q", got)
	}
}

// TestTheBriefOutlivesTheCore, and one of a session that ended has no place here.
func TestTheBriefOutlivesTheCore(t *testing.T) {
	o := restoreOptions(t)
	changes := 0
	o.OnChange = func() { changes++ }
	first := New(o)
	a := create(t, first, kindAgent, t.TempDir())
	before := changes
	b := session.Brief{Task: "Draw a map of the harbor", Status: "The piers come next", At: time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)}
	if !first.SetBrief(a.ID, &b) || first.SetBrief("gone", &b) || changes != before+1 {
		t.Errorf("%d changes told of one brief", changes-before)
	}
	first.Shutdown()

	next := New(o)
	defer next.Shutdown()
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	if got := infoOf(t, next, a.ID).Brief; got == nil || *got != b {
		t.Errorf("after the restart it has %+v", got)
	}
	next.SetBrief(a.ID, nil)
	if got := infoOf(t, next, a.ID).Brief; got != nil {
		t.Errorf("taken away, it has %+v", got)
	}
}

package ptyhost

import (
	_ "embed"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/session"
)

// The prompts that wait while the Operator writes. The agent draws the input
// box of Claude Code, so what stands in it is read off its screen.

//go:embed testdata/claude-stand-in.sh
var boxedScript string

const (
	kindBoxed    = session.Kind("boxed")
	kindReported = session.Kind("reported")
	ctrlP        = "\x10" // the stand-in's menu
	ctrlS        = "\x13"
)

func draftOptions(t *testing.T) Options {
	t.Helper()
	o := restoreOptions(t)
	o.timing = fastTiming
	boxed := Program{Argv: []string{"bash", "-c", boxedScript, "boxed"}, Start: []string{"start", idArg}, Resume: []string{"resume", idArg}, Input: InputClaude, Aside: ctrlS}
	o.Programs[kindBoxed] = boxed
	boxed.Input, boxed.Aside = InputReported, ""
	o.Programs[kindReported] = boxed
	return o
}

// desk is one agent session with what the tests do to it.
type desk struct {
	t  *testing.T
	h  *Host
	id string
}

// newDesk starts an agent that draws an input box and is idle.
func newDesk(t *testing.T, kind session.Kind) desk {
	t.Helper()
	h := New(draftOptions(t))
	t.Cleanup(h.Shutdown)
	d := desk{t, h, create(t, h, kind, t.TempDir()).ID}
	d.shows("❯ ")
	d.report(agentstate.Started)
	time.Sleep(2 * fastTiming.quiet)
	return d
}

func (d desk) report(e agentstate.Event) {
	d.t.Helper()
	report(d.t, d.h, d.id, agentstate.Report{Event: e})
}

func (d desk) keys(keys string) {
	d.t.Helper()
	if err := d.h.Write(d.id, []byte(keys)); err != nil {
		d.t.Fatal(err)
	}
}

// text is the plain text on the screen.
func (d desk) text() string {
	d.t.Helper()
	s, err := d.h.get(d.id)
	if err != nil {
		d.t.Fatal(err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.scr.emu.String()
}

func (d desk) shows(want string) {
	d.t.Helper()
	for until := time.Now().Add(5 * time.Second); !strings.Contains(d.text(), want); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(until) {
			d.t.Fatalf("not within 5 s on the screen: %q; it shows:\n%s", want, d.text())
		}
	}
}

func (d desk) waiting() session.Waiting {
	d.t.Helper()
	for _, s := range d.h.List() {
		if s.ID == d.id && s.Waiting != nil {
			return *s.Waiting
		}
	}
	return session.Waiting{}
}

// waits sends a prompt and checks that it waits for the reason, and that the
// input keeps the draft as it is.
func (d desk) waits(prompt string, reason session.WaitReason, draft string) {
	d.t.Helper()
	if !send(d.t, d.h, d.id, prompt).Queued {
		d.t.Fatalf("%q was typed at once", prompt)
	}
	d.stays(prompt, reason, draft)
}

func (d desk) stays(prompt string, reason session.WaitReason, draft string) {
	d.t.Helper()
	time.Sleep(4 * fastTiming.quiet)
	if w := d.waiting(); w.Reason != reason || w.First != prompt {
		d.t.Fatalf("waiting: %+v, want %q for the reason %s", w, prompt, reason)
	}
	if text := d.text(); !strings.Contains(text, "❯ "+draft) || strings.Contains(text, prompt) {
		d.t.Fatalf("the draft %q is not as it was:\n%s", draft, text)
	}
}

func TestPromptWaitsForTheDraft(t *testing.T) {
	for what, draft := range map[string]func(d desk){
		"keys":    func(d desk) { d.keys("half"); d.keys(" a text") },
		"a paste": func(d desk) { d.keys("\x1b[200~half a text\x1b[201~") },
		"booster, without an Enter": func(d desk) {
			if _, err := d.h.Prompt(d.id, session.Prompt{Text: "half a text"}); err != nil {
				d.t.Fatal(err)
			}
		},
	} {
		t.Run(what, func(t *testing.T) {
			d := newDesk(t, kindBoxed)
			draft(d)
			d.waits("a result", session.WaitDraft, "half a text")
			d.keys(", now whole\r")
			d.shows("sent: half a text, now whole\n")
			d.report(agentstate.Prompted)
			if strings.Contains(d.text(), "a result") {
				t.Fatalf("typed into the turn of the draft:\n%s", d.text())
			}
			d.report(agentstate.Finished)
			d.shows("sent: a result\n")
			// The agent can show it before the host has taken it off the line.
			eventually(t, "none waits", func() bool { return d.waiting().Count == 0 })
		})
	}
}

// TestPromptFollowsAClearedDraft: no key says that the text is gone, only the
// screen.
func TestPromptFollowsAClearedDraft(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("oops")
	d.waits("a result", session.WaitDraft, "oops")
	d.keys("\x7f\x7f\x7f")
	d.stays("a result", session.WaitDraft, "o")
	d.keys("\x7f")
	d.shows("sent: a result\n")
}

// TestReportsOfTheTerminalAreNoDraft: what the terminal sends by itself, and
// the keys that only scroll, hold no prompt.
func TestReportsOfTheTerminalAreNoDraft(t *testing.T) {
	for _, kind := range []session.Kind{kindBoxed, kindReported} {
		d := newDesk(t, kind)
		d.keys("\x1b[O\x1b[I\x1b[<0;12;3M\x1b[<0;12;3m\x1b[<64;12;3M\x1b[5~")
		send(t, d.h, d.id, "a result")
		d.shows("sent: a result\n")
	}
}

// TestAnAnswerIsNoDraft: an answer to the agent's question holds the prompt
// no longer than the question itself.
func TestAnAnswerIsNoDraft(t *testing.T) {
	for _, kind := range []session.Kind{kindBoxed, kindReported} {
		d := newDesk(t, kind)
		d.report(agentstate.Prompted)
		d.report(agentstate.Asked)
		d.keys(ctrlP) // the question takes the box's place
		d.shows("1. One")
		d.waits("a result", session.WaitQuestion, "1. One")
		d.keys("\x1b[B")
		d.keys(ctrlP)
		d.report(agentstate.Answered)
		d.report(agentstate.Finished)
		d.shows("sent: a result\n")
	}
}

// TestPromptWaitsForAMenu: an idle agent may show a menu of the Operator's,
// where a prompt would pick something.
func TestPromptWaitsForAMenu(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("x")
	d.waits("a result", session.WaitDraft, "x")
	d.keys("\x7f" + ctrlP)
	d.stays("a result", session.WaitPanel, "1. One")
	if err := d.h.DeliverNow(d.id); !errors.Is(err, session.ErrNoInput) {
		t.Errorf("DeliverNow into a menu: %v", err)
	}
	d.keys(ctrlP)
	d.shows("sent: a result\n")
}

func TestPromptsKeepTheirOrderBehindADraft(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("mine")
	d.waits("first", session.WaitDraft, "mine")
	send(t, d.h, d.id, "second")
	send(t, d.h, d.id, "third")
	if w := d.waiting(); w.Count != 3 || w.First != "first" {
		t.Fatalf("waiting: %+v", w)
	}
	d.keys("\r")
	for _, sent := range []string{"mine", "first", "second", "third"} {
		d.shows("sent: " + sent + "\n")
		d.report(agentstate.Prompted)
		d.report(agentstate.Finished)
	}
	if text := d.text(); !strings.Contains(text, "sent: mine\nsent: first\nsent: second\nsent: third\n") {
		t.Errorf("the order:\n%s", text)
	}
}

// TestDeliverNowKeepsTheDraft: the first prompt is sent alone, also while the
// agent works, and the text is back in the input after it.
func TestDeliverNowKeepsTheDraft(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("half a text")
	d.waits("first", session.WaitDraft, "half a text")
	send(t, d.h, d.id, "second")
	if err := d.h.DeliverNow(d.id); err != nil {
		t.Fatal(err)
	}
	d.shows("sent: first\n")
	d.shows("❯ half a text\n")
	d.report(agentstate.Prompted)
	if w := d.waiting(); w.Count != 1 || w.First != "second" {
		t.Errorf("waiting after it: %+v", w)
	}
	if err := d.h.DeliverNow(d.id); err != nil { // into the turn
		t.Fatal(err)
	}
	d.shows("sent: first\nsent: second\n")
	d.shows("❯ half a text\n")
	if err := d.h.DeliverNow(d.id); !errors.Is(err, session.ErrNoneWaits) {
		t.Errorf("DeliverNow with none waiting: %v", err)
	}
}

// TestPromptNowKeepsTheDraft: a prompt for now, as a note that is sent or
// booster prompt -now, submits no text of the Operator's; one without an Enter
// joins it.
func TestPromptNowKeepsTheDraft(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("half")
	now := func(text string, submit bool) error {
		_, err := d.h.Prompt(d.id, session.Prompt{Text: text, Submit: submit})
		return err
	}
	if err := now("steer", true); err != nil {
		t.Fatal(err)
	}
	d.shows("sent: steer\n")
	d.shows("❯ half\n")
	if err := now(" and more", false); err != nil {
		t.Fatal(err)
	}
	d.shows("❯ half and more\n")
}

// TestNoPromptTakesASecondTextAside: the agent keeps one text aside, so with
// the Operator's own there a prompt for now is refused.
func TestNoPromptTakesASecondTextAside(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("first text")
	d.keys(ctrlS)
	d.keys("second text")
	d.waits("a result", session.WaitDraft, "second text")
	if err := d.h.DeliverNow(d.id); !errors.Is(err, session.ErrDraft) {
		t.Fatalf("DeliverNow: %v, want %v", err, session.ErrDraft)
	}
	if _, err := d.h.Prompt(d.id, session.Prompt{Text: "steer", Submit: true}); !errors.Is(err, session.ErrDraft) {
		t.Fatalf("a prompt for now: %v, want %v", err, session.ErrDraft)
	}
	d.stays("a result", session.WaitDraft, "second text")
	d.keys("\r")
	d.shows("sent: second text\n")
	d.shows("❯ first text\n") // the stand-in gave it back, as Claude Code does
	d.stays("a result", session.WaitDraft, "first text")
}

// TestNoPromptIntoATextOnlyTheKeysTell: where nothing but the keys says that
// text stands in the input, a prompt for now is refused and nothing is typed.
func TestNoPromptIntoATextOnlyTheKeysTell(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming)
	report(t, h, id, agentstate.Report{Event: agentstate.Started})
	if err := h.Write(id, []byte("half")); err != nil {
		t.Fatal(err)
	}
	readUntil(t, a, "half")
	if _, err := h.Prompt(id, session.Prompt{Text: "steer", Submit: true}); !errors.Is(err, session.ErrDraft) {
		t.Fatalf("a prompt for now: %v, want %v", err, session.ErrDraft)
	}
	notTyped(t, a, "steer", "into the Operator's text")
}

// TestTheReportedDraft: an agent that says itself whether text stands in its
// input, as pi does.
func TestTheReportedDraft(t *testing.T) {
	d := newDesk(t, kindReported)
	draft := func(stands bool) {
		t.Helper()
		if err := d.h.ReportDraft(d.id, stands); err != nil {
			t.Fatal(err)
		}
	}
	draft(false)
	d.keys("half")
	draft(true)
	d.waits("a result", session.WaitDraft, "half")
	d.keys("\x15")
	draft(false)
	d.shows("a result")

	shell := create(t, d.h, kindShell, t.TempDir()).ID
	if err := d.h.ReportDraft(shell, true); !errors.Is(err, session.ErrBadReport) {
		t.Errorf("a shell's draft: %v", err)
	}
}

func TestCloseWhenIdleWaitsForTheDraft(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("half")
	d.shows("❯ half")
	if !closeWhenIdle(t, d.h, d.id).Queued || !runsOn(t, d.h, d.id) {
		t.Fatal("the close took the Operator's text with it")
	}
	if w := d.waiting(); w.Count != 0 {
		t.Errorf("a close counts as a prompt: %+v", w)
	}
	d.keys("\x7f\x7f\x7f\x7f")
	if !ends(t, d.h, d.id) {
		t.Fatal("the program runs on after the text was cleared")
	}
}

// TestCloseWhenIdleWaitsForATextAside: a text that the Operator set aside
// themselves would end with the program, though the input is empty.
func TestCloseWhenIdleWaitsForATextAside(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("half")
	d.shows("❯ half")
	d.keys("\x13")
	d.shows("❯ Try")
	if !closeWhenIdle(t, d.h, d.id).Queued || !runsOn(t, d.h, d.id) {
		t.Fatal("the close took the text set aside with it")
	}
	d.keys("go on\r")
	d.report(agentstate.Prompted)
	d.shows("❯ half")
	d.report(agentstate.Finished)
	if !runsOn(t, d.h, d.id) {
		t.Fatal("the close took the text that came back with it")
	}
	d.keys("\x7f\x7f\x7f\x7f")
	if !ends(t, d.h, d.id) {
		t.Fatal("the program runs on after the text was cleared")
	}
}

// TestPromptThatCannotBeTypedWaits: several lines go only to a program that
// takes them as one paste, which an agent that opened an editor does not.
func TestPromptThatCannotBeTypedWaits(t *testing.T) {
	h, id, a := deliveryHost(t, fastTiming) // no bracketed paste
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	send(t, h, id, "one\ntwo")
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	notTyped(t, a, "one", "line by line")
	eventually(t, "it waits for an input", func() bool {
		w := desk{t, h, id}.waiting()
		return w.Count == 1 && w.Reason == session.WaitPanel
	})
}

// TestWaitingPromptsOutliveTheCore: the next core gives them to the resumed
// agent in their order, also when this one crashed. A close that waits is not
// kept: the agent was cut off in its turn.
func TestWaitingPromptsOutliveTheCore(t *testing.T) {
	o := draftOptions(t)
	h := New(o)
	d := desk{t, h, create(t, h, kindBoxed, t.TempDir()).ID}
	d.shows("❯ ")
	d.report(agentstate.Prompted)
	send(t, h, d.id, "first")
	closeWhenIdle(t, h, d.id)
	send(t, h, d.id, "second\nof two lines")
	saved := func(prompts int) func() bool {
		return func() bool {
			var f stateFile
			_, err := jsonfile.Read(o.StateFile, &f)
			return err == nil && len(f.Sessions) == 1 && len(f.Sessions[0].Prompts) == prompts
		}
	}
	eventually(t, "two prompts in the saved list", saved(2))
	ended := make(chan session.Info, 1)
	h.opts.OnEnd = func(i session.Info, _ bool) { ended <- i }
	h.Shutdown()

	d.h = New(o)
	defer d.h.Shutdown()
	if _, errs := d.h.Restore(); len(errs) > 0 {
		t.Fatal(errs)
	}
	if w := d.waiting(); w.Count != 2 || w.First != "first" {
		t.Fatalf("waiting after the restart: %+v", w)
	}
	d.shows("❯ ")
	d.report(agentstate.Started)
	d.shows("sent: first\n")
	d.report(agentstate.Prompted)
	d.report(agentstate.Finished)
	d.shows("sent: second | of two lines\n")
	eventually(t, "none in the saved list", saved(0))
	if len(ended) > 0 {
		t.Error("the prompts count as lost at the core's stop")
	}
}

// TestAnAgentThatCannotResumeKeepsItsPrompts: the one started new in its place
// gets them.
func TestAnAgentThatCannotResumeKeepsItsPrompts(t *testing.T) {
	o := draftOptions(t)
	h := New(o)
	id := create(t, h, kindPicky, t.TempDir()).ID
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	send(t, h, id, "a result")
	h.Shutdown()

	h = New(o)
	defer h.Shutdown()
	h.Restore()
	shows := func(want string) func() bool {
		return func() bool {
			a, err := h.Attach(id) // fails while the resumed one ends
			if err != nil {
				return false
			}
			defer a.Detach()
			return strings.Contains(string(a.Snapshot()), want)
		}
	}
	eventually(t, "the agent started new", shows("args:start"))
	report(t, h, id, agentstate.Report{Event: agentstate.Started})
	eventually(t, "the prompt", shows("a result"))
}

// TestTheReasonIsTold: OnChange hears that another reason holds the prompt, so
// the windows can say it.
func TestTheReasonIsTold(t *testing.T) {
	o := draftOptions(t)
	told := make(chan struct{}, 100)
	o.OnChange = func() { told <- struct{}{} }
	h := New(o)
	defer h.Shutdown()
	d := desk{t, h, create(t, h, kindBoxed, t.TempDir()).ID}
	d.shows("❯ ")
	d.report(agentstate.Prompted)
	d.keys("half")
	d.waits("a result", session.WaitTurn, "half")
	d.report(agentstate.Finished)
	time.Sleep(2 * fastTiming.poll)
	for len(told) > 0 {
		<-told
	}
	d.keys("\x7f\x7f\x7f\x7f" + ctrlP)
	eventually(t, "the menu is the reason", func() bool { return d.waiting().Reason == session.WaitPanel })
	if len(told) == 0 {
		t.Error("the change of the reason was not told")
	}
}

// ifReady sends a prompt that is typed now or not at all.
func (d desk) ifReady(prompt string) session.Delivery {
	d.t.Helper()
	got, err := d.h.Prompt(d.id, session.Prompt{Text: prompt, Submit: true, WhenIdle: true, IfReady: true})
	if err != nil {
		d.t.Fatal(err)
	}
	return got
}

// refuses checks that such a prompt is refused for the reason and leaves
// nothing: not on the screen, not in the line and not in the saved list.
func (d desk) refuses(reason session.WaitReason, wait int) {
	d.t.Helper()
	if got := d.ifReady("now or never"); got != (session.Delivery{NotReady: reason}) {
		d.t.Fatalf("%+v, want it refused for the reason %s", got, reason)
	}
	time.Sleep(4 * fastTiming.quiet)
	if text := d.text(); strings.Contains(text, "now or never") {
		d.t.Fatalf("the refused prompt was typed:\n%s", text)
	}
	if w := d.waiting(); w.Count != wait {
		d.t.Fatalf("waiting: %+v, want %d", w, wait)
	}
	saved, err := os.ReadFile(d.h.opts.StateFile)
	if err != nil {
		d.t.Fatal(err)
	}
	if strings.Contains(string(saved), "now or never") {
		d.t.Fatalf("the refused prompt is in the saved list:\n%s", saved)
	}
}

func TestPromptIfReadyIsTypedIntoAReadyAgent(t *testing.T) {
	d := newDesk(t, kindBoxed)
	if got := d.ifReady("now or never"); got != (session.Delivery{}) {
		t.Fatalf("%+v, want it typed", got)
	}
	d.shows("sent: now or never\n")
}

// TestPromptIfReadyIsRefused: each thing that holds a waiting prompt refuses
// one that does not wait, and the prompt does not come later either.
func TestPromptIfReadyIsRefused(t *testing.T) {
	for what, c := range map[string]struct {
		reason session.WaitReason
		hold   func(d desk)
		free   func(d desk)
	}{
		"a turn": {session.WaitTurn,
			func(d desk) { d.report(agentstate.Prompted) },
			func(d desk) { d.report(agentstate.Finished) }},
		"a question": {session.WaitQuestion,
			func(d desk) { d.report(agentstate.Prompted); d.report(agentstate.Asked) },
			func(d desk) { d.report(agentstate.Answered); d.report(agentstate.Finished) }},
		"a draft": {session.WaitDraft,
			func(d desk) { d.keys("half"); d.shows("❯ half") },
			func(d desk) { d.keys("\x7f\x7f\x7f\x7f") }},
		"a menu": {session.WaitPanel,
			func(d desk) {
				d.keys("x")
				d.shows("❯ x")
				d.refuses(session.WaitDraft, 0) // the core has seen the box: what is not it is a menu
				d.keys("\x7f" + ctrlP)
				d.shows("1. One")
				time.Sleep(2 * fastTiming.quiet)
			},
			func(d desk) { d.keys(ctrlP) }},
	} {
		t.Run(what, func(t *testing.T) {
			d := newDesk(t, kindBoxed)
			c.hold(d)
			d.refuses(c.reason, 0)
			c.free(d)
			d.shows("❯ Try")
			time.Sleep(4 * fastTiming.quiet)
			if text := d.text(); strings.Contains(text, "now or never") {
				t.Fatalf("typed once the agent was ready:\n%s", text)
			}
		})
	}
}

func TestPromptIfReadyIsRefusedBeforeTheAgentIsQuiet(t *testing.T) {
	o := draftOptions(t)
	o.timing.quiet = time.Minute
	h := New(o)
	t.Cleanup(h.Shutdown)
	d := desk{t, h, create(t, h, kindBoxed, t.TempDir()).ID}
	d.shows("❯ ")
	d.report(agentstate.Started)
	d.refuses(session.WaitQuiet, 0)
}

// TestPromptIfReadyFollowsNoUntakenPrompt: the agent is idle until it takes
// the prompt before, and a second one typed then joins its turn.
func TestPromptIfReadyFollowsNoUntakenPrompt(t *testing.T) {
	d := newDesk(t, kindBoxed)
	send(t, d.h, d.id, "first")
	d.shows("sent: first\n")
	d.refuses(session.WaitTurn, 0)
}

// TestPromptIfReadyNeedsAnEmptyLine: a prompt or a close that waits comes
// first, whatever holds it.
func TestPromptIfReadyNeedsAnEmptyLine(t *testing.T) {
	d := newDesk(t, kindBoxed)
	d.keys("half")
	d.waits("first", session.WaitDraft, "half")
	d.refuses(session.WaitQueue, 1)
	d.keys("\x7f\x7f\x7f\x7f")
	d.shows("sent: first\n")

	d = newDesk(t, kindBoxed)
	d.keys("half")
	d.shows("❯ half")
	closeWhenIdle(t, d.h, d.id)
	d.refuses(session.WaitQueue, 0)
}

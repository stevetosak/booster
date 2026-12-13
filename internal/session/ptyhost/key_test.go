package ptyhost

import (
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/session"
)

// typedKeys is what Options.OnTyped was told.
type typedKeys struct {
	mu   sync.Mutex
	keys []string
}

func (k *typedKeys) add(id, key string) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.keys = append(k.keys, id+" "+key)
}

func (k *typedKeys) list() []string {
	k.mu.Lock()
	defer k.mu.Unlock()
	return slices.Clone(k.keys)
}

func keyedHost(t *testing.T, o Options) (*Host, *typedKeys) {
	t.Helper()
	var typed typedKeys
	o.timing, o.OnTyped = fastTiming, typed.add
	h := New(o)
	t.Cleanup(h.Shutdown)
	return h, &typed
}

func sendKeyed(t *testing.T, h *Host, id, text, key string) {
	t.Helper()
	d, err := h.Prompt(id, session.Prompt{Text: text, Submit: true, Key: key})
	if err != nil || !d.Queued {
		t.Fatalf("a prompt with the key %s: %+v, %v, want it in the line", key, d, err)
	}
}

func keysOf(t *testing.T, h *Host, id string) []string {
	t.Helper()
	for _, s := range h.List() {
		if s.ID == id && s.Waiting != nil {
			return s.Waiting.Keys
		}
	}
	return nil
}

// TestAPromptWithAKey goes through the line also to an idle agent, and the host
// tells once when it was typed.
func TestAPromptWithAKey(t *testing.T) {
	h, typed := keyedHost(t, restoreOptions(t))
	id := create(t, h, kindAgent, t.TempDir()).ID
	a := waitSnapshot(t, h, id, "args:")
	defer a.Detach()
	report(t, h, id, agentstate.Report{Event: agentstate.Started})
	sendKeyed(t, h, id, "the card", "c1")
	readUntil(t, a, "the card")
	eventually(t, "told that it was typed", func() bool { return slices.Equal(typed.list(), []string{id + " c1"}) })
	if found, err := h.Withdraw(id, "c1"); found || err != nil {
		t.Errorf("a typed prompt was taken back: %v, %v", found, err)
	}

	// Deliver now tells it too.
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	sendKeyed(t, h, id, "the next card", "c2")
	if err := h.DeliverNow(id); err != nil {
		t.Fatal(err)
	}
	eventually(t, "told of the second", func() bool { return slices.Equal(typed.list(), []string{id + " c1", id + " c2"}) })
}

func TestAPromptWithAKeyNeedsAnAgent(t *testing.T) {
	h, _ := keyedHost(t, restoreOptions(t))
	id := create(t, h, kindShell, t.TempDir()).ID
	if _, err := h.Prompt(id, session.Prompt{Text: "rm", Submit: true, Key: "c1"}); !errors.Is(err, session.ErrNoPrompt) {
		t.Errorf("to a shell: %v, want %v", err, session.ErrNoPrompt)
	}
}

// TestWithdraw takes one prompt out of the line, and the others keep their
// places.
func TestWithdraw(t *testing.T) {
	h, typed := keyedHost(t, restoreOptions(t))
	id := create(t, h, kindAgent, t.TempDir()).ID
	a := waitSnapshot(t, h, id, "args:")
	defer a.Detach()
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	sendKeyed(t, h, id, "card one", "c1")
	send(t, h, id, "a result")
	sendKeyed(t, h, id, "card two", "c2")
	if got := keysOf(t, h, id); !slices.Equal(got, []string{"c1", "c2"}) {
		t.Errorf("the keys that wait: %v", got)
	}
	if found, err := h.Withdraw(id, "c1"); !found || err != nil {
		t.Fatalf("withdraw: %v, %v", found, err)
	}
	if found, _ := h.Withdraw(id, "c1"); found {
		t.Error("withdrawn twice")
	}
	if found, _ := h.Withdraw(id, ""); found {
		t.Error("no key took a prompt with none")
	}
	if _, err := h.Withdraw("gone", "c1"); !errors.Is(err, session.ErrNoSession) {
		t.Errorf("of no session: %v", err)
	}
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	readUntil(t, a, "a result")
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	readUntil(t, a, "card two")
	eventually(t, "told of the second alone", func() bool { return slices.Equal(typed.list(), []string{id + " c2"}) })
	if strings.Contains(screenText(t, h, id), "card one") {
		t.Error("the withdrawn prompt was typed")
	}
}

// TestAPromptWithAKeyOutlivesTheCore: the next host has it under its key, and it
// is typed once.
func TestAPromptWithAKeyOutlivesTheCore(t *testing.T) {
	o := restoreOptions(t)
	first, before := keyedHost(t, o)
	id := create(t, first, kindAgent, t.TempDir()).ID
	waitSnapshot(t, first, id, "args:").Detach()
	report(t, first, id, agentstate.Report{Event: agentstate.Prompted})
	sendKeyed(t, first, id, "the card", "c1")
	first.Shutdown()
	if got := before.list(); len(got) != 0 {
		t.Fatalf("typed before the restart: %v", got)
	}

	next, typed := keyedHost(t, o)
	if _, errs := next.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	if got := keysOf(t, next, id); !slices.Equal(got, []string{"c1"}) {
		t.Fatalf("after the restart: %v", got)
	}
	report(t, next, id, agentstate.Report{Event: agentstate.Started})
	eventually(t, "typed by the next host", func() bool { return slices.Equal(typed.list(), []string{id + " c1"}) })
	next.Shutdown()

	last, typed := keyedHost(t, o)
	if _, errs := last.Restore(); len(errs) != 0 {
		t.Fatal(errs)
	}
	report(t, last, id, agentstate.Report{Event: agentstate.Started})
	time.Sleep(4 * fastTiming.quiet)
	if got := typed.list(); len(got) != 0 {
		t.Errorf("typed once more after another restart: %v", got)
	}
}

// TestNothingIsTypedOnceTheHostStops: the saved list has what waits, so a prompt
// that was typed after it would come twice, and one that came after it would be
// lost with no word.
func TestNothingIsTypedOnceTheHostStops(t *testing.T) {
	o := restoreOptions(t)
	h, typed := keyedHost(t, o)
	id := create(t, h, kindAgent, t.TempDir()).ID
	waitSnapshot(t, h, id, "args:").Detach()
	report(t, h, id, agentstate.Report{Event: agentstate.Prompted})
	sendKeyed(t, h, id, "the card", "c1")
	s, err := h.get(id)
	if err != nil {
		t.Fatal(err)
	}
	s.delivery.halt() // as Shutdown begins
	report(t, h, id, agentstate.Report{Event: agentstate.Finished})
	time.Sleep(4 * fastTiming.quiet)
	if got := typed.list(); len(got) != 0 {
		t.Errorf("typed while the host stops: %v", got)
	}
	for name, p := range map[string]session.Prompt{"with a key": {Text: "x", Submit: true, Key: "c2"}, "now": {Text: "x", Submit: true}, "when idle": {Text: "x", Submit: true, WhenIdle: true}} {
		if _, err := h.Prompt(id, p); !errors.Is(err, session.ErrStopping) {
			t.Errorf("a prompt %s: %v, want %v", name, err, session.ErrStopping)
		}
	}
	if err := h.DeliverNow(id); !errors.Is(err, session.ErrStopping) {
		t.Errorf("deliver now: %v, want %v", err, session.ErrStopping)
	}
	h.Shutdown()
	var f stateFile
	if _, err := jsonfile.Read(o.StateFile, &f); err != nil {
		t.Fatal(err)
	}
	if len(f.Sessions) != 1 || !slices.Equal(f.Sessions[0].Prompts, []savedPrompt{{Text: "the card", Submit: true, Key: "c1"}}) {
		t.Errorf("the next core finds %+v", f.Sessions)
	}
}

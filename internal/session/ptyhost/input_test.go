package ptyhost

import (
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
)

// typist drives an input as the host does, one second per step.
type typist struct {
	input
	now     time.Time
	drawnAt time.Time
	agent   agentstate.Activity
}

func newTypist(source InputSource) *typist {
	return &typist{input: input{source: source}, now: time.Now(), agent: agentstate.Activity{Status: agentstate.Status{State: agentstate.Idle}}}
}

// keys types, and the program draws what it got.
func (y *typist) keys(keys string) {
	y.now = y.now.Add(time.Second)
	y.typed([]byte(keys), y.agent, y.now)
	y.drawnAt = y.now
}

func (y *typist) stands(screen inputState) standing {
	return y.input.stands(screen, y.drawnAt, y.agent.Begun)
}

func TestKeysThatLeaveNoText(t *testing.T) {
	for what, keys := range map[string]string{
		"focus":                     "\x1b[I\x1b[O",
		"a click":                   "\x1b[<0;12;7M\x1b[<0;12;7m",
		"the wheel":                 "\x1b[<64;12;7M\x1b[<65;12;7M",
		"a click in the old form":   "\x1b[M !!",
		"PageUp and PageDown":       "\x1b[5~\x1b[6~\x1b[5;2~",
		"the terminal's attributes": "\x1b[?62;4c\x1b[>0;276;0c",
		"the cursor's place":        "\x1b[12;40R",
		"a mode's state":            "\x1b[?2026;2$y",
		"the colours":               "\x1b]11;rgb:1616/1818/1c1c\x1b\\\x1b]10;rgb:e6e6/e8e8/ebeb\x07",
		"the terminal's name":       "\x1bP>|xterm.js(6.1.0)\x1b\\",
		"the keyboard's flags":      "\x1b[?0u",
		"Ctrl+C":                    "\x03",
		"an Enter alone":            "\r",
		"nothing":                   "",
	} {
		y := newTypist(InputKeys)
		y.keys(keys)
		if got := y.stands(inputUnknown); got != standsNothing {
			t.Errorf("after %s (%q): %d stands in the input", what, keys, got)
		}
	}
}

func TestKeysThatMayLeaveText(t *testing.T) {
	for what, keys := range map[string]string{
		"a letter":                 "a",
		"a letter of another kind": "ж",
		"a paste":                  "\x1b[200~one\ntwo\x1b[201~",
		"a paste that ends a line": "\x1b[200~one\r\x1b[201~",
		"a text with its Enter":    "hello\r", // not taken yet
		"a new line":               "\\\r",
		"a new line by Alt+Enter":  "\x1b\r",
		"a text from the history":  "\x1b[A",
		"a text put back":          "\x19",
		"Esc":                      "\x1b", // Claude Code puts back a prompt that it interrupts at once
		"a letter after a click":   "\x1b[<0;12;7Mx",
	} {
		y := newTypist(InputKeys)
		y.keys(keys)
		if got := y.stands(inputUnknown); got != standsMaybe {
			t.Errorf("after %s (%q): %d stands in the input, want %d", what, keys, got, standsMaybe)
		}
	}
}

// TestKeysUntilTheTextIsSent: an Enter sent the text only once the agent took
// a prompt, since it also picks a command or a file from a list.
func TestKeysUntilTheTextIsSent(t *testing.T) {
	y := newTypist(InputKeys)
	check := func(after string, want standing) {
		t.Helper()
		if got := y.stands(inputUnknown); got != want {
			t.Errorf("after %s: %d, want %d", after, got, want)
		}
	}
	y.keys("look at @READ")
	y.keys("\r")
	check("an Enter that the agent did not take", standsMaybe)
	y.agent.Begun++
	check("a wake, or the Enter after all", standsNothing)
	y.keys("one")
	y.keys("\r")
	y.keys("two")
	y.agent.Begun++
	check("a text begun before the agent took the last one", standsMaybe)
	y.keys("\x03")
	check("Ctrl+C", standsNothing)
}

// TestAnswersAreNoDraft: what answers the agent's question stays in no input.
func TestAnswersAreNoDraft(t *testing.T) {
	y := newTypist(InputKeys)
	y.agent.Status.State = agentstate.Waiting
	for _, keys := range []string{"2", "\x1b[B", "\r", "an answer\r", "\x1b"} {
		y.keys(keys)
		if got := y.stands(inputUnknown); got != standsNothing {
			t.Errorf("after the answer %q: %d stands in the input", keys, got)
		}
	}
}

// TestTheScreenDecides: where Claude Code's input box shows, it says more than
// the keys: a text deleted by hand, one put back by the agent, and a menu.
func TestTheScreenDecides(t *testing.T) {
	y := newTypist(InputClaude)
	check := func(what string, screen inputState, want standing) {
		t.Helper()
		if got := y.stands(screen); got != want {
			t.Errorf("%s: %d, want %d", what, got, want)
		}
	}
	y.keys("a")
	check("a key, and no box seen yet", inputUnknown, standsMaybe)
	check("a key, and the box has it", inputDraft, standsDraft)
	y.keys("\x7f")
	check("the text deleted by hand", inputEmpty, standsNothing)
	check("a text with no key, as after an Esc", inputDraft, standsDraft)
	check("a menu in the box's place", inputUnknown, standsElse)

	// What was typed and is not drawn yet is not on the screen.
	y.now = y.now.Add(time.Second)
	y.typed([]byte("b"), y.agent, y.now)
	check("a key that is not drawn yet", inputEmpty, standsMaybe)
	y.drawnAt = y.now.Add(time.Millisecond)
	check("the key drawn", inputDraft, standsDraft)
}

func TestTheAgentsWordDecides(t *testing.T) {
	y := newTypist(InputReported)
	y.keys("a")
	if got := y.stands(inputUnknown); got != standsMaybe {
		t.Errorf("a key before any report: %d", got)
	}
	for _, draft := range []bool{true, false} {
		y.report(draft)
		if got, want := y.stands(inputUnknown), draftIf(draft); got != want {
			t.Errorf("reported %v: %d, want %d", draft, got, want)
		}
	}
}

// TestOneTextAside: Claude Code keeps one text aside; a second one would take
// its place, so none is set aside while one may be there.
func TestOneTextAside(t *testing.T) {
	y := newTypist(InputClaude)
	if y.holdsAside(y.agent.Begun) {
		t.Error("a new agent holds a text")
	}
	for _, keys := range []string{"\x13", "\x1b[115;5u"} {
		y.keys(keys)
		if !y.holdsAside(y.agent.Begun) {
			t.Errorf("after %q no text is aside", keys)
		}
		y.gaveBack()
		if y.holdsAside(y.agent.Begun) {
			t.Error("the text that the agent gave back is aside")
		}
	}
	y.keys("\x13")
	y.agent.Begun++
	if y.holdsAside(y.agent.Begun) {
		t.Error("the text is aside after the next turn began")
	}
}

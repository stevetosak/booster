package desktop

import (
	"context"
	"testing"

	"github.com/stevetosak/booster/internal/attention"
)

// TestFault: the Operator is told of each state that keeps the notifications
// away, also while the system's question has no answer, when it says denied.
func TestFault(t *testing.T) {
	for _, c := range []struct {
		status int
		asking bool
		fault  bool
	}{{2, false, false}, {3, false, false}, {2, true, false}, {0, true, true}, {1, true, true}, {1, false, true}, {0, false, true}, {-1, false, true}} {
		if f := faultOf(c.status, c.asking); (f != nil) != c.fault {
			t.Errorf("status %d, asking %v: %+v", c.status, c.asking, f)
		}
	}
	if asks, refused := faultOf(1, true), faultOf(1, false); asks.Why == refused.Why {
		t.Errorf("a question with no answer reads as a refusal: %q", asks.Why)
	}
}

// TestNoApp: a program that is in no app bundle, as this test, never calls the
// service, which would end it.
func TestNoApp(t *testing.T) {
	if name := appName(); name != "" {
		t.Skipf("the test runs in the app %s", name)
	}
	n := New("booster", func(attention.Subject) {}, func() { t.Error("the fault changed") })
	ctx, stop := context.WithCancel(context.Background())
	ended := make(chan struct{})
	go func() { n.Run(ctx); close(ended) }()
	n.Show(attention.Notice{About: attention.Subject{Session: "a"}, Title: "A"})
	stop()
	<-ended
	if f := n.Fault(); f != nil {
		t.Errorf("the fault is %+v", f)
	}
}

// TestID: a subject keeps its place, and the notices about nothing stay beside
// each other.
func TestID(t *testing.T) {
	n := New("booster", nil, nil)
	a := attention.Subject{Session: "a"}
	if n.idOf(a) != n.idOf(a) || n.idOf(a) == n.idOf(attention.Subject{Session: "a", Agent: "x"}) {
		t.Error("a subject has no id of its own")
	}
	if n.idOf(nothing) == n.idOf(nothing) {
		t.Error("two notices about nothing have one id")
	}
}

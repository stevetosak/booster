package sleep

import (
	"testing"
	"time"
)

// TestMacOSTellsOfASleep: the system takes booster as one that it tells and waits for. A
// sleep itself needs the Mac to sleep.
func TestMacOSTellsOfASleep(t *testing.T) {
	m := newMachine()
	for range 2 { // each wake takes it anew
		if allowed, err := m.take(); err != nil || allowed != 30*time.Second {
			t.Fatalf("taken for %v, %v", allowed, err)
		}
		m.free()
	}
}

package instance

import "testing"

func TestRuntimeDirIsBesideTheState(t *testing.T) {
	t.Setenv("XDG_RUNTIME_DIR", "")
	t.Setenv("XDG_STATE_HOME", "")
	t.Setenv("HOME", "/Users/op")
	t.Setenv("TMPDIR", "/var/folders/xy/T/")
	if got := (Instance{Name: Dev}).RuntimeDir(); got != "/Users/op/.local/state/booster-dev/run" {
		t.Errorf("the runtime folder is %s", got)
	}
}

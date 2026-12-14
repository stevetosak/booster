package instance

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestCurrent(t *testing.T) {
	cases := []struct {
		env, stamp, want string
	}{
		{"", "", Dev},
		{"", Main, Main},
		{"try-2", Main, "try-2"},
	}
	for _, c := range cases {
		t.Setenv(EnvName, c.env)
		stamped = c.stamp
		i, err := Current()
		if err != nil || i.Name != c.want {
			t.Errorf("env %q, stamp %q: %+v, %v; want %s", c.env, c.stamp, i, err, c.want)
		}
	}
	stamped = ""
	t.Setenv(EnvName, "../x")
	if _, err := Current(); err == nil {
		t.Error("a name with a path: no error")
	}
}

// TestChildEnv: only the main instance leaves Claude Code's updater on.
func TestChildEnv(t *testing.T) {
	for name, want := range map[string][]string{Main: nil, Dev: {"DISABLE_AUTOUPDATER=1"}, "try-2": {"DISABLE_AUTOUPDATER=1"}} {
		if got := (Instance{Name: name}).ChildEnv(); !slices.Equal(got, want) {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
	}
}

func TestFolders(t *testing.T) {
	t.Setenv("XDG_RUNTIME_DIR", "/run/user/1000")
	t.Setenv("XDG_STATE_HOME", "/s")
	t.Setenv("XDG_CONFIG_HOME", "/c")
	for _, c := range []struct{ name, folder string }{{Main, "booster"}, {Dev, "booster-dev"}} {
		if unit := (Instance{Name: c.name}).CoreUnit(); unit != c.folder+"-core" {
			t.Errorf("%s: the core's unit is %s", c.name, unit)
		}
		i := Instance{Name: c.name}
		state, _ := i.StateDir()
		config, _ := i.ConfigDir()
		if i.RuntimeDir() != filepath.Join("/run/user/1000", c.folder) || state != filepath.Join("/s", c.folder) || config != filepath.Join("/c", c.folder) {
			t.Errorf("%s: %s, %s, %s", c.name, i.RuntimeDir(), state, config)
		}
	}
	t.Setenv("HOME", "/home/op")
	for _, base := range []string{"relative", ""} {
		t.Setenv("XDG_STATE_HOME", base)
		t.Setenv("XDG_CONFIG_HOME", base)
		i := Instance{Name: Main}
		state, _ := i.StateDir()
		config, _ := i.ConfigDir()
		if state != "/home/op/.local/state/booster" || config != "/home/op/.config/booster" {
			t.Errorf("the XDG folders %q: %s, %s", base, state, config)
		}
	}
}

// TestOwnsData: another instance than the main one never writes to the Operator's
// data folder.
func TestOwnsData(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	live := filepath.Join(home, ".local", "share")
	if err := os.MkdirAll(live, 0o700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(home, "link")
	if err := os.Symlink(live, link); err != nil {
		t.Fatal(err)
	}
	for data, want := range map[string]bool{"": false, live: false, live + "/": false, link: false, "scratch": false, filepath.Join(home, "scratch"): true} {
		t.Setenv("XDG_DATA_HOME", data)
		if got := (Instance{Name: Dev}).OwnsData(); got != want {
			t.Errorf("the dev instance with the data folder %q: %v, want %v", data, got, want)
		}
		if !(Instance{Name: Main}).OwnsData() {
			t.Error("the main instance does not own its data")
		}
	}
}

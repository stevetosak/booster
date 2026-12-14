// Package instance names the running booster instance and its folders. The
// daily booster, built by `make install`, is the main instance; every other
// build is the dev instance, so a booster that an agent builds while it works
// on booster never reaches the Operator's daily core. BOOSTER_INSTANCE names
// another instance for one run. Each instance has its own runtime, state and
// config folders.
package instance

import (
	"cmp"
	"fmt"
	"os"
	"path/filepath"
	"regexp"

	"github.com/stevetosak/booster/internal/realpath"
)

const (
	Main = "main"
	Dev  = "dev"
	// EnvName names an instance for one run, before the build's own.
	EnvName = "BOOSTER_INSTANCE"
)

// stamped is the instance a build is made for; `make install` sets it to
// main with -ldflags -X.
var stamped string

var validName = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)

// Instance is one booster with its own core and folders.
type Instance struct {
	Name string
}

// Current is the instance that BOOSTER_INSTANCE names, else the build's own.
func Current() (Instance, error) {
	return named(cmp.Or(os.Getenv(EnvName), stamped, Dev))
}

func named(name string) (Instance, error) {
	if !validName.MatchString(name) {
		return Instance{}, fmt.Errorf("the instance name %q is not lowercase letters, digits and '-'", name)
	}
	return Instance{Name: name}, nil
}

// folder is the instance's folder in each XDG folder: booster for the main
// instance, booster-<name> for another.
func (i Instance) folder() string {
	if i.Name == Main {
		return "booster"
	}
	return "booster-" + i.Name
}

// AppName names the instance to the desktop: its desktop entry, its windows'
// class and its notifications.
func (i Instance) AppName() string { return i.folder() }

// CoreUnit is the name of the systemd user service the core runs as, where
// there is a systemd.
func (i Instance) CoreUnit() string { return i.folder() + "-core" }

// ChildEnv is what the programs that the instance's core starts get on top of
// their environment: outside the main instance Claude Code's updater is off.
// Claude Code keeps its versions below XDG_DATA_HOME, but the link that
// starts it below HOME. In an instance with a scratch data folder and the real
// home, the updater would point the Operator's claude into the scratch folder,
// and claude would be gone with it.
func (i Instance) ChildEnv() []string {
	if i.Name == Main {
		return nil
	}
	return []string{"DISABLE_AUTOUPDATER=1"}
}

// RuntimeDir holds the core's socket, lock, core.json and core.log: in
// $XDG_RUNTIME_DIR, which only the user can enter, else where the platform has
// a place for them (ownRuntimeDir).
func (i Instance) RuntimeDir() string {
	if base := os.Getenv("XDG_RUNTIME_DIR"); filepath.IsAbs(base) {
		return filepath.Join(base, i.folder())
	}
	return i.ownRuntimeDir()
}

// tempRuntimeDir is a per-user folder in the temp folder.
func (i Instance) tempRuntimeDir() string {
	return filepath.Join(os.TempDir(), fmt.Sprintf("%s-%d", i.folder(), os.Getuid()))
}

// StateDir holds what outlives a reboot but is not configuration (the
// session list): $XDG_STATE_HOME, else ~/.local/state.
func (i Instance) StateDir() (string, error) { return i.dirIn("XDG_STATE_HOME", ".local", "state") }

// ConfigDir holds the Operator's configuration (the Project list, the settings
// and the themes): $XDG_CONFIG_HOME, else ~/.config. It is the same on macOS,
// where os.UserConfigDir names ~/Library/Application Support: these are files
// that the Operator edits by hand and carries between machines, and the tools
// beside booster (git, gh, kalfa) keep theirs in ~/.config there too.
func (i Instance) ConfigDir() (string, error) { return i.dirIn("XDG_CONFIG_HOME", ".config") }

// OwnsData says that what the instance's programs keep below the data folder
// (kalfa's memory is there) is the instance's own to change: the Operator's for the
// main one, and for another one only a data folder beside the Operator's.
func (i Instance) OwnsData() bool {
	if i.Name == Main {
		return true
	}
	home, err := os.UserHomeDir()
	base := os.Getenv("XDG_DATA_HOME")
	return err == nil && filepath.IsAbs(base) && realpath.Or(base) != realpath.Or(filepath.Join(home, ".local", "share"))
}

// dirIn is the instance's folder in the XDG base folder that the variable name
// gives, else in the one at home below the home folder. The XDG specification
// has a relative path ignored.
func (i Instance) dirIn(name string, home ...string) (string, error) {
	if base := os.Getenv(name); filepath.IsAbs(base) {
		return filepath.Join(base, i.folder()), nil
	}
	base, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, filepath.Join(home...), i.folder()), nil
}

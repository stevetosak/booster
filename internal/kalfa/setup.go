package kalfa

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// ErrOld means that the kalfa on the PATH is from before the commands that set
// up Agents and Modules.
var ErrOld = errors.New("kalfa needs an update: the one here cannot do this yet")

const (
	changeTimeout  = 30 * time.Second
	installTimeout = 2 * time.Minute
)

// Refusal is why kalfa did not make a change. A newer kalfa can have a reason
// that booster does not know, so the message always goes with it.
type Refusal struct {
	Reason  string   `json:"reason"`
	Message string   `json:"message"`
	Threads []string `json:"threads,omitempty"`
}

// AgentChange is what an add or a remove of an Agent did, or would do.
type AgentChange struct {
	Written bool  `json:"written"`
	Agent   Agent `json:"agent"`
	// Shared says that the entry goes to the Operator's other machines.
	Shared  bool     `json:"shared"`
	Notes   []string `json:"notes"`
	Refused *Refusal `json:"refused,omitempty"`
}

// ModuleChange is what turning a Module on or off did, or would do.
type ModuleChange struct {
	Module   string   `json:"module"`
	Changes  bool     `json:"changes"`
	Written  bool     `json:"written"`
	Settings string   `json:"settings"`
	Notes    []string `json:"notes"`
	Refused  *Refusal `json:"refused,omitempty"`
}

type Module struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	// On is what turns it on: "core", "machine", "default" or "project".
	On []string `json:"on"`
	// Default is nil only in the document of a kalfa from before the switches.
	Default *bool         `json:"default"`
	Advice  *ModuleAdvice `json:"advice,omitempty"`
	Setup   *ModuleSetup  `json:"setup,omitempty"`
	Problem string        `json:"problem,omitempty"`
}

type ModuleAdvice struct {
	Recommended bool   `json:"recommended"`
	Why         string `json:"why"`
}

// ModuleSetup is the setup of its own that a Module such as sync needs first.
type ModuleSetup struct {
	Done    bool   `json:"done"`
	Command string `json:"command"`
}

// UnknownModule is a name in a list of Modules that no folder holds.
type UnknownModule struct {
	Name string `json:"name"`
	By   string `json:"by"`
}

// Harness is a coding agent whose settings kalfa setup install writes.
type Harness struct {
	Name      string   `json:"name"`
	Settings  string   `json:"settings"`
	Installed bool     `json:"installed"`
	Changes   []string `json:"changes"`
	Problem   string   `json:"problem,omitempty"`
}

// AddAgent gives the repository in dir an Agent; with no name kalfa takes the
// repository's. dir must be absolute, so that it is never read as an option.
func (c *Client) AddAgent(ctx context.Context, dir, name string, dryRun bool) (AgentChange, error) {
	if !filepath.IsAbs(dir) {
		return AgentChange{}, fmt.Errorf("%q is no whole path", dir)
	}
	args := []string{"agents", "add", dir}
	if name != "" {
		if err := CheckAgent(name, ""); err != nil {
			return AgentChange{}, err
		}
		args = append(args, "--name", name)
	}
	return c.changeAgent(ctx, dryRun, args)
}

func (c *Client) RemoveAgent(ctx context.Context, name string, dryRun bool) (AgentChange, error) {
	if err := CheckAgent(name, ""); err != nil {
		return AgentChange{}, err
	}
	return c.changeAgent(ctx, dryRun, []string{"agents", "remove", name})
}

func (c *Client) changeAgent(ctx context.Context, dryRun bool, args []string) (AgentChange, error) {
	var out AgentChange
	refused, err := c.change(ctx, dryRun, &out, args)
	if err != nil {
		return AgentChange{}, err
	}
	out.Refused, out.Notes = refused, append([]string{}, out.Notes...)
	if out.Agent.Repositories == nil {
		out.Agent.Repositories = storeOnly(out.Agent)
	}
	return out, nil
}

// SwitchModule turns a Module on or off for this machine.
func (c *Client) SwitchModule(ctx context.Context, name string, on, dryRun bool) (ModuleChange, error) {
	if err := CheckModule(name); err != nil {
		return ModuleChange{}, err
	}
	action := "disable"
	if on {
		action = "enable"
	}
	var out ModuleChange
	refused, err := c.change(ctx, dryRun, &out, []string{"setup", action, name})
	if err != nil {
		return ModuleChange{}, err
	}
	out.Refused, out.Notes = refused, append([]string{}, out.Notes...)
	return out, nil
}

// CheckModule says why a name cannot be a Module's; it has the form of an Agent's.
func CheckModule(name string) error {
	if !agentName.MatchString(name) {
		return fmt.Errorf("%q is not a Module name: lower-case letters, digits and dashes", name)
	}
	return nil
}

const refusedCode = 1

func (c *Client) change(ctx context.Context, dryRun bool, doc any, args []string) (*Refusal, error) {
	what := strings.Join(args[:2], " ")
	if dryRun {
		args = append(args, "--dry-run")
	}
	stdout, err := c.runFor(ctx, changeTimeout, outside, nil, append(args, "--json")...)
	var ended *exitError
	switch {
	case errors.Is(err, errUnknown):
		return nil, ErrOld
	case errors.As(err, &ended) && ended.code == refusedCode:
		var says struct {
			Refused *Refusal `json:"refused"`
		}
		if read(ended.stdout, &says, what) != nil || says.Refused == nil {
			return nil, err
		}
		return says.Refused, nil
	case err != nil:
		return nil, err
	}
	return nil, read(stdout, doc, what)
}

const usageCode = 2

// Modules are kalfa's Modules on this machine, and the names in its lists that
// are none.
func (c *Client) Modules(ctx context.Context) ([]Module, []UnknownModule, error) {
	var doc struct {
		Modules []Module        `json:"modules"`
		Unknown []UnknownModule `json:"unknown"`
	}
	if err := orOld(c.run(ctx, outside, &doc, "setup", "modules")); err != nil {
		return nil, nil, err
	}
	for i, m := range doc.Modules {
		if m.Default == nil {
			return nil, nil, ErrOld
		}
		doc.Modules[i].On = append([]string{}, m.On...)
	}
	return append([]Module{}, doc.Modules...), append([]UnknownModule{}, doc.Unknown...), nil
}

// Harnesses are the coding agents that kalfa knows here, with what an install
// would change in their settings now.
func (c *Client) Harnesses(ctx context.Context) ([]Harness, error) {
	var doc struct {
		Harnesses []Harness `json:"harnesses"`
	}
	if err := orOld(c.run(ctx, outside, &doc, "setup", "doctor")); err != nil {
		return nil, err
	}
	for i, h := range doc.Harnesses {
		doc.Harnesses[i].Changes = append([]string{}, h.Changes...)
	}
	return append([]Harness{}, doc.Harnesses...), nil
}

// orOld reads a question that kalfa does not understand as a kalfa from before it.
func orOld(err error) error {
	var ended *exitError
	if errors.Is(err, errUnknown) || errors.As(err, &ended) && ended.code == usageCode {
		return ErrOld
	}
	return err
}

// Install writes kalfa into the settings of the coding agents and gives what it
// says of that.
func (c *Client) Install(ctx context.Context) (string, error) {
	stdout, err := c.runFor(ctx, installTimeout, outside, nil, "setup", "install")
	return strings.TrimSpace(string(stdout)), err
}

// Build tells the kalfa on the PATH from another one; "" for none.
func (c *Client) Build() string {
	p := programOf(c.command())
	if p.at.IsZero() {
		return ""
	}
	return fmt.Sprintf("%s %d %d", p.path, p.size, p.at.UnixNano())
}

// Checkout is the repository that the kalfa on the PATH is built in; "" for one
// that came another way.
func (c *Client) Checkout() string {
	dist, program := filepath.Split(programOf(c.command()).path)
	root := filepath.Dir(filepath.Clean(dist))
	if filepath.Base(dist) != "dist" || program == "" {
		return ""
	}
	if _, err := os.Stat(filepath.Join(root, ".git")); err != nil {
		return ""
	}
	return root
}

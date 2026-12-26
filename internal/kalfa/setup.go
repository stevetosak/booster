package kalfa

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var ErrOld = errors.New("kalfa needs an update: the one here cannot do this yet")

const (
	changeTimeout  = 30 * time.Second
	installTimeout = 2 * time.Minute
)

type Refusal struct {
	Reason  string   `json:"reason"`
	Message string   `json:"message"`
	Threads []string `json:"threads,omitempty"`
}

func (r *Refusal) Error() string { return r.Message }

type AgentChange struct {
	Written bool     `json:"written"`
	Agent   Agent    `json:"agent"`
	Shared  bool     `json:"shared"`
	Notes   []string `json:"notes"`
	Refused *Refusal `json:"refused,omitempty"`
}

type ModuleChange struct {
	Module   string   `json:"module"`
	Changes  bool     `json:"changes"`
	Written  bool     `json:"written"`
	Settings string   `json:"settings"`
	Notes    []string `json:"notes"`
	Refused  *Refusal `json:"refused,omitempty"`
}

type Module struct {
	Name        string        `json:"name"`
	Description string        `json:"description,omitempty"`
	On          []string      `json:"on"`
	Default     *bool         `json:"default"`
	Advice      *ModuleAdvice `json:"advice,omitempty"`
	Setup       *ModuleSetup  `json:"setup,omitempty"`
	Problem     string        `json:"problem,omitempty"`
}

type ModuleAdvice struct {
	Recommended bool   `json:"recommended"`
	Why         string `json:"why"`
}

type ModuleSetup struct {
	Done    bool   `json:"done"`
	Command string `json:"command"`
}

type UnknownModule struct {
	Name string `json:"name"`
	By   string `json:"by"`
}

type Harness struct {
	Name      string   `json:"name"`
	Settings  string   `json:"settings"`
	Installed bool     `json:"installed"`
	Changes   []string `json:"changes"`
	Problem   string   `json:"problem,omitempty"`
}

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

type RepositoryChange struct {
	File string
	Says string
}

var repositoryChange = regexp.MustCompile(`(?m)^(.*?)(\S+) \(commit it\):?$`)

func (c *Client) SetUpRepository(ctx context.Context, dir string, dryRun bool) ([]RepositoryChange, error) {
	args := []string{"setup", "init"}
	if dryRun {
		args = append(args, "--dry-run")
	}
	stdout, err := c.runFor(ctx, changeTimeout, dir, nil, args...)
	if err := orOld(err); err != nil {
		return nil, err
	}
	var out []RepositoryChange
	for _, m := range repositoryChange.FindAllStringSubmatch(string(stdout), -1) {
		if !filepath.IsLocal(m[2]) {
			return nil, fmt.Errorf("kalfa setup init names %q, which is no file of the repository", m[2])
		}
		out = append(out, RepositoryChange{File: m[2], Says: m[1] + m[2]})
	}
	if len(out) == 0 {
		return nil, errors.New("kalfa setup init does not say in words that booster knows which files it writes")
	}
	return out, nil
}

func orOld(err error) error {
	var ended *exitError
	if errors.Is(err, errUnknown) || errors.As(err, &ended) && ended.code == usageCode {
		return ErrOld
	}
	return err
}

func (c *Client) Install(ctx context.Context) (string, error) {
	stdout, err := c.runFor(ctx, installTimeout, outside, nil, "setup", "install")
	return strings.TrimSpace(string(stdout)), err
}

func (c *Client) Build() string {
	p := programOf(c.command())
	if p.at.IsZero() {
		return ""
	}
	return fmt.Sprintf("%s %d %d", p.path, p.size, p.at.UnixNano())
}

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

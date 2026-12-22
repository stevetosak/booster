package newagent

import (
	"context"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"github.com/stevetosak/booster/internal/github"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

type Options struct {
	Projects  *project.Registry
	Kalfa     *kalfa.Client
	GitHub    *github.Client
	Offers    *offers.Offers
	MakeAgent func(ctx context.Context, project, name string) (kalfa.AgentChange, error)
	Open      func(ctx context.Context, agent string, size session.Size, prompt string) (session.Info, error)
	Lives     func(agent string) bool
	Env       []string
}

type Maker struct {
	opts   Options
	making sync.Mutex
	running
}

func New(opts Options) *Maker { return &Maker{opts: opts} }

type StepID string

const (
	Clone      StepID = "clone"
	Folder     StepID = "folder"
	Repository StepID = "repository"
	Setup      StepID = "setup"
	Commit     StepID = "commit"
	Project    StepID = "project"
	Remote     StepID = "github"
	Push       StepID = "push"
	Agent      StepID = "agent"
	Session    StepID = "session"
)

type Step struct {
	ID      StepID   `json:"id"`
	Says    string   `json:"says"`
	Notes   []string `json:"notes"`
	Warning string   `json:"warning,omitempty"`
	Done    bool     `json:"done"`
}

func (s Step) equal(o Step) bool {
	return s.ID == o.ID && s.Says == o.Says && s.Warning == o.Warning && s.Done == o.Done && slices.Equal(s.Notes, o.Notes)
}

type Field string

const (
	FieldFolder     Field = "folder"
	FieldName       Field = "name"
	FieldRepository Field = "repository"
)

const reasonNoAnswer = "no-answer"

type Refusal struct {
	Field  Field  `json:"field"`
	Reason string `json:"reason,omitempty"`
	Says   string `json:"says"`
}

type GitHub struct {
	On    bool   `json:"on"`
	Can   bool   `json:"can"`
	Fixed bool   `json:"fixed"`
	Owner string `json:"owner,omitempty"`
	Name  string `json:"name"`
	Says  string `json:"says,omitempty"`
}

type Plan struct {
	Dir     string   `json:"dir"`
	Name    string   `json:"name"`
	Owned   bool     `json:"owned"`
	Lives   bool     `json:"lives"`
	Steps   []Step   `json:"steps"`
	GitHub  *GitHub  `json:"github,omitempty"`
	Refused *Refusal `json:"refused,omitempty"`
}

type Switch string

const (
	SwitchDefault Switch = ""
	SwitchOn      Switch = "on"
	SwitchOff     Switch = "off"
)

type Wish struct {
	Dir        string       `json:"dir"`
	From       string       `json:"from"`
	Name       string       `json:"name"`
	GitHub     Switch       `json:"github"`
	Repository string       `json:"repository"`
	About      string       `json:"about"`
	Size       session.Size `json:"size"`
	Shown      []Step       `json:"shown"`
}

type Outcome struct {
	Plan    Plan               `json:"plan"`
	Failed  StepID             `json:"failed,omitempty"`
	Why     string             `json:"why,omitempty"`
	Agent   *kalfa.AgentChange `json:"agent,omitempty"`
	Session *session.Info      `json:"session,omitempty"`
}

const (
	maxAbout = 20_000
	maxFrom  = 500
)

func (w Wish) check() error {
	switch {
	case w.Dir == "" && w.From != "":
	case !filepath.IsAbs(w.Dir) || !utf8.ValidString(w.Dir) || strings.ContainsFunc(w.Dir, unicode.IsControl):
		return fmt.Errorf("%w: %q is not the whole path of a folder", project.ErrInvalid, w.Dir)
	}
	switch {
	case len(w.From) > maxFrom || !utf8.ValidString(w.From) || strings.ContainsFunc(w.From, unicode.IsControl):
		return fmt.Errorf("%w: %.60q names no repository", project.ErrInvalid, w.From)
	case !slices.Contains([]Switch{SwitchDefault, SwitchOn, SwitchOff}, w.GitHub):
		return fmt.Errorf("%w: GitHub is %q or %q, not %q", project.ErrInvalid, SwitchOn, SwitchOff, w.GitHub)
	case kalfa.CheckAgent(w.Name, "") != nil:
		return fmt.Errorf("%w: %w", project.ErrInvalid, kalfa.CheckAgent(w.Name, ""))
	case len(w.About) > maxAbout:
		return fmt.Errorf("%w: the text for the Agent is longer than %d bytes", project.ErrInvalid, maxAbout)
	case !utf8.ValidString(w.About) || strings.ContainsFunc(w.About, isUnseen):
		return fmt.Errorf("%w: the text for the Agent has a character that is no text", project.ErrInvalid)
	}
	return nil
}

func isUnseen(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\t' }

func (m *Maker) Plan(ctx context.Context, w Wish) (Plan, error) {
	if err := w.check(); err != nil {
		return Plan{}, err
	}
	s, err := m.look(ctx, w, false)
	if err != nil {
		return Plan{}, err
	}
	return s.plan(), nil
}

func (m *Maker) Make(ctx context.Context, w Wish) (Outcome, error) {
	w.About = strings.TrimSpace(strings.ReplaceAll(w.About, "\r\n", "\n"))
	if err := w.check(); err != nil {
		return Outcome{}, err
	}
	ctx = context.WithoutCancel(ctx)
	m.making.Lock()
	defer m.making.Unlock()
	s, err := m.look(ctx, w, true)
	if err != nil {
		return Outcome{}, err
	}
	plan := s.plan()
	if plan.Refused != nil {
		return Outcome{Plan: plan, Why: plan.Refused.Says}, nil
	}
	if !slices.EqualFunc(plan.Steps, w.Shown, Step.equal) {
		return Outcome{Plan: plan, Why: "This changed since the window showed it, so nothing was done. Look at it again."}, nil
	}
	var out Outcome
	for _, step := range steps {
		if shown := step.plan(s); shown == nil || shown.Done {
			continue
		}
		if err := m.run(ctx, step, s, &out); err != nil {
			log.Printf("newagent: %s: the step %s: %s", s.dir, step.id, strings.ReplaceAll(err.Error(), "\n", " | "))
			return m.stopped(ctx, w, out, step.id, err), nil
		}
	}
	log.Printf("newagent: %s has the Agent %s, with the main session %s", s.dir, s.name, out.Session.ID)
	out.Plan = plan
	return out, nil
}

func (m *Maker) stopped(ctx context.Context, w Wish, out Outcome, at StepID, why error) Outcome {
	out.Failed, out.Why = at, reason(why)
	if s, err := m.look(ctx, w, true); err == nil {
		out.Plan = s.plan()
	} else {
		out.Why += "\n" + reason(err)
	}
	return out
}

func reason(err error) string {
	for _, kind := range []error{project.ErrInvalid, project.ErrConflict} {
		if errors.Is(err, kind) {
			return strings.TrimPrefix(err.Error(), kind.Error()+": ")
		}
	}
	return err.Error()
}

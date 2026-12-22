package newagent

import (
	"context"
	"time"

	"github.com/stevetosak/booster/internal/project"
)

type Choice struct {
	Name    string     `json:"name"`
	Private bool       `json:"private"`
	Pushed  *time.Time `json:"pushed,omitempty"`
	Dir     string     `json:"dir,omitempty"`
}

type Choices struct {
	Repositories []Choice `json:"repositories"`
	Fault        string   `json:"fault,omitempty"`
}

func (m *Maker) Repositories(ctx context.Context) (Choices, error) {
	out := Choices{Repositories: []Choice{}}
	home, err := m.opts.Offers.Home()
	if err != nil {
		return out, err
	}
	overview, err := m.opts.Projects.Overview()
	if err != nil {
		return out, err
	}
	mine, err := m.opts.GitHub.Mine(ctx, nearest(home))
	if err != nil {
		out.Fault = howToGet(err, "")
		return out, nil
	}
	for _, r := range mine {
		c := Choice{Name: r.FullName(), Private: r.IsPrivate}
		if !r.PushedAt.IsZero() {
			c.Pushed = &r.PushedAt
		}
		if p, ok := project.WithKey(r.Key(), overview.Projects); ok {
			c.Dir = p.Dir
		}
		out.Repositories = append(out.Repositories, c)
	}
	return out, nil
}

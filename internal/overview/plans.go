package overview

import (
	"cmp"
	"context"
	"regexp"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/project"
)

// The Plan of a card that is one: how far it is, from the Plan pages of the
// repository, through the Task that the card is tied to. They are read at the
// same signs as the Tasks, and only where such a card is in work.

// CardPlan is how far the Plan of a card is.
type CardPlan struct {
	Path  string `json:"path"`  // the Plan page, from the repository root
	Title string `json:"title"` // the page's
	// Part is the heading of the part of the page that has the card's title; ""
	// where the page has none, and the count is of the whole page.
	Part  string `json:"part,omitempty"`
	Done  int    `json:"done"`
	Total int    `json:"total"`
}

// plansOf reads the Plans of the Tasks that Sources.Plans names. One Plan stands
// in several checkouts, each as far as its branch: the one that is the furthest
// counts, also after its worktree was removed and before the main checkout has
// what was merged.
func (o *Overview) plansOf(p project.Detail, tasks []kalfa.Task, had map[string]CardPlan) map[string]CardPlan {
	out := map[string]CardPlan{}
	if o.src.Plans == nil {
		return out
	}
	pages := map[string][]kalfa.Plan{} // by the checkout; each is read once
	for id, title := range o.src.Plans(p.Name) {
		i := slices.IndexFunc(tasks, func(t kalfa.Task) bool { return t.ID == id })
		if i < 0 {
			continue
		}
		best, known := had[id]
		if known && tasks[i].Status == kalfa.StatusClosed {
			out[id] = best
			continue
		}
		known = known && (best.Part == "" || sameHeading(best.Part, title)) // else the card has another title since
		for _, dir := range checkoutsOf(p, tasks[i], tasks) {
			if _, read := pages[dir]; !read {
				o.side(func() { pages[dir], _, _ = o.src.Kalfa.Plans(context.Background(), dir) })
			}
			if plan, ok := planIn(pages[dir], tasks[i].Plan, title); ok && (!known || compareProgress(plan, best) > 0) {
				best, known = plan, true
			}
		}
		if known {
			out[id] = best
		}
	}
	return out
}

// checkoutsOf are the folders where the Plan of a Task is written: that of its
// branch, those of the workers that its orchestrator started, and the main one.
func checkoutsOf(p project.Detail, t kalfa.Task, all []kalfa.Task) []string {
	var out []string
	add := func(branch string) {
		if i := worktreeWith(branch, p.Worktrees); i >= 0 && !slices.Contains(out, p.Worktrees[i].Dir) {
			out = append(out, p.Worktrees[i].Dir)
		}
	}
	add(t.Branch)
	for _, part := range all {
		if t.Session != nil && part.Starter != nil && *part.Starter == *t.Session {
			add(part.Branch)
		}
	}
	if len(p.Worktrees) > 0 && !slices.Contains(out, p.Worktrees[0].Dir) {
		out = append(out, p.Worktrees[0].Dir)
	}
	return out
}

// planIn finds the part with the card's title in the page that the Task names,
// or in any page where it names none. A page that the Task names and that has no
// such part counts whole.
func planIn(pages []kalfa.Plan, path, title string) (CardPlan, bool) {
	for _, page := range pages {
		if path != "" && page.Path != path {
			continue
		}
		plan := CardPlan{Path: page.Path, Title: page.Title}
		if i := slices.IndexFunc(page.Parts, func(part kalfa.PlanPart) bool { return sameHeading(part.Group, title) }); i >= 0 {
			plan.Part, plan.Done, plan.Total = page.Parts[i].Group, page.Parts[i].Progress.Done, page.Parts[i].Progress.Total
			return plan, true
		}
		if path != "" || sameHeading(page.Title, title) {
			plan.Done, plan.Total = page.Progress.Done, page.Progress.Total
			return plan, true
		}
	}
	return CardPlan{}, false
}

// headingNumber is how many pages number their parts: "3. Core", "Part 3: Core".
var headingNumber = regexp.MustCompile(`^(?i:part )?\d+[.:)]\s+`)

func sameHeading(heading, title string) bool {
	plain := func(s string) string {
		return strings.Join(strings.Fields(headingNumber.ReplaceAllString(strings.TrimSpace(s), "")), " ")
	}
	return title != "" && strings.EqualFold(plain(heading), plain(title))
}

// compareProgress is positive where a says more than b: the part before the
// whole page, then the one with more steps done, then with more steps.
func compareProgress(a, b CardPlan) int {
	if (a.Part != "") != (b.Part != "") {
		if a.Part != "" {
			return 1
		}
		return -1
	}
	return cmp.Or(cmp.Compare(a.Done, b.Done), cmp.Compare(a.Total, b.Total))
}

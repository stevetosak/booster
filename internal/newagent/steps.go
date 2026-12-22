package newagent

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/project"
)

type step struct {
	id    StepID
	plan  func(*site) *Step
	do    func(context.Context, *site, *Outcome) error
	stops bool
}

var steps = []step{
	{id: Clone, plan: planClone, do: makeClone, stops: true},
	{id: Folder, plan: planFolder, do: makeFolder},
	{id: Repository, plan: planRepository, do: makeRepository},
	{id: Setup, plan: planSetup, do: setUp},
	{id: Commit, plan: planCommit, do: commit},
	{id: Project, plan: planProject, do: addProject},
	{id: Remote, plan: planRemote, do: makeRemote},
	{id: Push, plan: planPush, do: push, stops: true},
	{id: Agent, plan: planAgent, do: makeAgent},
	{id: Session, plan: planSession, do: openSession},
}

func (s *site) plan() Plan {
	p := Plan{Dir: s.dir, Name: s.name, Owned: s.owned, Lives: s.lives, Steps: []Step{}, GitHub: s.hub.shown(), Refused: s.refused}
	if s.isRefused(FieldFolder) || s.wish.From != "" && s.isRefused(FieldRepository) {
		return p
	}
	for _, step := range steps {
		if shown := step.plan(s); shown != nil {
			shown.ID, shown.Notes = step.id, append([]string{}, shown.Notes...)
			p.Steps = append(p.Steps, *shown)
		}
	}
	return p
}

func planFolder(s *site) *Step {
	if s.clone != nil {
		return nil
	}
	if s.way == project.WayMake {
		return &Step{Says: "Makes the folder " + s.dir}
	}
	return &Step{Says: "The folder " + s.dir + " is there", Done: true}
}

func makeFolder(_ context.Context, s *site, _ *Outcome) error { return os.MkdirAll(s.dir, 0o755) }

func planRepository(s *site) *Step {
	if s.clone != nil {
		return nil
	}
	if s.isRepository() {
		return &Step{Says: "It has a git repository", Done: true}
	}
	return &Step{Says: "Makes a git repository in it"}
}

func makeRepository(_ context.Context, s *site, _ *Outcome) error {
	return project.MakeRepository(s.dir)
}

func planSetup(s *site) *Step {
	switch {
	case s.isSetUp:
		return &Step{Says: "kalfa is set up in it", Done: true}
	case s.owned:
		return nil
	}
	says := make([]string, len(s.changes))
	for i, c := range s.changes {
		says[i] = c.Says
	}
	return &Step{Says: "Sets up kalfa in it", Notes: []string{"kalfa's words: " + strings.Join(says, "; ")}}
}

func setUp(ctx context.Context, s *site, _ *Outcome) error {
	now, err := s.kalfa.SetUpRepository(ctx, s.dir, true)
	if err != nil {
		return err
	}
	if !slices.Equal(now, s.changes) {
		return errors.New("kalfa would write something else here than the window showed, so it wrote nothing. Look at it again.")
	}
	_, err = s.kalfa.SetUpRepository(ctx, s.dir, false)
	return err
}

func planCommit(s *site) *Step {
	switch {
	case s.isCommitted:
		return &Step{Says: "kalfa's setup is committed", Done: true}
	case !s.needsCommit():
		return nil
	}
	shown := &Step{Says: "Makes the first commit, with " + listed(s.files) + " and nothing else"}
	if s.head.isBorn {
		shown.Says = fmt.Sprintf("Commits %s on the branch %s, and nothing else", listed(s.files), s.head.branch)
	}
	if s.isRemote() && !s.pushes() {
		shown.Notes = append(shown.Notes, "The commit stays on this machine: you or the Agent push it")
	}
	if len(s.left) > 0 {
		shown.Notes = append(shown.Notes, listed(s.left)+" had changes of yours before, so the commit leaves it to you")
	}
	return shown
}

func commit(ctx context.Context, s *site, _ *Outcome) error {
	if err := s.git(ctx, append([]string{"add", "--"}, s.files...)...); err != nil {
		return err
	}
	return s.git(ctx, append([]string{"commit", "--quiet", "--message", "Set up kalfa", "--only", "--"}, s.files...)...)
}

func planProject(s *site) *Step {
	if s.way == project.WayOpen {
		return &Step{Says: "It is the Project " + s.project, Done: true}
	}
	return &Step{Says: "Adds it to booster as the Project " + s.project}
}

func addProject(_ context.Context, s *site, _ *Outcome) error {
	p, err := s.projects.Add(s.dir, "")
	if err == nil {
		s.project = p.Name
	}
	return err
}

func planAgent(s *site) *Step {
	if s.owned {
		return &Step{Says: "It has the Agent " + s.name, Done: true}
	}
	if s.refused != nil {
		return &Step{Says: "Adds the Agent to kalfa's list"}
	}
	shown := &Step{Says: fmt.Sprintf("Adds the Agent %s to kalfa's list, for %s", s.name, s.change.Agent.Store)}
	local := strings.HasPrefix(s.change.Agent.Store, "local/")
	switch {
	case local && s.hasOrigin:
		shown.Notes = append(shown.Notes, "The address of its remote names no host, so the Agent is on this machine only")
	case local:
		shown.Notes = append(shown.Notes, "The repository has no remote, so the Agent is on this machine only. With a remote later, or another folder name, the Agent does not fit the repository any more: remove it then, and make it again")
	case s.change.Shared:
		shown.Notes = append(shown.Notes, "kalfa syncs its list, so the Agent comes to your other machines too")
	default:
		shown.Notes = append(shown.Notes, "The list is on this machine only")
	}
	for _, note := range s.change.Notes {
		if !local || !strings.Contains(note, s.change.Agent.Store) {
			shown.Notes = append(shown.Notes, note)
		}
	}
	return shown
}

func makeAgent(ctx context.Context, s *site, out *Outcome) error {
	change, err := s.makeAgent(ctx, s.project, s.name)
	switch {
	case err != nil:
		return err
	case change.Refused != nil:
		return errors.New(change.Refused.Message)
	case !change.Written:
		return errors.New("kalfa did not write it")
	}
	out.Agent = &change
	return nil
}

func planSession(s *site) *Step {
	switch {
	case s.lives:
		return &Step{Says: "Shows its main session, which runs already"}
	case s.isFresh:
		return &Step{Says: "Opens its main session, Claude Code, with what you write as its first prompt", Notes: []string{"The prompt also asks it to propose the stack and the first docs, and to settle them with you"}}
	}
	return &Step{Says: "Opens its main session, Claude Code, with what you write as its first prompt", Notes: []string{"The prompt also asks it to read the repository first, and to say what it proposes"}}
}

func openSession(ctx context.Context, s *site, out *Outcome) error {
	info, err := s.open(ctx, s.name, s.wish.Size, prompt(s.wish.About, s.isFresh))
	if err == nil {
		out.Session = &info
	}
	return err
}

func prompt(about string, fresh bool) string {
	if about == "" {
		return ""
	}
	next := "Read the repository first. Then tell me in short what you found and what you propose to do first."
	if fresh {
		next = "The repository is new: it has kalfa's setup and nothing else. Set up the stack and the first docs together with me: propose them, and ask me what is still open, before you write them."
	}
	return "You are the Agent of this repository. What you are for, in my words:\n\n" + about + "\n\n" + next
}

func listed(names []string) string {
	if len(names) < 2 {
		return strings.Join(names, "")
	}
	return strings.Join(names[:len(names)-1], ", ") + " and " + names[len(names)-1]
}

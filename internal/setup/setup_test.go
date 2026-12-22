package setup

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/kalfasetup"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/project"
)

type machine struct {
	dir      string
	projects *project.Registry
	offers   []offers.Offer
	worked   bool
	kalfa    kalfasetup.State
	agents   []kalfa.Agent
	fault    error
}

func (m *machine) open(t *testing.T) *Setup {
	t.Helper()
	s, err := Open(Options{
		File:     filepath.Join(m.dir, "state", "setup.json"),
		Projects: m.projects,
		Offers:   func([]project.Detail) []offers.Offer { return m.offers },
		Worked:   func() bool { return m.worked },
		Tools:    NewTools(os.Environ(), nil),
		Kalfa:    func(context.Context, bool) kalfasetup.State { return m.kalfa },
		Agents:   func(context.Context, bool) ([]kalfa.Agent, error) { return m.agents, m.fault },
	})
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func newMachine(t *testing.T) *machine {
	t.Helper()
	gittest.Isolate(t)
	dir := gittest.Dir(t)
	return &machine{dir: dir, projects: project.NewRegistry(filepath.Join(dir, "projects.json"))}
}

func (m *machine) addProject(t *testing.T) {
	t.Helper()
	if _, err := m.projects.Add(gittest.Repo(t, filepath.Join(m.dir, "buoy")), ""); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, s *Setup) State {
	t.Helper()
	state, err := s.Read(context.Background(), false)
	if err != nil {
		t.Fatal(err)
	}
	return state
}

func after(t *testing.T, s *Setup) []Step {
	t.Helper()
	return read(t, s).Steps[1:]
}

func putOnPath(t *testing.T, m *machine, programs ...string) {
	t.Helper()
	bin := filepath.Join(m.dir, "bin")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range programs {
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\necho 1.0.0\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	git, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(git, filepath.Join(bin, "git")); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+":/bin:/usr/bin")
}

func opens(t *testing.T, s *Setup) bool {
	t.Helper()
	is, err := s.OpensItself()
	if err != nil {
		t.Fatal(err)
	}
	return is
}

func TestTheStepsFollowWhatIsThere(t *testing.T) {
	m := newMachine(t)
	putOnPath(t, m)
	s := m.open(t)
	if got, want := after(t, s), []Step{{ID: StepProjects}, {ID: StepSession}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("an empty machine: %+v, want %+v", got, want)
	}
	m.addProject(t)
	m.offers = []offers.Offer{{Key: "git.example/harbour/pier"}}
	m.worked = true
	if got, want := after(t, s), []Step{{ID: StepProjects, Done: true}, {ID: StepRepositories}, {ID: StepSession, Done: true}}; !reflect.DeepEqual(got, want) {
		t.Errorf("with a Project, an offer and a session: %+v, want %+v", got, want)
	}
	m.offers[0].Away = true
	if err := m.projects.Remove("buoy"); err != nil {
		t.Fatal(err)
	}
	if got, want := after(t, s), []Step{{ID: StepProjects}, {ID: StepSession, Done: true}}; !reflect.DeepEqual(got, want) {
		t.Errorf("with the offer put away and the Project gone: %+v, want %+v", got, want)
	}
}

func TestASkippedStepStaysSkipped(t *testing.T) {
	m := newMachine(t)
	putOnPath(t, m)
	if err := m.open(t).Skip(StepProjects, true); err != nil {
		t.Fatal(err)
	}
	s := m.open(t)
	if got, want := after(t, s), []Step{{ID: StepProjects, Skipped: true}, {ID: StepSession}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("after a restart: %+v, want %+v", got, want)
	}
	if err := s.Skip(StepProjects, false); err != nil {
		t.Fatal(err)
	}
	if got := after(t, m.open(t)); got[0].Skipped {
		t.Errorf("taken back: %+v", got)
	}
	if err := s.Skip("coffee", true); !errors.Is(err, ErrInvalid) {
		t.Errorf("a step that is none: %v", err)
	}
}

func TestTheSetupOpensItselfOnlyOnANewMachine(t *testing.T) {
	for _, how := range []Ending{Finished, PutAway} {
		m := newMachine(t)
		s := m.open(t)
		if !opens(t, s) || !opens(t, m.open(t)) {
			t.Fatal("it does not open on an empty machine, or only once")
		}
		if err := s.End(how); err != nil {
			t.Fatal(err)
		}
		if opens(t, s) || opens(t, m.open(t)) {
			t.Errorf("it opens again after %q", how)
		}
	}
	m := newMachine(t)
	m.addProject(t)
	s := m.open(t)
	if opens(t, s) {
		t.Error("it opens on a machine with Projects")
	}
	if err := s.End("later"); !errors.Is(err, ErrInvalid) {
		t.Errorf("an ending that is none: %v", err)
	}
	if _, err := os.Stat(filepath.Join(m.dir, "state", "setup.json")); !os.IsNotExist(err) {
		t.Errorf("a look at the setup wrote its file: %v", err)
	}
}

func TestAProjectListThatCannotBeReadOpensNothing(t *testing.T) {
	m := newMachine(t)
	if err := os.WriteFile(filepath.Join(m.dir, "projects.json"), []byte("{broken"), 0o600); err != nil {
		t.Fatal(err)
	}
	if is, err := m.open(t).OpensItself(); is || err == nil {
		t.Errorf("opens %v, %v", is, err)
	}
}

func TestTheStepsOfKalfa(t *testing.T) {
	m := newMachine(t)
	putOnPath(t, m, "kalfa")
	m.addProject(t)
	m.kalfa = kalfasetup.State{Stand: kalfasetup.Old}
	s := m.open(t)
	if got, want := after(t, s), []Step{{ID: StepProjects, Done: true}, {ID: StepAgents}, {ID: StepModules}, {ID: StepSession}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("with an old kalfa and no Agent: %+v, want %+v", got, want)
	}
	if got := read(t, s); !reflect.DeepEqual(got.Agents, []ProjectAgent{{Project: "buoy"}}) || got.Kalfa == nil || got.Kalfa.Stand != kalfasetup.Old {
		t.Errorf("the state: %+v", got)
	}

	m.agents = []kalfa.Agent{{Name: "keeper", Store: "local/buoy", Repositories: []string{"local/buoy"}}}
	m.kalfa = kalfasetup.State{Stand: kalfasetup.Ready, Harnesses: []kalfa.Harness{{Name: "claude", Installed: true, Changes: []string{"hooks"}}}}
	if got, want := after(t, s), []Step{{ID: StepProjects, Done: true}, {ID: StepAgents, Done: true}, {ID: StepModules}, {ID: StepSession}}; !reflect.DeepEqual(got, want) {
		t.Errorf("with an Agent and an install that waits: %+v, want %+v", got, want)
	}
	m.kalfa.Harnesses[0].Changes = nil
	if got := after(t, s); !got[2].Done {
		t.Errorf("with kalfa in place: %+v", got)
	}

	m.fault = errors.New("the registry is broken")
	if got := read(t, s); got.AgentsFault != "the registry is broken" || len(got.Agents) != 0 {
		t.Errorf("with a registry that cannot be read: %+v", got)
	}
}

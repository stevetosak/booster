package core

import (
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/project"
)

// TestProjectsOverSocket drives the Project API as the CLI does.
func TestProjectsOverSocket(t *testing.T) {
	gittest.Isolate(t)
	active := gittest.Dir(t)
	app := gittest.Repo(t, filepath.Join(active, "app"))
	gittest.Worktree(t, app, filepath.Join(active, "app-feature"), "feature")
	p, _, _ := startCore(t)
	c := NewClient(p)

	if _, err := c.AddProject("app", ""); err == nil || !strings.Contains(err.Error(), "not an absolute path") {
		t.Fatalf("AddProject with a relative path: %v", err)
	}
	rep, err := c.ImportProjects(active)
	if err != nil || len(rep.Added) != 1 || len(rep.Folded) != 1 {
		t.Fatalf("ImportProjects: %+v, %v", rep, err)
	}
	if _, err := c.AddProject(app, ""); err == nil || !strings.Contains(err.Error(), "conflict") {
		t.Fatalf("AddProject twice: %v", err)
	}
	o, err := c.Projects()
	if err != nil || len(o.Projects) != 1 || len(o.Projects[0].Worktrees) != 2 || o.Import == nil {
		t.Fatalf("Projects: %+v, %v", o, err)
	}
	if d, err := c.Project("APP"); err != nil || d.Dir != app || d.Worktrees[1].Key != "local/app-feature" {
		t.Fatalf("Project: %+v, %v", d, err)
	}
	mark := o.Projects[0].Mark
	if mark == nil || mark.Letters != "ap" {
		t.Fatalf("the mark of app: %+v", mark)
	}
	lib := gittest.Repo(t, filepath.Join(gittest.Dir(t), "lib"))
	if _, err := c.AddProject(lib, ""); err != nil {
		t.Fatal(err)
	}
	if err := c.MoveProject("lib", 0); err != nil {
		t.Fatal(err)
	}
	if o, err := c.Projects(); err != nil || o.Projects[0].Name != "lib" || o.Projects[1].Name != "app" {
		t.Fatalf("Projects after MoveProject: %+v, %v", o.Projects, err)
	} else if got := o.Projects[1].Mark; got == nil || *got != *mark {
		t.Fatalf("the mark of app after an add and a move: %+v, it was %+v", got, mark)
	}
	if err := c.MoveProject("lib", 2); err == nil || !strings.Contains(err.Error(), "outside the list") {
		t.Fatalf("MoveProject past the end: %v", err)
	}
	if err := c.RemoveProject("lib"); err != nil {
		t.Fatal(err)
	}
	if err := c.RemoveProject("app"); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Project("app"); err == nil || !strings.Contains(err.Error(), "no such Project") {
		t.Fatalf("Project after RemoveProject: %v", err)
	}
}

// TestCreateProjectOverSocket: the window asks what an add would do, then
// makes the folder and its repository.
func TestCreateProjectOverSocket(t *testing.T) {
	gittest.Isolate(t)
	dir := filepath.Join(gittest.Dir(t), "new-tool")
	p, _, _ := startCore(t)
	c := NewClient(p)

	var plan project.Plan
	if err := c.do(http.MethodGet, "/api/folders/project?"+url.Values{"dir": {dir}}.Encode(), nil, &plan); err != nil || plan != (project.Plan{Dir: dir, Name: "new-tool", Way: project.WayMake}) {
		t.Fatalf("the plan of a path not there yet: %+v, %v", plan, err)
	}
	if err := c.do(http.MethodGet, "/api/folders/project?dir=relative", nil, &plan); err == nil || !strings.Contains(err.Error(), "not an absolute path") {
		t.Fatalf("the plan of a relative path: %v", err)
	}
	if _, err := c.AddProject(dir, ""); err == nil || !strings.Contains(err.Error(), "not a git repository") {
		t.Fatalf("AddProject without init: %v", err)
	}
	if got, err := c.CreateProject(dir, ""); err != nil || got.Dir != dir || got.Name != "new-tool" {
		t.Fatalf("CreateProject: %+v, %v", got, err)
	}
	if err := c.do(http.MethodGet, "/api/folders/project?"+url.Values{"dir": {dir}}.Encode(), nil, &plan); err != nil || plan.Way != project.WayOpen {
		t.Fatalf("the plan of the new Project's folder: %+v, %v", plan, err)
	}
}

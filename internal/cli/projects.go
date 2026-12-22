package cli

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"text/tabwriter"

	"github.com/stevetosak/booster/internal/project"
)

func projectCommands() []command {
	return []command{
		{"list", "[-json]", "list the Projects, each worktree with its branch and kalfa project key", runProjectList},
		{"add", "[-name N] [-init] [folder]", "add the repository around a folder (the current one) by its main checkout; -init makes the folder and a repository when there is none", runProjectAdd},
		{"remove", "<name>", "take a Project off the list; its files stay", runProjectRemove},
		{"move", "<name> <place>", "put a Project at a place in the list, 1 the first", runProjectMove},
		{"import", "[-dir D]", "add each repository in D once; without -dir, in the folder that holds most of the Projects, else the home folder", runProjectImport},
	}
}

func runProject(e env, args []string) error {
	if len(args) == 0 {
		usage(os.Stderr, "booster project", projectCommands())
		return errUsage
	}
	return dispatch("booster project", projectCommands(), e, args[0], args[1:])
}

func runProjectList(e env, args []string) error {
	flags := flag.NewFlagSet("project list", flag.ContinueOnError)
	asJSON := flags.Bool("json", false, "print the core's answer as JSON")
	if err := parse(flags, args); err != nil {
		return err
	}
	o, err := e.client().Projects()
	if err != nil {
		return err
	}
	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		return enc.Encode(o)
	}
	tw := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(tw, "PROJECT\tBRANCH\tKALFA KEY\tFOLDER")
	for _, p := range o.Projects {
		if p.Error != "" {
			fmt.Fprintf(tw, "%s\t?\t\t%s (%s)\n", p.Name, p.Dir, p.Error)
			continue
		}
		name := p.Name
		for _, w := range p.Worktrees {
			fmt.Fprintf(tw, "%s\t%s\t%s\t%s\n", name, branchOf(w), w.Key, w.Dir)
			name = ""
		}
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	if o.Import == nil {
		fmt.Println("\nNo import has run: booster project import -dir <folder> adds each repository in a folder.")
	}
	return nil
}

// branchOf says what a worktree has checked out, and its state.
func branchOf(w project.Worktree) string {
	b := w.Branch
	switch {
	case w.Bare:
		b = "(bare)"
	case w.Detached:
		b = "(detached)"
	}
	if w.Locked {
		b += " locked"
	}
	if w.Prunable {
		b += " prunable"
	}
	return b
}

func runProjectAdd(e env, args []string) error {
	flags := flag.NewFlagSet("project add", flag.ContinueOnError)
	name := flags.String("name", "", "the Project's name (the main checkout's folder name)")
	makeRepo := flags.Bool("init", false, "in no repository, make the folder and a repository (git init) first")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() > 1 {
		return usageError("usage: booster project add [-name N] [-init] [folder]")
	}
	dir, err := filepath.Abs(flags.Arg(0)) // "" is the current folder
	if err != nil {
		return err
	}
	add := e.client().AddProject
	if *makeRepo {
		add = e.client().CreateProject
	}
	p, err := add(dir, *name)
	if err != nil {
		return err
	}
	fmt.Printf("added %s  %s\n", p.Name, p.Dir)
	return nil
}

func runProjectRemove(e env, args []string) error {
	if len(args) != 1 {
		return usageError("usage: booster project remove <name>")
	}
	return e.client().RemoveProject(args[0])
}

func runProjectMove(e env, args []string) error {
	place, err := 0, error(nil)
	if len(args) == 2 {
		place, err = strconv.Atoi(args[1])
	}
	if len(args) != 2 || err != nil || place < 1 {
		return usageError("usage: booster project move <name> <place>, the place 1 for the first")
	}
	return e.client().MoveProject(args[0], place-1)
}

func runProjectImport(e env, args []string) error {
	flags := flag.NewFlagSet("project import", flag.ContinueOnError)
	dir := flags.String("dir", "", "the folder of checkouts (the one that holds most of the Projects, else the home folder)")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return usageError("usage: booster project import [-dir D]")
	}
	abs := *dir
	if abs != "" {
		var err error
		if abs, err = filepath.Abs(abs); err != nil {
			return err
		}
	}
	rep, err := e.client().ImportProjects(abs)
	if err != nil {
		return err
	}
	tw := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	for _, p := range rep.Added {
		fmt.Fprintf(tw, "added\t%s\t%s\n", p.Dir, p.Name)
	}
	for _, f := range rep.Folded {
		fmt.Fprintf(tw, "folded\t%s\tinto %s\n", f.Dir, f.Project)
	}
	for _, s := range rep.Skipped {
		fmt.Fprintf(tw, "skipped\t%s\t%s\n", s.Dir, s.Reason)
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	fmt.Printf("Import of %s at %s: %d added, %d folded, %d skipped.\n",
		rep.Dir, rep.At.Local().Format("2006-01-02 15:04"), len(rep.Added), len(rep.Folded), len(rep.Skipped))
	return nil
}

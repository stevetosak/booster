package cli

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/board"
	"github.com/stevetosak/booster/internal/kalfa"
)

// boardTimeout bounds `booster board`: every Project's reads, when each kalfa
// is slow.
const boardTimeout = 2 * time.Minute

func runBoard(e env, args []string) error {
	flags := flag.NewFlagSet("board", flag.ContinueOnError)
	refresh := flags.Bool("refresh", false, "read every Project again, even when the core's answer is fresh")
	asJSON := flags.Bool("json", false, "print the core's answer as JSON")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return usageError("usage: booster board [-refresh] [-json]")
	}
	ctx, cancel := context.WithTimeout(context.Background(), boardTimeout)
	defer cancel()
	v, err := e.client().Board(ctx, *refresh)
	if err != nil {
		return err
	}
	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		return enc.Encode(v)
	}
	printBoard(os.Stdout, v)
	return nil
}

// printBoard prints each Project that has something to show, then the
// personal deferred items, then the names of the Projects with nothing.
func printBoard(w io.Writer, v board.View) {
	var quiet []string
	for _, p := range v.Projects {
		lines := projectLines(p)
		if len(lines) == 0 {
			quiet = append(quiet, p.Name)
			continue
		}
		printBlock(w, p.Name, lines)
	}
	if lines := append(deferredLines(v.Personal.Deferred), faultLines(v.Personal.Reading)...); len(lines) > 0 {
		printBlock(w, "personal", lines)
	}
	if len(quiet) > 0 {
		fmt.Fprintf(w, "Nothing open in %s.\n", strings.Join(quiet, ", "))
	}
}

func printBlock(w io.Writer, title string, lines []string) {
	fmt.Fprintf(w, "%s\n  %s\n\n", title, strings.Join(lines, "\n  "))
}

func projectLines(p board.Project) []string {
	var lines, closed []string
	for _, t := range p.Tasks {
		if t.Status != kalfa.StatusOpen {
			closed = append(closed, fmt.Sprintf("%s (%s)", t.ID, t.Closed))
			continue
		}
		lines = append(lines, "task      "+t.ID+place(p, t)+": "+clip(t.Goal))
		if t.Next != "" {
			lines = append(lines, "          next: "+clip(t.Next))
		}
	}
	for _, plan := range p.Plans {
		lines = append(lines, fmt.Sprintf("plan      %s (%s, %d of %d steps; %s)", clip(plan.Title), plan.Status, plan.Progress.Done, plan.Progress.Total, plan.Path))
		if plan.Next != nil {
			lines = append(lines, "          next: "+clip(stepLabel(*plan.Next)))
		}
	}
	lines = append(lines, deferredLines(p.Deferred)...)
	if len(closed) > 0 {
		lines = append(lines, "closed    "+strings.Join(closed, ", "))
	}
	return append(lines, faultLines(p.Reading)...)
}

// place says where an open Task is worked on: its branch, its folder when that
// is not the main checkout, and its live sessions.
func place(p board.Project, t board.Task) string {
	var at []string
	if t.Branch != "" {
		at = append(at, t.Branch)
	}
	if t.Worktree != "" && t.Worktree != p.Dir {
		at = append(at, "in "+filepath.Base(t.Worktree))
	}
	if len(t.Sessions) > 0 {
		at = append(at, "sessions "+strings.Join(t.Sessions, " "))
	}
	if len(at) == 0 {
		return ""
	}
	return " (" + strings.Join(at, ", ") + ")"
}

func stepLabel(s kalfa.Step) string {
	if s.SubItem == nil {
		return s.Label
	}
	return s.Label + " → " + s.SubItem.Label
}

func deferredLines(items []kalfa.Deferred) []string {
	var lines []string
	for _, d := range items {
		lines = append(lines, "deferred  "+d.ID+" ("+d.Created+"): "+clip(d.Summary))
	}
	return lines
}

func faultLines(r board.Reading) []string {
	var lines []string
	for _, e := range r.Errors {
		lines = append(lines, "error     "+e)
	}
	for _, p := range r.Problems {
		lines = append(lines, "problem   "+strings.ReplaceAll(p, "\n", " "))
	}
	return lines
}

// clip shortens a text to one terminal line.
func clip(s string) string {
	const max = 110
	if r := []rune(s); len(r) > max {
		return string(r[:max-1]) + "…"
	}
	return s
}

package cli

import (
	"cmp"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/overview"
)

// overviewTimeout bounds `booster overview`: every Project's reads, when each kalfa
// is slow.
const overviewTimeout = 2 * time.Minute

func runOverview(e env, args []string) error {
	flags := flag.NewFlagSet("overview", flag.ContinueOnError)
	refresh := flags.Bool("refresh", false, "read every Project again, even when the core's answer is fresh")
	asJSON := flags.Bool("json", false, "print the core's answer as JSON")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return usageError("usage: booster overview [-refresh] [-json]")
	}
	ctx, cancel := context.WithTimeout(context.Background(), overviewTimeout)
	defer cancel()
	v, err := e.client().Overview(ctx, *refresh)
	if err != nil {
		return err
	}
	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		return enc.Encode(v)
	}
	printOverview(os.Stdout, v, time.Now())
	return nil
}

// printOverview prints what waits for the Operator, the kalfa Agents and their
// threads, each Project that has something to show, the sessions in no
// Project, the personal deferred items, and the names of the Projects with
// nothing.
func printOverview(w io.Writer, v overview.View, now time.Time) {
	if lines := waitingLines(v, now); len(lines) > 0 {
		printBlock(w, "waiting for you", lines)
	}
	if lines := agentLines(v.Agents, now); len(lines) > 0 {
		printBlock(w, "agents", lines)
	}
	var quiet []string
	for _, p := range v.Projects {
		lines := projectLines(p, now)
		if len(lines) == 0 {
			quiet = append(quiet, p.Name)
			continue
		}
		printBlock(w, p.Name, lines)
	}
	if lines := sessionLines(v.Folders, now); len(lines) > 0 {
		printBlock(w, "folders", lines)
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

// waitingLines name the sessions whose agent asks the Operator something.
func waitingLines(v overview.View, now time.Time) []string {
	var lines []string
	add := func(where string, sessions []overview.Session) {
		for _, s := range sessions {
			if s.Shown != nil && s.Shown.State == agentstate.Waiting {
				lines = append(lines, where+"  "+sessionLine(s, now))
			}
		}
	}
	for _, p := range v.Projects {
		add(p.Name, p.Sessions)
	}
	add("folders", v.Folders)
	for _, t := range v.Agents.Threads {
		if t.Waits == kalfa.WaitsOperator {
			lines = append(lines, fmt.Sprintf("thread  %s %s → %s (hop %d): %s", t.ID, t.From.Agent, t.To, t.Hops, releaseCommand(t)))
		}
	}
	return lines
}

// agentLines name each kalfa Agent with its live sessions, main first, then
// each live request thread, the ones that wait for the Operator first.
func agentLines(a overview.Agents, now time.Time) []string {
	var lines []string
	for _, agent := range a.Agents {
		line := "agent     " + agent.Name + " (no store)"
		if agent.Store != "" {
			line = "agent     " + agent.Name + " (store " + agent.Store + ")"
		}
		var sessions []string
		for _, s := range agent.Sessions {
			sessions = append(sessions, strings.TrimSpace(s.ID+" "+s.Role))
		}
		if len(sessions) > 0 {
			line += ": " + strings.Join(sessions, ", ")
		}
		lines = append(lines, line)
	}
	threads := slices.Clone(a.Threads)
	slices.SortStableFunc(threads, func(x, y kalfa.Request) int {
		return cmp.Compare(btoi(y.Waits == kalfa.WaitsOperator), btoi(x.Waits == kalfa.WaitsOperator))
	})
	for _, t := range threads {
		head := fmt.Sprintf("thread    %s %s → %s ", t.ID, t.From.Agent, t.To)
		if t.Waits == kalfa.WaitsOperator {
			lines = append(lines, head+fmt.Sprintf("waits for you (hop %d, %s): %s", t.Hops, releaseCommand(t), clip(t.Summary)))
			continue
		}
		lines = append(lines, head+fmt.Sprintf("%s, %s %s %s ago: %s", t.Status, t.Last.By, t.Last.Verb, age(now.Sub(t.Last.At)), clip(t.Summary)))
	}
	return append(lines, faultLines(a.Reading)...)
}

// releaseCommand is how the Operator lets a thread that waits past its
// chain's hops go on.
func releaseCommand(t kalfa.Request) string { return "kalfa request release " + t.ID }

func btoi(b bool) int {
	if b {
		return 1
	}
	return 0
}

func sessionLines(sessions []overview.Session, now time.Time) []string {
	var lines []string
	for _, s := range sessions {
		lines = append(lines, "session   "+sessionLine(s, now))
	}
	return lines
}

func sessionLine(s overview.Session, now time.Time) string {
	line := s.ID + " " + string(s.Kind)
	if s.Shown != nil {
		line += " " + shownText(*s.Shown, now)
	}
	return line
}

// shownText says what an agent does, since when, and why, as the window shows
// it.
func shownText(s agentstate.Shown, now time.Time) string {
	text := string(s.State) + " " + age(now.Sub(s.Since))
	switch {
	case s.Detail != "":
		text += ": " + s.Detail
	case s.Question != "":
		text += ", asks: " + s.Question
	}
	switch {
	case s.Background == 1:
		text += ", 1 background task"
	case s.Background > 1:
		text += fmt.Sprintf(", %d background tasks", s.Background)
	}
	return text
}

// age is a duration in its largest whole unit.
func age(d time.Duration) string {
	switch {
	case d < time.Minute:
		return fmt.Sprintf("%ds", max(0, int(d.Seconds())))
	case d < time.Hour:
		return fmt.Sprintf("%dm", int(d.Minutes()))
	}
	return fmt.Sprintf("%dh", int(d.Hours()))
}

func projectLines(p overview.Project, now time.Time) []string {
	lines, closed := sessionLines(p.Sessions, now), []string(nil)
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
func place(p overview.Project, t overview.Task) string {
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

func faultLines(r overview.Reading) []string {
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

// Command macosresult tells how the checks on macOS (macos.yml) last ended on a
// branch, main if none is named. They run after the merge and each night, so the
// CI asks this in each pull request: a bad result reaches the next agent also
// when the one that merged is gone, and after a night run, which nobody waits
// for. It ends with 1 when the result is red or missing.
package main

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"os/exec"
)

func main() {
	branch := "main"
	if len(os.Args) > 1 {
		branch = os.Args[1]
	}
	result, from, err := ask(branch)
	if err != nil {
		fmt.Printf("::error::The result of macOS on %s could not be read: %v\n", branch, err)
		os.Exit(1)
	}
	text, ok := report(branch, result, from)
	fmt.Println(text)
	if !ok {
		os.Exit(1)
	}
}

func ask(branch string) (verdict, run, error) {
	var list struct {
		Runs []run `json:"workflow_runs"`
	}
	if err := actions("workflows/macos.yml/runs?per_page=30&branch="+url.QueryEscape(branch), &list); err != nil {
		return unknown, run{}, err
	}
	return lastResult(list.Runs, func(r run) ([]job, error) {
		var list struct {
			Jobs []job `json:"jobs"`
		}
		err := actions(fmt.Sprintf("runs/%d/jobs?per_page=100", r.ID), &list)
		return list.Jobs, err
	})
}

// actions reads a path of the Actions API of this repository with gh.
func actions(path string, into any) error {
	cmd := exec.Command("gh", "api", "repos/{owner}/{repo}/actions/"+path)
	cmd.Stderr = os.Stderr
	out, err := cmd.Output()
	if err != nil {
		return fmt.Errorf("gh api %s: %w", path, err)
	}
	return json.Unmarshal(out, into)
}

// report says the result, and what the agent that reads it does about it.
func report(branch string, result verdict, from run) (text string, ok bool) {
	const notYours = "This pull request is not the cause, and this check does not hold its merge up."
	switch result {
	case green:
		return fmt.Sprintf("macOS is green on %s: %s", branch, from.URL), true
	case red:
		return fmt.Sprintf("::error::macOS is red on %s at %.8s: gh run view %d --log-failed. %s "+
			"Fix it now in a pull request of its own, unless an open one does. %s",
			branch, from.HeadSHA, from.ID, notYours, from.URL), false
	case missing:
		return fmt.Sprintf("::error::macOS has no result on %s at %.8s: the run was cancelled, reached its time limit or got no runner. "+
			"%s Look at it (gh run view %d), start it again (gh run rerun %d --failed) and follow it to its end. %s",
			branch, from.HeadSHA, notYours, from.ID, from.ID, from.URL), false
	default:
		return fmt.Sprintf("macOS has no result on %s yet", branch), true
	}
}

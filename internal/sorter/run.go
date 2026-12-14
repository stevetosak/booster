package sorter

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/headless"
)

// sort has one run over the cards that go to the Operator's other machines, and one
// over those that stay here. A kind with no new card has none.
func (s *Sorter) sort(ctx context.Context, byHand bool) outcome {
	var out outcome
	for _, shared := range []bool{true, false} {
		read, why := s.sortKind(ctx, cards.Kind{Shared: shared, ByHand: byHand})
		if ctx.Err() != nil {
			break
		}
		if why != "" {
			log.Printf("sort: %s; no card was changed", why)
			out = outcome{read: read, why: why}
		}
	}
	return out
}

// sortKind reads the cards of one kind, runs Claude Code over them and applies what
// it found. why is "" when there was nothing to do or it was applied.
func (s *Sorter) sortKind(ctx context.Context, k cards.Kind) (read time.Time, why string) {
	r := s.opts.Cards.Read(k)
	if len(r.Fresh) == 0 {
		return r.At, ""
	}
	places := s.places(r.Fresh)
	began := time.Now()
	log.Printf("sort: started, %d new cards, %d others, %d topics", len(r.Fresh), len(r.Others), len(r.Topics))
	a, cost, why := s.ask(ctx, places, question(r, places))
	if why == "" && !a.namesOne(r.Fresh) {
		why = "its answer has none of the new cards"
	}
	if why != "" {
		return r.At, why
	}
	found, unproven := a.sorting(r, places)
	refused, err := s.opts.Cards.Sort(found)
	if err != nil {
		log.Printf("sort: the cards are not saved: %v", err)
		return r.At, "the cards could not be saved"
	}
	log.Printf("sort: done in %s (%d turns, worth $%.2f of the plan): %d cards, %d refused, %d with no true proof",
		time.Since(began).Round(time.Second), cost.Turns, cost.Dollars, len(found.Cards), len(refused), unproven)
	return r.At, ""
}

// place is the main checkout of a Project with a new card, which a run may
// read.
type place struct {
	Project string `json:"project"`
	Folder  string `json:"folder"`
	// Main is the revision with the finished work, which the folder's own files
	// may be behind.
	Main string `json:"main"`
}

// usage is what a run took of the Operator's plan. Claude Code gives it in the
// dollars that the same run would cost on the paid API.
type usage struct {
	Turns   int
	Dollars float64
}

// runArgs are a run's arguments. The process list shows them, so nothing of a
// card is in them.
func runArgs(c headless.Choice, places []place) []string {
	args := headless.Args(c,
		// No instructions of the Operator's for their own agents, such as to
		// keep a memory.
		"--safe-mode",
		// No transcript: the cards would stay behind in it.
		"--no-session-persistence",
		"--output-format", "json", "--json-schema", answerSchema,
		"--append-system-prompt", system,
	)
	for _, p := range places {
		args = append(args, "--add-dir", p.Folder)
	}
	return args
}

// ask runs Claude Code over a question. why is "" when the answer has the form
// that was asked for, else a few words without any text of the run's.
func (s *Sorter) ask(ctx context.Context, places []place, question []byte) (a answer, u usage, why string) {
	var c headless.Choice
	if s.opts.Choice != nil {
		c = s.opts.Choice()
	}
	if err := os.MkdirAll(s.opts.Dir, 0o700); err != nil {
		return a, u, "the core has no folder to run it in"
	}
	ctx, cancel := context.WithTimeout(ctx, s.opts.Timeout)
	defer cancel()
	cmd := headless.Command(ctx, s.opts.Program, s.opts.Dir, s.opts.Env, runArgs(c.Or(Default), places))
	cmd.Stdin = bytes.NewReader(question)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout // what it writes to its error output may quote a card
	if err := cmd.Start(); err != nil {
		if errors.Is(err, exec.ErrNotFound) {
			return a, u, "Claude Code is not installed"
		}
		return a, u, "Claude Code did not start"
	}
	err := cmd.Wait()
	_ = headless.Kill(cmd) // what it started may outlive it
	if ctx.Err() != nil {
		return a, u, fmt.Sprintf("Claude Code did not answer in %s", minutes(s.opts.Timeout))
	}
	var res result
	if json.Unmarshal(stdout.Bytes(), &res) != nil || res.Type != "result" {
		if err != nil {
			return a, u, "Claude Code ended before it answered"
		}
		return a, u, "Claude Code's answer has another form"
	}
	u = usage{Turns: res.Turns, Dollars: res.Dollars}
	if why := res.fault(); why != "" {
		return a, u, why
	}
	if answerChecker.Check(res.Answer) != nil || json.Unmarshal(res.Answer, &a) != nil {
		return a, u, "Claude Code's answer has another form"
	}
	return a, u, ""
}

func minutes(d time.Duration) string {
	if d < time.Minute {
		return d.String()
	}
	return fmt.Sprintf("%d minutes", int(d.Minutes()))
}

// result is what claude -p --output-format json prints, the parts used here.
type result struct {
	Type    string          `json:"type"`
	Subtype string          `json:"subtype"`
	IsError bool            `json:"is_error"`
	Error   string          `json:"api_error"`
	Status  int             `json:"api_error_status"`
	Turns   int             `json:"num_turns"`
	Dollars float64         `json:"total_cost_usd"`
	Answer  json.RawMessage `json:"structured_output"`
}

// code is a word of Claude Code's own for a fault, as against text that may
// quote a card.
var code = regexp.MustCompile(`^[a-z0-9_]{1,60}$`)

// fault says why a run failed, "" when it did not.
func (r result) fault() string {
	if !r.IsError && r.Subtype == "success" {
		return ""
	}
	switch {
	case r.Error == "no_credential" || strings.Contains(r.Error, "auth") || r.Status == 401 || r.Status == 403:
		return "Claude Code is not logged in"
	case r.Status == 429 || strings.Contains(r.Error, "limit"):
		return "the limit of your Claude plan is reached"
	case r.Status >= 500:
		return fmt.Sprintf("Claude does not answer now (%d)", r.Status)
	}
	for _, word := range []string{r.Error, r.Subtype} {
		if word != "success" && code.MatchString(word) {
			return "Claude Code failed: " + strings.ReplaceAll(word, "_", " ")
		}
	}
	return "Claude Code failed"
}

// places are the main checkouts of the Projects with a new card.
func (s *Sorter) places(fresh []cards.Card) []place {
	overview, err := s.opts.Projects()
	if err != nil {
		log.Printf("sort: the Projects: %v; the run reads none of them", err)
	}
	var out []place
	for _, p := range overview.Projects {
		if p.Error != "" || !hasCardOf(fresh, p.Name) {
			continue
		}
		out = append(out, placeOf(p.Name, p.Dir))
	}
	return out
}

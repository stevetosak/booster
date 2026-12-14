package headless

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Question is a run that answers once, with one JSON result at its end.
type Question struct {
	Program string
	Dir     string // where it stands; it is made when it is missing
	Env     []string
	// Args are the run's (Args or TextArgs). The process list shows them, so
	// nothing private is in them.
	Args []string
	// Input is what it reads on its standard input.
	Input []byte
	// Timeout ends a run that hangs.
	Timeout time.Duration
}

// Answer is what a run gave: its last text, or the answer by its --json-schema.
type Answer struct {
	Text       string
	Structured json.RawMessage
	Usage      Usage
}

// Usage is what a run took of the Operator's plan. Claude Code gives it also in
// the dollars that the same run would cost on the paid API.
type Usage struct {
	Turns   int
	In, Out int // tokens, those of the cache too
	Dollars float64
}

// OtherForm says that an answer has not the form that was asked for.
const OtherForm = "Claude Code's answer has another form"

// Ask runs Claude Code over a question. why is "" when it answered, else a few
// words for the Operator, with nothing of what the run was given or said.
func Ask(ctx context.Context, q Question) (a Answer, why string) {
	if err := os.MkdirAll(q.Dir, 0o700); err != nil {
		return a, "the core has no folder to run it in"
	}
	ctx, cancel := context.WithTimeout(ctx, q.Timeout)
	defer cancel()
	cmd := Command(ctx, q.Program, q.Dir, q.Env, append(slices.Clip(q.Args), "--output-format", "json"))
	cmd.Stdin = bytes.NewReader(q.Input)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout // what it writes to its error output may quote the input
	if err := cmd.Start(); err != nil {
		if errors.Is(err, exec.ErrNotFound) {
			return a, "Claude Code is not installed"
		}
		return a, "Claude Code did not start"
	}
	err := cmd.Wait()
	_ = Kill(cmd) // what it started may outlive it
	if ctx.Err() != nil {
		return a, fmt.Sprintf("Claude Code did not answer in %s", minutes(q.Timeout))
	}
	var res result
	if json.Unmarshal(stdout.Bytes(), &res) != nil || res.Type != "result" {
		if err != nil {
			return a, "Claude Code ended before it answered"
		}
		return a, OtherForm
	}
	a = Answer{Text: res.Text, Structured: res.Structured, Usage: Usage{Turns: res.Turns, In: res.Usage.In + res.Usage.CacheWrite + res.Usage.CacheRead, Out: res.Usage.Out, Dollars: res.Dollars}}
	return a, res.fault()
}

func minutes(d time.Duration) string {
	if d < time.Minute {
		return d.String()
	}
	return fmt.Sprintf("%d minutes", int(d.Minutes()))
}

// result is what claude -p --output-format json prints, the parts used here.
type result struct {
	Type       string          `json:"type"`
	Subtype    string          `json:"subtype"`
	IsError    bool            `json:"is_error"`
	Error      string          `json:"api_error"`
	Status     int             `json:"api_error_status"`
	Turns      int             `json:"num_turns"`
	Dollars    float64         `json:"total_cost_usd"`
	Text       string          `json:"result"`
	Structured json.RawMessage `json:"structured_output"`
	Usage      struct {
		In         int `json:"input_tokens"`
		CacheWrite int `json:"cache_creation_input_tokens"`
		CacheRead  int `json:"cache_read_input_tokens"`
		Out        int `json:"output_tokens"`
	} `json:"usage"`
}

// code is a word of Claude Code's own for a fault, as against text that may
// quote the input.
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

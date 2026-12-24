package brief

import (
	"context"
	_ "embed"
	"encoding/json"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/headless"
	"github.com/stevetosak/booster/internal/oneline"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/transcript"
)

// model is the smallest one, and it does this well: of its sentences on the state
// of 17 sessions of the Operator's, 15 said what the agents had said last. With low
// effort it at times did not think at all, and took a step that was done for one
// that was left.
var model = headless.Choice{Model: "haiku", Effort: "medium"}

// instruction is the run's whole system prompt.
//
//go:embed instruction.txt
var instruction string

const (
	lastTurns = 3 // that a run reads of the Operator, and of the agent
	lastDone  = 5 // closed Sections
)

// question is what a run gets to read.
type question struct {
	Name       string   `json:"name"`
	Repository string   `json:"repository"`
	State      string   `json:"state"`
	Asks       string   `json:"asks"`
	Present    string   `json:"present"`
	Goal       string   `json:"goal"`
	Asked      string   `json:"asked"`
	Done       []string `json:"done"`
	Next       string   `json:"next"`
	Recap      string   `json:"recap"`
	Earlier    string   `json:"earlier"` // a recap after which more was said
	Prompts    []string `json:"prompts"`
	Said       []string `json:"said"`
}

// Work is what is known of a session's work beside its conversation; each part
// is empty where nothing is.
type Work struct {
	Repository string
	Goal       string   // of its kalfa Task
	Done       []string // the Task's closed Sections, the last one last
	Next       string
	Asked      string // by the request thread that it works on
}

// WorkIn is the work that kalfa gives to a session.
func WorkIn(t overview.Tasks, projects []project.Detail, s session.Info) Work {
	w := Work{Repository: project.NameAt(s.Dir, projects)}
	if thread, ok := t.ThreadOf(s); ok {
		w.Asked = thread.Summary
	}
	if task, ok := t.Of(s); ok {
		w.Goal, w.Done, w.Next = task.Goal, task.SectionTitles, task.Next
	}
	return w
}

// questionOf puts together what a run reads; ok is false when nothing says yet
// what the session is about.
func (b *Briefer) questionOf(ctx context.Context, s session.Info) (q question, ok bool) {
	w := b.opts.Work(s)
	end, _ := b.opts.Said(ctx, s) // without a transcript the rest still says something
	b.mu.Lock()
	last := b.last[s.ID]
	b.mu.Unlock()
	q = question{
		Name: s.Called(), Repository: w.Repository, State: stateOf(s), Asks: asksOf(s),
		Goal: oneline.Ends(w.Goal, 2000, 500), Asked: w.Asked, Done: append([]string{}, w.Done[max(0, len(w.Done)-lastDone):]...),
		Prompts: said(end.Turns, transcript.You, "", 250, 150), Said: said(end.Turns, transcript.Agent, last, 600, 1400),
	}
	if s.Brief != nil {
		q.Present = s.Brief.Task
	}
	// What is older than the last words of the agent says no more where the work
	// stands, and the model would take a step that is done for one that is left.
	if len(q.Said) == 0 {
		q.Next = oneline.Ends(w.Next, 500, 0)
	}
	if end.IsOld {
		q.Earlier = end.Recap
	} else {
		q.Recap = end.Recap
	}
	return q, q.Goal != "" || q.Asked != "" || q.Recap != "" || len(q.Prompts)+len(q.Said) > 0
}

// said are the last texts of one side, the newest last and with the most room:
// where the work stands is told in the middle of it too. last is one that the
// turns may not have yet.
func said(turns []transcript.Turn, who transcript.Who, last string, first, end int) []string {
	texts := []string{}
	for _, t := range append(slices.Clip(turns), transcript.Turn{Who: who, Text: last}) {
		text := oneline.Ends(t.Text, first, end)
		if t.Who == who && text != "" && (len(texts) == 0 || texts[len(texts)-1] != text) {
			texts = append(texts, text)
		}
	}
	texts = texts[max(0, len(texts)-lastTurns):]
	for i := range max(0, len(texts)-1) {
		texts[i] = oneline.Ends(texts[i], 200, 200)
	}
	return texts
}

func stateOf(s session.Info) string {
	switch {
	case s.Shown == nil:
		return "idle"
	case s.Shown.State == agentstate.Waiting:
		return "waits"
	case s.Shown.State == agentstate.Working:
		return "works"
	}
	return "idle"
}

// asksOf is what the agent asks the Operator: its question, or the tool that
// waits for a yes with what it works on.
func asksOf(s session.Info) string {
	switch {
	case stateOf(s) != "waits":
		return ""
	case s.Shown.Question != "":
		return s.Shown.Question
	case s.Tool != nil:
		return strings.TrimSuffix(s.Tool.Name+": "+oneline.Ends(s.Tool.Detail, 300, 100), ": ")
	}
	return s.Shown.Detail
}

func (b *Briefer) ask(ctx context.Context, q question) (headless.Answer, string) {
	input, err := json.Marshal(q)
	if err != nil {
		return headless.Answer{}, "its question cannot be written"
	}
	return headless.Ask(ctx, headless.Question{
		Program: b.opts.Program, Dir: b.opts.Dir, Env: b.opts.Env, Input: input, Timeout: b.opts.Timeout,
		Args: headless.TextArgs(model,
			"--safe-mode",              // no instructions of the Operator's for their own agents
			"--no-session-persistence", // no transcript: the talk would stay behind in it
			"--system-prompt", strings.TrimSpace(instruction),
		),
	})
}

// sentences are what a run answers.
type sentences struct {
	Task   string `json:"task"`
	Status string `json:"status"`
}

// maxSentence is how many characters a sentence may have. The run is asked for
// ten words, which are some 60; the box has room for some more, and a longer one
// is cut there.
const maxSentence = 100

// sentencesIn takes the sentences from an answer; ok is false when it does not
// say where the work stands. A small model sometimes writes something round the
// JSON.
func sentencesIn(answer string) (s sentences, ok bool) {
	from, to := strings.IndexByte(answer, '{'), strings.LastIndexByte(answer, '}')
	if from < 0 || to < from || json.Unmarshal([]byte(answer[from:to+1]), &s) != nil {
		return sentences{}, false
	}
	s.Task, s.Status = clean(s.Task), clean(s.Status)
	return s, s.Status != ""
}

var marks = strings.NewReplacer("`", "", "**", "")

// clean is a sentence as the box shows it: plain, on one line, with no full stop.
func clean(sentence string) string {
	return oneline.Of(strings.TrimRight(marks.Replace(sentence), ". \n"), maxSentence)
}

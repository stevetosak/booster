package naming

import (
	"context"
	_ "embed"
	"encoding/json"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/stevetosak/booster/internal/headless"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
)

// model is the smallest one, and it names well: over 229 prompts in 51 sessions
// its name fitted the work 83 times in 100, where Claude Code's own title did 54
// times and a name made with no model, from the work that the session started
// last or the first words of the prompt, 27 times.
var model = headless.Choice{Model: "haiku", Effort: "low"}

// instruction is the run's whole system prompt. That the present name stays is
// the model's own answer "=": asked for a name each time, it found another one
// for two prompts in five.
//
//go:embed instruction.txt
var instruction string

// question is what a run gets to read.
type question struct {
	Repository string   `json:"repository"`
	Present    string   `json:"present"`
	Before     []string `json:"before"` // the first one first
	Agent      string   `json:"agent"`
	Prompt     string   `json:"prompt"`
}

func questionOf(s session.Info, t *talk, projects []project.Detail) question {
	last := len(t.prompts) - 1
	return question{
		Repository: repositoryOf(s, projects), Present: s.WorkName,
		Before: append([]string{}, t.prompts[:last]...), Agent: t.answer, Prompt: t.prompts[last],
	}
}

func (n *Namer) ask(ctx context.Context, q question) (headless.Answer, string) {
	input, err := json.Marshal(q)
	if err != nil {
		return headless.Answer{}, "its question cannot be written"
	}
	return headless.Ask(ctx, headless.Question{
		Program: n.opts.Program, Dir: n.opts.Dir, Env: n.opts.Env, Input: input, Timeout: n.opts.Timeout,
		Args: headless.TextArgs(model,
			"--safe-mode",              // no instructions of the Operator's for their own agents
			"--no-session-persistence", // no transcript: the prompts would stay behind in it
			"--system-prompt", strings.TrimSpace(instruction),
		),
	})
}

// maxName is how many characters a name may have. The run is asked for 32, which
// is what the side bar shows; a little more is cut there.
const maxName = 48

// lead is what a small model sometimes writes before the name.
var lead = regexp.MustCompile(`(?i)^(=+\s*|(session\s+)?name\s*:\s*)+`)

// nameIn is the name in a run's answer, "" for "the present one stays"; ok is
// false when it is neither.
func nameIn(answer string) (name string, ok bool) {
	line, _, _ := strings.Cut(strings.TrimSpace(answer), "\n")
	line = strings.TrimSpace(line)
	if line != "" && strings.Trim(line, "=-") == "" {
		return "", true
	}
	name = session.CleanName(strings.Trim(lead.ReplaceAllString(line, ""), " .\"'`*“”"))
	if name == "" || utf8.RuneCountInString(name) > maxName {
		return "", false
	}
	if plainFirst.MatchString(name) {
		first, size := utf8.DecodeRuneInString(name)
		name = string(unicode.ToUpper(first)) + name[size:]
	}
	return name, true
}

// plainFirst is a first word that takes a capital; "iOS" and "ts1-wk1" do not.
var plainFirst = regexp.MustCompile(`^\p{Ll}+( |$)`)

// command is the name of a skill or a command that begins a prompt.
var command = regexp.MustCompile(`^/[\w:-]+(\s+|$)`)

// wordsOf are the words of a prompt on one line, without the command that it
// begins with.
func wordsOf(prompt string) string {
	return strings.Join(strings.Fields(command.ReplaceAllString(strings.TrimSpace(prompt), "")), " ")
}

// middleCut leaves the beginning and the end of a long text: what is asked stands
// before a pasted text or after it.
func middleCut(text string, max int) string {
	r := []rune(text)
	if len(r) <= max {
		return text
	}
	const end = 150
	return string(r[:max-end]) + " … " + string(r[len(r)-end:])
}

// endOf is the end of a text, with at most max characters.
func endOf(text string, max int) string {
	r := []rune(text)
	return string(r[len(r)-min(len(r), max):])
}

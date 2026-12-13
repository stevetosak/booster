package kalfa

import (
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// StartedMoment and ClosedMoment are when the Task was started and closed: the
// start of that day where an older kalfa did not write down the time, and the
// zero time where it knows neither.
func (t Task) StartedMoment() time.Time { return moment(t.StartedAt, t.Started) }
func (t Task) ClosedMoment() time.Time  { return moment(t.ClosedAt, t.Closed) }

func moment(at *time.Time, day string) time.Time {
	if at != nil {
		return *at
	}
	start, _ := time.ParseInLocation(time.DateOnly, day, time.Local)
	return start
}

// Part is a part of a Task's Section or of its close.
type Part struct {
	Name string `json:"name"`
	Text string `json:"text"`
}

// The closing parts that booster reads.
const (
	PartDone     = "Done"
	PartDoneWhen = "Done when"
)

// Verdict is how a close answers the Task's finish line.
type Verdict string

const (
	Holds       Verdict = "holds"
	NotMet      Verdict = "not met"
	NotAnswered Verdict = "not answered"
)

// verdictLine is kalfa's form of the answer: "holds — <proof>" or
// "not met — <why>".
var verdictLine = regexp.MustCompile(`(?is)^(holds|not met)\s*[—–:-]\s*(\S.*)$`)

// Answer splits the closing part Done when into the verdict and its proof.
func Answer(doneWhen string) (Verdict, string) {
	if m := verdictLine.FindStringSubmatch(doneWhen); m != nil {
		return Verdict(strings.ToLower(m[1])), m[2]
	}
	return NotAnswered, doneWhen
}

var (
	// trunk is an id that is only the main branch's name, which says nothing.
	trunk = regexp.MustCompile(`^(main|master|trunk)$`)
	// plainKind and asideKind are the kinds of work that a branch's name starts
	// with; the second makes another Task of the same work.
	plainKind = regexp.MustCompile(`^(feat|fix|chore)-`)
	asideKind = regexp.MustCompile(`^(docs|design|test|spike|proof|refactor)-(.+)$`)
	acronym   = regexp.MustCompile(`(?i)\b(ui|ux|ci|cd|api|seo|dns|cli|pr|ssh|css)\b`)
)

// Name is the Task's name from its id, since a goal is often a whole prompt; for
// an id that says nothing it is the first words of the goal. The page names a
// Task by the same rule (taskName in frontend/src/board.ts).
func (t Task) Name() string {
	if trunk.MatchString(t.ID) {
		return upTo(t.Goal, 12, ": ", ", ", "; ", ". ", " (")
	}
	name := plainKind.ReplaceAllString(t.ID, "")
	name = asideKind.ReplaceAllString(name, "$2, $1")
	name = acronym.ReplaceAllStringFunc(strings.ReplaceAll(name, "-", " "), strings.ToUpper)
	first, size := utf8.DecodeRuneInString(name)
	if size == 0 {
		return t.ID
	}
	return string(unicode.ToUpper(first)) + name[size:]
}

// upTo is text up to the first of the marks that stands at least least bytes in.
func upTo(text string, least int, marks ...string) string {
	end := len(text)
	for _, m := range marks {
		if i := strings.Index(text, m); i >= least && i < end {
			end = i
		}
	}
	return text[:end]
}

package agentstate

import (
	"regexp"
	"strings"
	"unicode"
)

// QuestionIn gives what an agent asks the Operator at the end of its turn: the
// last question in its final text, or the last request in the last lines of it
// ("Tell me when it is installed"); "" when the text asks nothing. Only the
// agent's own sentences count: no code, quoted words, quoted lines, headings or
// tables.
//
// It is a rule over the words and no judgement, so that it costs nothing and is
// there at once. docs/design.md has what it was measured on and how often it is
// wrong.
func QuestionIn(text string) string {
	parts := sentencesOf(text)
	for _, s := range backward(parts) {
		if question.MatchString(s.masked) {
			return s.plain()
		}
	}
	for _, s := range backward(parts) {
		if s.fromEnd >= requestParts {
			break
		}
		if restful.MatchString(s.masked) {
			return ""
		}
		if s.requests() {
			return s.plain()
		}
	}
	return ""
}

// requestParts is how many of the last paragraphs and list items are read for a
// request. Before them such words mostly tell of a later step.
const requestParts = 3

var (
	fence  = regexp.MustCompile("^\\s*(```|~~~)")
	notOwn = regexp.MustCompile(`^\s*(>|\||#{1,6}\s)`) // a quoted line, a table row, a heading
	item   = regexp.MustCompile(`^\s*([-*+]|\d+[.)])\s+`)
	spans  = regexp.MustCompile("`[^`]+`|\"[^\"]+\"|“[^”]+”")
	ending = regexp.MustCompile(`[.!?:][)*_"”]*\s+`)
	marks  = strings.NewReplacer("**", "", "__", "", "`", "")

	question = regexp.MustCompile(`\?[)*_]*$`)
	request  = regexp.MustCompile(`(?i)` + strings.Join([]string{
		`\b(tell|give|send|show) me\b`,
		`\blet me know\b`,
		`\bplease\b`,
		"(^|[,:*] ?|\\bthen )(say|type|reply|answer|write)( with)? ([\"“`*]|go\\b|yes\\b|done\\b)",
		`\b(needs?|want|until|after|give|wait(s|ing)? for) your (yes|ok|approval|answers?|decisions?|choice|confirmation)\b`,
		`\b(if|when|once|after|until) you (agree|say|confirm|approve|accept|choose|answer|decide)\b`,
		`\bwait(s|ing)? (for|on) you\b`,
		`^[*_ ]*(choose|confirm|pick)\b`,
	}, "|"))
	// noRequest is what makes such a sentence an offer, a condition, or a word
	// on what comes later.
	noRequest = regexp.MustCompile(`(?i)` + strings.Join([]string{
		`\bif you (do not |don't )?(want|like|prefer|find|see|notice|need)\b`,
		`\b(you can|any ?time|later|next session|this session|only (when|after|if|once))\b`,
		`\b(nothing|no (work|step|question|decision)s?|do(es)? not|don't|did not|have your yes)\b`,
		`\bplease (leave|keep)\b`,
	}, "|"))
	condition = regexp.MustCompile(`(?i)^[*_ ]*if\b`)
	ifYouDo   = regexp.MustCompile(`(?i)^[*_ ]*if you (agree|say|confirm|approve|accept|choose|answer|decide)\b`)
	// restful says in plain words that the Operator has nothing to do.
	restful = regexp.MustCompile(`(?i)\b(nothing (here |in this thread )?(waits|is waiting)\b|you have nothing (more |else )?to do\b|(do not|don't) need (an answer|anything) from you\b)`)
)

// sentence is one sentence of a text. masked has an x for each byte of its code
// and of its quoted words, so what stands there is not read.
type sentence struct {
	text, masked string
	fromEnd      int // the paragraphs and list items after its own
}

// requests says that the sentence wants something of the Operator now.
func (s sentence) requests() bool {
	if condition.MatchString(s.masked) && !ifYouDo.MatchString(s.masked) {
		return false
	}
	return request.MatchString(s.masked) && !noRequest.MatchString(s.masked)
}

// plain is the sentence without the marks of Markdown.
func (s sentence) plain() string {
	return strings.TrimSpace(marks.Replace(item.ReplaceAllString(s.text, "")))
}

func backward(all []sentence) func(func(int, sentence) bool) {
	return func(yield func(int, sentence) bool) {
		for i := len(all) - 1; i >= 0; i-- {
			if !yield(i, all[i]) {
				return
			}
		}
	}
}

// sentencesOf gives the agent's own sentences in a Markdown text.
func sentencesOf(text string) []sentence {
	parts := partsOf(text)
	var out []sentence
	for i, part := range parts {
		masked := spans.ReplaceAllStringFunc(part, mask)
		for start := 0; start < len(part); {
			end := len(part)
			if at := ending.FindStringIndex(masked[start:]); at != nil {
				end = start + at[1]
			}
			if own := strings.TrimSpace(part[start:end]); own != "" {
				out = append(out, sentence{text: own, masked: strings.TrimSpace(masked[start:end]), fromEnd: len(parts) - 1 - i})
			}
			start = end
		}
	}
	return out
}

func mask(span string) string {
	open := len(string([]rune(span)[:1]))
	return span[:open] + strings.Repeat("x", len(span)-2*open) + span[len(span)-open:]
}

// partsOf gives the paragraphs and list items of a Markdown text, each on one
// line, without what is not the agent's own words.
func partsOf(text string) []string {
	var parts, now []string
	end := func() {
		if len(now) > 0 {
			parts, now = append(parts, strings.Join(now, " ")), nil
		}
	}
	code := false
	for line := range strings.Lines(text) {
		switch {
		case fence.MatchString(line):
			code = !code
			end()
		case code:
		case strings.TrimSpace(line) == "", notOwn.MatchString(line):
			end()
		default:
			if item.MatchString(line) {
				end()
			}
			now = append(now, strings.TrimFunc(line, unicode.IsSpace))
		}
	}
	end()
	return parts
}

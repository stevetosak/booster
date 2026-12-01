package agentstate

import (
	"encoding/base64"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// programStatus is what a program says of itself with the Program Status
// Protocol (OSC 7501).
type programStatus struct {
	state  programState
	detail string // what a blocked program asks
}

type programState string

const (
	noProgram      programState = "" // it said nothing, or removed its status
	programWorking programState = "working"
	programBlocked programState = "blocked"
	programIdle    programState = "idle"
	programDone    programState = "done"
	programError   programState = "error"
	programClear   programState = "clear"
)

// maxMessage is how many characters of a message are kept; it is shown on one
// line.
const maxMessage = 200

// programKind is what a kind may look like; pi's are permission, question and
// auth.
var programKind = regexp.MustCompile(`^[A-Za-z0-9_-]{1,32}$`)

// parseProgram reads the text of an OSC 7501, for example
// "state=blocked:app=pi:kind=permission:msg=<base64>"; ok is false for one
// that gives no state, such as a program's query for support.
func parseProgram(text string) (s programStatus, ok bool) {
	pairs := map[string]string{}
	for pair := range strings.SplitSeq(text, ":") {
		key, value, _ := strings.Cut(pair, "=")
		pairs[key] = value
	}
	switch state := programState(pairs["state"]); state {
	case programWorking, programIdle, programDone, programError:
		return programStatus{state: state}, true
	case programClear:
		return programStatus{}, true
	case programBlocked:
		s.state = state
		if s.detail = message(pairs["msg"]); s.detail == "" && programKind.MatchString(pairs["kind"]) {
			s.detail = pairs["kind"]
		}
		return s, true
	}
	return s, false
}

// message decodes a message; one that is no plain line of text counts as none,
// since it is printed as it is.
func message(encoded string) string {
	b, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || !utf8.Valid(b) || strings.ContainsFunc(string(b), unicode.IsControl) {
		return ""
	}
	text := []rune(strings.TrimSpace(string(b)))
	if len(text) > maxMessage {
		text = append(text[:maxMessage-1], '…')
	}
	return string(text)
}

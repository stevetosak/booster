package transcript

import (
	"context"
	"encoding/json"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/session"
)

const (
	// startsWithin is how long after its session a conversation may begin: the
	// program starts, then its hooks run, then it has its first prompt.
	startsWithin = 30 * time.Second
	// endsWithin is how long after the end of its session a transcript may still
	// be written.
	endsWithin = 10 * time.Second
	// firstLines is how many lines of a transcript may come before the first one
	// that says when and where it began.
	firstLines = 100
)

// notInName are the characters of a folder that Claude Code writes as "-" in the
// name of the folder of its transcripts.
var notInName = regexp.MustCompile(`[^A-Za-z0-9]`)

// headless is how Claude Code names, in an entry, a run with no terminal.
const headless = "sdk-cli"

// Began finds the conversation that began with a session of which booster knows
// only the folder and the times: the agent's own id of the one that began in
// that folder right after the session's start and was not written any more after
// its end. It is "" where none fits, or more than one, and for another agent
// than Claude Code.
func (s *Store) Began(kind session.Kind, dir string, started, ended time.Time) string {
	f, ok := s.formats[kind].(claude)
	if !ok {
		return ""
	}
	paths, _ := filepath.Glob(filepath.Join(globbed(f.projects), notInName.ReplaceAllString(dir, "-"), "*.jsonl"))
	found := ""
	for _, path := range paths {
		id := strings.TrimSuffix(filepath.Base(path), ".jsonl")
		if !isID(id) || !beganThere(path, dir, started, ended) {
			continue
		}
		if found != "" {
			return ""
		}
		found = id
	}
	return found
}

var globSigns = regexp.MustCompile(`[][*?\\]`)

// globbed is a folder in a pattern of filepath.Glob.
func globbed(dir string) string { return globSigns.ReplaceAllString(dir, `\$0`) }

func beganThere(path, dir string, started, ended time.Time) bool {
	file, written, err := openWritten(path)
	if err != nil {
		return false
	}
	defer file.Close()
	if written.After(ended.Add(endsWithin)) {
		return false
	}
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	there, lines := false, 0
	_ = eachLine(ctx, file, func(line []byte) {
		var e struct {
			Time       string `json:"timestamp"`
			Dir        string `json:"cwd"`
			Entrypoint string `json:"entrypoint"`
		}
		if lines++; lines >= firstLines {
			stop()
		}
		if json.Unmarshal(line, &e) != nil || e.Dir == "" {
			return
		}
		if at := moment(e.Time); !at.IsZero() {
			there = e.Dir == dir && e.Entrypoint != headless && !at.Before(started) && at.Before(started.Add(startsWithin))
			stop()
		}
	})
	return there
}

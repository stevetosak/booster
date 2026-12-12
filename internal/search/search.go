// Package search finds things for the window's overlays. In a checkout, with
// ripgrep: the paths of its files for Search Everywhere, and the lines that
// hold a text for find in files; both leave out what .gitignore and the like
// leave out of git, and .git itself, and keep the hidden files. On the disk:
// the folders whose path starts with what New session's field holds.
package search

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// Timeout bounds one run of ripgrep.
const Timeout = 15 * time.Second

// MaxPaths is the most paths that Paths gives.
const MaxPaths = 50_000

// lineCut is the longest line that a hit shows whole, in bytes; a longer
// one is cut around its first match.
const lineCut = 400

// ErrQuery means ripgrep refused the query: a regular expression or a file
// mask that does not parse. The error holds ripgrep's message.
var ErrQuery = errors.New("the search cannot run")

// Query is what find in files looks for.
type Query struct {
	Text  string `json:"text"`
	Case  bool   `json:"case"`  // match the case; else ignore it
	Word  bool   `json:"word"`  // whole words only
	Regex bool   `json:"regex"` // Text is a regular expression (Rust's syntax); else plain text
	// Mask limits the files by globs, split by commas ("*.go, !*_test.go");
	// a glob with no slash matches a file's name in any folder.
	Mask string `json:"mask"`
}

// Hit is one line that holds the text.
type Hit struct {
	Path string `json:"path"` // relative to the checkout, with slashes
	Line int    `json:"line"` // from 1
	// Text is the line without its end, cut around the first match when it
	// is long; a cut end shows as "…".
	Text string `json:"text"`
	// Ranges are the matches in Text as [start, end) in UTF-16 code units,
	// the page's string offsets.
	Ranges [][2]int `json:"ranges"`
	// Columns are the matches in the whole line, the same way: where the
	// editor puts the cursor.
	Columns [][2]int `json:"columns"`
}

// Found are the hits in the order of their paths.
type Found struct {
	Hits []Hit `json:"hits"`
	More bool  `json:"more"` // the search stopped at the limit
}

// Paths gives the paths of a checkout's files, relative and sorted.
func Paths(ctx context.Context, dir string) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, Timeout)
	defer cancel()
	cmd := rg(ctx, dir, "--files", "--null", ".")
	var stderr bytes.Buffer
	cmd.Stderr = &limited{max: 4 << 10, buf: &stderr}
	out, err := cmd.Output()
	// Exit 1 is no files; 2 with paths is a folder it could not read.
	if err != nil && !(exitCode(err) == 1 || exitCode(err) == 2 && len(out) > 0) {
		return nil, ripgrepError(err, &stderr)
	}
	paths := []string{}
	for p := range strings.SplitSeq(string(out), "\x00") {
		if p != "" && len(paths) < MaxPaths {
			paths = append(paths, strings.TrimPrefix(p, "./"))
		}
	}
	slices.Sort(paths) // ripgrep's own --sort runs on one thread
	return paths, nil
}

// Find gives the lines of a checkout's files that hold the query's text, at
// most limit of them.
func Find(ctx context.Context, dir string, q Query, limit int) (Found, error) {
	found := Found{Hits: []Hit{}}
	if q.Text == "" {
		return found, nil
	}
	ctx, cancel := context.WithTimeout(ctx, Timeout)
	defer cancel()
	cmd := rg(ctx, dir, findArgs(q)...)
	var stderr bytes.Buffer
	cmd.Stderr = &limited{max: 4 << 10, buf: &stderr}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return found, err
	}
	if err := cmd.Start(); err != nil {
		return found, ripgrepError(err, &stderr)
	}
	dec := json.NewDecoder(out)
	for {
		var m message
		if err := dec.Decode(&m); err != nil {
			break // the end, or a run that ended early; Wait tells which
		}
		if m.Type != "match" || m.Data.Lines.Text == nil || m.Data.Path.Text == nil {
			continue // a line or a path that is not UTF-8 has no text to show
		}
		if len(found.Hits) == limit {
			found.More = true
			cancel()
			break
		}
		found.Hits = append(found.Hits, hitOf(m.Data))
	}
	_, _ = io.Copy(io.Discard, out)
	err = cmd.Wait()
	switch {
	case found.More, err == nil, exitCode(err) == 1:
		return found, nil
	case exitCode(err) == 2 && len(found.Hits) > 0:
		return found, nil // some files could not be read
	case ctx.Err() != nil:
		return found, fmt.Errorf("ripgrep in %s: %w", dir, ctx.Err())
	case exitCode(err) == 2:
		return found, fmt.Errorf("%w: %s", ErrQuery, firstLine(stderr.String()))
	}
	return found, ripgrepError(err, &stderr)
}

func findArgs(q Query) []string {
	args := []string{"--json", "--sort=path", "--max-filesize=5M"}
	if !q.Regex {
		args = append(args, "--fixed-strings")
	}
	if q.Case {
		args = append(args, "--case-sensitive")
	} else {
		args = append(args, "--ignore-case")
	}
	if q.Word {
		args = append(args, "--word-regexp")
	}
	for g := range strings.SplitSeq(q.Mask, ",") {
		if g = strings.TrimSpace(g); g != "" {
			args = append(args, "--glob="+g)
		}
	}
	return append(args, "--regexp="+q.Text, ".")
}

// rg is ripgrep in dir with booster's fixed options: no config file of the
// user's, the hidden files, no .git.
func rg(ctx context.Context, dir string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, "rg", append([]string{"--no-config", "--hidden", "--glob=!.git"}, args...)...)
	cmd.Dir = dir
	return cmd
}

// message is one line of ripgrep's --json output; only matches are read.
type message struct {
	Type string `json:"type"`
	Data match  `json:"data"`
}

type match struct {
	Path       text `json:"path"`
	Lines      text `json:"lines"`
	LineNumber int  `json:"line_number"`
	Submatches []struct {
		Start int `json:"start"` // in bytes of Lines
		End   int `json:"end"`
	} `json:"submatches"`
}

// text is ripgrep's text, which has no Text when it is not UTF-8.
type text struct {
	Text *string `json:"text"`
}

func hitOf(d match) Hit {
	line := strings.TrimRight(*d.Lines.Text, "\r\n")
	byteRanges := make([][2]int, 0, len(d.Submatches))
	for _, s := range d.Submatches {
		byteRanges = append(byteRanges, [2]int{min(s.Start, len(line)), min(s.End, len(line))})
	}
	shown, ranges := Cut(line, byteRanges, lineCut/4, lineCut)
	columns := make([][2]int, 0, len(byteRanges))
	for _, r := range byteRanges {
		columns = append(columns, [2]int{utf16Len(line[:r[0]]), utf16Len(line[:r[1]])})
	}
	return Hit{Path: strings.TrimPrefix(*d.Path.Text, "./"), Line: d.LineNumber, Text: shown, Ranges: ranges, Columns: columns}
}

// Cut gives the part of a line around its first match when the line is longer
// than size bytes, with lead bytes before the match and "…" where it was cut;
// and the matches, byte ranges of the line, as UTF-16 ranges in what it gives.
func Cut(line string, matches [][2]int, lead, size int) (string, [][2]int) {
	from, to := 0, len(line)
	if len(line) > size {
		first := 0
		if len(matches) > 0 {
			first = matches[0][0]
		}
		from = max(0, first-lead)
		to = min(len(line), from+size)
		from = max(0, min(from, to-size))
		for from > 0 && !utf8.RuneStart(line[from]) {
			from--
		}
		for to < len(line) && !utf8.RuneStart(line[to]) {
			to++
		}
	}
	before, after := "", ""
	if from > 0 {
		before = "…"
	}
	if to < len(line) {
		after = "…"
	}
	shift := utf16Len(before) - utf16Len(line[:from])
	ranges := [][2]int{}
	for _, m := range matches {
		if m[1] < from || m[0] > to {
			continue // outside the part shown
		}
		s, e := max(m[0], from), min(m[1], to)
		ranges = append(ranges, [2]int{utf16Len(line[:s]) + shift, utf16Len(line[:e]) + shift})
	}
	return before + line[from:to] + after, ranges
}

// utf16Len is the length of s in UTF-16 code units.
func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		if r >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

func exitCode(err error) int {
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		return exit.ExitCode()
	}
	return -1
}

func ripgrepError(err error, stderr *bytes.Buffer) error {
	if errors.Is(err, exec.ErrNotFound) {
		return fmt.Errorf("ripgrep (rg) is not installed: %w", err)
	}
	if msg := firstLine(stderr.String()); msg != "" {
		return fmt.Errorf("ripgrep: %w: %s", err, msg)
	}
	return fmt.Errorf("ripgrep: %w", err)
}

// firstLine is what ripgrep's message says, on one line. A regex error starts
// with "regex parse error:", shows the pattern and names the fault last.
func firstLine(s string) string {
	lines := strings.Split(strings.TrimSpace(s), "\n")
	first := strings.TrimPrefix(strings.TrimSpace(lines[0]), "rg: ")
	if last := strings.TrimSpace(lines[len(lines)-1]); len(lines) > 1 && strings.HasPrefix(last, "error:") {
		return first + " " + strings.TrimSpace(strings.TrimPrefix(last, "error:"))
	}
	return first
}

// limited keeps the first max bytes written to it and drops the rest.
type limited struct {
	max int
	buf *bytes.Buffer
}

func (l *limited) Write(p []byte) (int, error) {
	if room := l.max - l.buf.Len(); room > 0 {
		l.buf.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}

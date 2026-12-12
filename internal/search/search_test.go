package search

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/gittest"
)

// checkout makes a repository with tracked, untracked, ignored, hidden and
// binary files, and a linked worktree of it with one file of its own.
func checkout(t *testing.T) (repo, wt string) {
	t.Helper()
	gittest.Isolate(t)
	repo = gittest.Repo(t, filepath.Join(gittest.Dir(t), "repo"))
	write(t, repo, map[string]string{
		".gitignore":      "build/\n*.log\n",
		"main.go":         "package main\n\nfunc Hello() string { return \"hello world\" }\n",
		"sub/notes.txt":   "Hello again\nhello_world is one word\n",
		".config/app.txt": "hello from a hidden folder\n",
		"build/out.txt":   "hello from an ignored folder\n",
		"run.log":         "hello from an ignored file\n",
		"blob.bin":        "hello\x00binary\n",
	})
	gittest.Run(t, repo, "add", ".gitignore", "main.go")
	gittest.Run(t, repo, "commit", "-q", "-m", "files")
	wt = gittest.Worktree(t, repo, filepath.Join(filepath.Dir(repo), "wt"), "work")
	write(t, wt, map[string]string{"new.go": "package main // hello\n", "build/x.txt": "hello\n"})
	return repo, wt
}

func write(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	for name, text := range files {
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestPaths(t *testing.T) {
	repo, wt := checkout(t)
	got, err := Paths(context.Background(), repo)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{".config/app.txt", ".gitignore", "blob.bin", "main.go", "sub/notes.txt"}
	if !slices.Equal(got, want) {
		t.Errorf("Paths(repo) = %q, want %q (sorted; ignored files and .git left out, hidden ones kept)", got, want)
	}
	got, err = Paths(context.Background(), wt)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{".gitignore", "main.go", "new.go"}; !slices.Equal(got, want) {
		t.Errorf("Paths(worktree) = %q, want %q (the worktree's .git file and ignored folder left out)", got, want)
	}
}

func TestFind(t *testing.T) {
	repo, _ := checkout(t)
	for _, tc := range []struct {
		name string
		q    Query
		want []string // path:line of each hit
	}{
		{"plain text ignores the case", Query{Text: "hello"}, []string{".config/app.txt:1", "main.go:3", "sub/notes.txt:1", "sub/notes.txt:2"}},
		{"match case", Query{Text: "Hello", Case: true}, []string{"main.go:3", "sub/notes.txt:1"}},
		{"whole words", Query{Text: "hello", Word: true}, []string{".config/app.txt:1", "main.go:3", "sub/notes.txt:1"}},
		{"plain text is not a pattern", Query{Text: "hello.world"}, nil},
		{"a regular expression", Query{Text: "hello.world", Regex: true}, []string{"main.go:3", "sub/notes.txt:2"}},
		{"a file mask", Query{Text: "hello", Mask: "*.go"}, []string{"main.go:3"}},
		{"a mask that leaves out", Query{Text: "hello", Mask: " !*.txt , "}, []string{"main.go:3"}},
		{"no text finds nothing", Query{Text: ""}, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, err := Find(context.Background(), repo, tc.q, 100)
			if err != nil {
				t.Fatal(err)
			}
			var got []string
			for _, h := range f.Hits {
				got = append(got, h.Path+":"+strconv.Itoa(h.Line))
			}
			if !slices.Equal(got, tc.want) || f.More {
				t.Errorf("Find(%+v) = %q more %v, want %q", tc.q, got, f.More, tc.want)
			}
		})
	}
}

func TestFindMarksTheMatches(t *testing.T) {
	repo, _ := checkout(t)
	f, err := Find(context.Background(), repo, Query{Text: "hello", Mask: "notes.txt"}, 100)
	if err != nil {
		t.Fatal(err)
	}
	want := []Hit{
		{Path: "sub/notes.txt", Line: 1, Text: "Hello again", Ranges: [][2]int{{0, 5}}, Columns: [][2]int{{0, 5}}},
		{Path: "sub/notes.txt", Line: 2, Text: "hello_world is one word", Ranges: [][2]int{{0, 5}}, Columns: [][2]int{{0, 5}}},
	}
	if !hitsEqual(f.Hits, want) {
		t.Errorf("hits = %+v, want %+v", f.Hits, want)
	}
}

func TestFindGivesTheColumnsInTheWholeLine(t *testing.T) {
	gittest.Isolate(t)
	dir := gittest.Repo(t, filepath.Join(gittest.Dir(t), "repo"))
	write(t, dir, map[string]string{"long.txt": "ж" + strings.Repeat("a", 900) + "needle\n"})
	f, err := Find(context.Background(), dir, Query{Text: "needle"}, 10)
	if err != nil || len(f.Hits) != 1 {
		t.Fatalf("Find = %+v, %v; want one hit", f, err)
	}
	h := f.Hits[0]
	if want := [][2]int{{901, 907}}; !slices.Equal(h.Columns, want) {
		t.Errorf("columns = %v, want %v: UTF-16 offsets in the whole line", h.Columns, want)
	}
	if r := h.Ranges[0]; []rune(h.Text)[r[0]] != 'n' || r[0] == h.Columns[0][0] {
		t.Errorf("ranges %v in the cut text %q…, want the cut text's own offsets", h.Ranges, h.Text[:10])
	}
}

func TestFindStopsAtTheLimit(t *testing.T) {
	repo, _ := checkout(t)
	f, err := Find(context.Background(), repo, Query{Text: "hello"}, 2)
	if err != nil {
		t.Fatal(err)
	}
	if len(f.Hits) != 2 || !f.More {
		t.Errorf("Find with limit 2 = %d hits, more %v; want 2 hits and more", len(f.Hits), f.More)
	}
}

func TestFindRefusesABadQuery(t *testing.T) {
	repo, _ := checkout(t)
	for _, q := range []Query{{Text: "(", Regex: true}, {Text: "hello", Mask: "[z-a]"}} {
		_, err := Find(context.Background(), repo, q, 10)
		if !errors.Is(err, ErrQuery) || strings.Contains(err.Error(), "\n") {
			t.Errorf("Find(%+v) error = %v, want ErrQuery on one line", q, err)
		}
	}
	if _, err := Find(context.Background(), repo, Query{Text: "("}, 10); err != nil {
		t.Errorf("plain text %q: %v, want no error", "(", err)
	}
}

func TestCut(t *testing.T) {
	long := strings.Repeat("a", 1000) + "MATCH" + strings.Repeat("b", 1000)
	for _, tc := range []struct {
		name       string
		line       string
		matches    [][2]int
		wantText   string
		wantRanges [][2]int
	}{
		{"a short line stays whole", "ab hello", [][2]int{{3, 8}}, "ab hello", [][2]int{{3, 8}}},
		{"ranges count UTF-16 units", "ж😀 hello", [][2]int{{7, 12}}, "ж😀 hello", [][2]int{{4, 9}}},
		{
			"a long line is cut around its first match", long, [][2]int{{1000, 1005}},
			"…" + strings.Repeat("a", 100) + "MATCH" + strings.Repeat("b", lineCut-105) + "…", [][2]int{{101, 106}},
		},
		{
			"a match at the start keeps the start", "MATCH" + strings.Repeat("c", 600), [][2]int{{0, 5}},
			"MATCH" + strings.Repeat("c", lineCut-5) + "…", [][2]int{{0, 5}},
		},
		{
			"a match at the end keeps the end", strings.Repeat("c", 600) + "MATCH", [][2]int{{600, 605}},
			"…" + strings.Repeat("c", lineCut-5) + "MATCH", [][2]int{{lineCut - 4, lineCut + 1}},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			text, ranges := Cut(tc.line, tc.matches, lineCut/4, lineCut)
			if text != tc.wantText || !slices.Equal(ranges, tc.wantRanges) {
				t.Errorf("cut = %q %v, want %q %v", text, ranges, tc.wantText, tc.wantRanges)
			}
		})
	}
}

func TestCutKeepsWholeCharacters(t *testing.T) {
	line := strings.Repeat("ж", 400) + "MATCH" + strings.Repeat("ж", 400)
	at := len(strings.Repeat("ж", 400))
	text, ranges := Cut(line, [][2]int{{at, at + 5}}, lineCut/4, lineCut)
	if !strings.HasPrefix(text, "…ж") || !strings.HasSuffix(text, "ж…") {
		t.Errorf("cut text %q… does not end on whole characters", text[:20])
	}
	runes := []rune(text)
	if got := string(runes[ranges[0][0]:ranges[0][1]]); got != "MATCH" {
		t.Errorf("the range marks %q, want MATCH", got)
	}
}

func hitsEqual(a, b []Hit) bool {
	return slices.EqualFunc(a, b, func(x, y Hit) bool {
		return x.Path == y.Path && x.Line == y.Line && x.Text == y.Text && slices.Equal(x.Ranges, y.Ranges) && slices.Equal(x.Columns, y.Columns)
	})
}

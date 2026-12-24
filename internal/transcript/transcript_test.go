package transcript

import (
	"bytes"
	"context"
	"errors"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/session"
)

const (
	claudeID = "0b0c7a52-3f7e-4c39-9d8e-5a1f0c9f1a11"
	piID     = "c1d2e3f4-0000-4000-8000-123456789abc"
)

// claudeLines is an invented conversation in the form that Claude Code 2.1.346
// writes, with lines that booster does not know and broken ones between.
var claudeLines = []string{
	`{"type":"mode","mode":"default","sessionId":"x"}`,
	`{"parentUuid":null,"isSidechain":false,"type":"user","message":{"role":"user","content":"Plan the settings file.\nStart with its schema."},"timestamp":"2026-12-12T09:00:00.000Z","cwd":"/src/app"}`,
	`{"type":"user","isMeta":true,"message":{"role":"user","content":"settings file: Claude Code's own words"},"timestamp":"2026-12-12T09:00:01.000Z"}`,
	`{"type":"assistant","message":{"role":"assistant","content":[{"type":"thinking","thinking":"the settings file, I think","signature":"s"}]},"timestamp":"2026-12-12T09:00:02.000Z"}`,
	`{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"The Settings  File goes in the config folder."}]},"timestamp":"2026-12-12T09:00:03.000Z"}`,
	`{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"t1","name":"Write","input":{"file_path":"/src/app/internal/schema.go","content":"a settings file"}}]},"timestamp":"2026-12-12T09:00:04.000Z"}`,
	`{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"wrote the settings file"}]},"timestamp":"2026-12-12T09:00:05.000Z"}`,
	`{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"t2","name":"Bash","input":{"command":"go test\n  ./...","description":"Run the tests"}}]},"timestamp":"2026-12-12T09:00:06.000Z"}`,
	`{"type":"assistant","isSidechain":true,"message":{"role":"assistant","content":[{"type":"text","text":"a subagent on the settings file"}]}}`,
	`{"type":"user","message":{"role":"user","content":"<task-notification>the settings file</task-notification>"}}`,
	`{"type":"user","message":{"role":"user","content":"<command-name>/review</command-name>\n<command-message>review</command-message>\n<command-args>the schema</command-args>"},"timestamp":"2026-12-12T09:01:00.000Z"}`,
	`{"type":"user","message":{"role":"user","content":"<local-command-stdout>settings file</local-command-stdout>"}}`,
	`{"type":"user","message":{"role":"user","content":"<bash-input>ls docs</bash-input>"},"timestamp":"2026-12-12T09:01:01.000Z"}`,
	`{"type":"user","isCompactSummary":true,"message":{"role":"user","content":"a summary that names the settings file"}}`,
	`{"type":"system","subtype":"away_summary","content":"We plan the settings file.","timestamp":"2026-12-12T09:01:30.000Z"}`,
	`{"type":"system","subtype":"away_summary","content":"We plan the settings file (its schema first). Next, write it. (turn off recaps in /config)","timestamp":"2026-12-12T09:02:00.000Z"}`,
	`{"type":"system","subtype":"away_summary","content":["settings file"]}`,
	`{"type":"system","subtype":"informational","content":"settings file"}`,
	`{"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": "<b>Why</b> there?"}, {"type": "image", "source": {}}, 7]}, "timestamp": "yesterday"}`,
	`{"type":"user","message":"settings file"}`,
	`{"type":"user","message":{"content":{"text":"settings file"}}}`,
	`{"type":"assistant","message":{"content":[{"type":"text","text":["settings file"]}]}}`,
	`{"type":"user","message":{"role":"user","content":"cut in the sett`,
	`not JSON "type":"user" settings file`,
	"\x00\x00",
	``,
	`[]`,
	`{"type":"a-later-kind","message":{"content":"settings file"}}`,
}

var claudeTurns = []Turn{
	{Who: You, Text: "Plan the settings file.\nStart with its schema.", At: at(0, 0)},
	{Who: Agent, Text: "The Settings  File goes in the config folder.", Tools: []Tool{{"Write", "internal/schema.go"}, {"Bash", "go test ./..."}}, At: at(0, 3)},
	{Who: You, Text: "/review the schema", At: at(1, 0)},
	{Who: You, Text: "! ls docs", At: at(1, 1)},
	{Who: You, Text: "<b>Why</b> there?"},
}

// piLines is an invented session of pi in version 3 of its format.
var piLines = []string{
	`{"type":"session","version":3,"id":"` + piID + `","timestamp":"2026-12-12T09:00:00.000Z","cwd":"/src/app"}`,
	`{"type":"message","id":"a","parentId":null,"timestamp":"2026-12-12T09:00:00.000Z","message":{"role":"system","content":"settings file","sections":{}}}`,
	`{"type":"message","id":"b","parentId":"a","timestamp":"2026-12-12T09:02:00.000Z","message":{"role":"user","content":[{"type":"text","text":"Three themes, please."}]}}`,
	`{"type":"model_change","id":"c","parentId":"b","provider":"p","modelId":"m"}`,
	`{"type":"message","id":"d","parentId":"c","timestamp":"2026-12-12T09:02:01.000Z","message":{"role":"assistant","content":[{"type":"thinking","thinking":"settings file"},{"type":"toolCall","id":"1","name":"read","arguments":{"path":"/src/app/themes.ts"}},{"type":"a-later-kind"}]}}`,
	`{"type":"message","id":"e","parentId":"d","message":{"role":"toolResult","toolName":"read","content":[{"type":"text","text":"settings file"}]}}`,
	`{"type":"message","id":"f","parentId":"e","timestamp":"2026-12-12T09:02:02.000Z","message":{"role":"assistant","content":[{"type":"text","text":"Each theme names the settings\nfile's key."},{"type":"toolCall","id":"2","name":"write","arguments":{"path":"themes.ts","content":"x"}}]}}`,
	`{"type":"compaction","id":"g","parentId":"f","summary":"settings file"}`,
	`{"type":"message","id":"h","message":{"role":"a-later-role","content":"settings file"}}`,
	`{"type":"message","id":"i","message":{"role":"user","content":"as one text"}}`,
	`{"type":"message","message":7}`,
	`{"type":"message","id":"j","message":{"role":"assistant","con`,
}

var piTurns = []Turn{
	{Who: You, Text: "Three themes, please.", At: at(2, 0)},
	{Who: Agent, Tools: []Tool{{"read", "themes.ts"}}, At: at(2, 1)},
	{Who: Agent, Text: "Each theme names the settings\nfile's key.", Tools: []Tool{{"write", "themes.ts"}}, At: at(2, 2)},
	{Who: You, Text: "as one text"},
}

func at(min, sec int) time.Time { return time.Date(2026, 12, 12, 9, min, sec, 0, time.UTC) }

// store has the two conversations under a home folder of its own, whose
// environment it runs with.
func store(t *testing.T) (*Store, string) {
	t.Helper()
	home := t.TempDir()
	write(t, filepath.Join(home, ".claude", "projects", "-src-app", claudeID+".jsonl"), claudeLines...)
	write(t, filepath.Join(home, ".pi", "agent", "sessions", "--src-app--", "2026-12-12T09-00-00-000Z_"+piID+".jsonl"), piLines...)
	return New([]string{"HOME=" + home}), home
}

func write(t *testing.T, path string, lines ...string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")), 0o600); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, s *Store, kind session.Kind, id string) []Turn {
	t.Helper()
	turns, err := s.Read(context.Background(), kind, id)
	if err != nil {
		t.Fatalf("%s %s: %v", kind, id, err)
	}
	return turns
}

// TestReadSkipsWhatItDoesNotKnow: the turns hold what was said and told, and
// neither an unknown line nor a broken one is an error.
func TestReadSkipsWhatItDoesNotKnow(t *testing.T) {
	s, _ := store(t)
	for _, c := range []struct {
		kind session.Kind
		id   string
		want []Turn
	}{{session.KindClaude, claudeID, claudeTurns}, {session.KindPi, piID, piTurns}} {
		got := read(t, s, c.kind, c.id)
		if len(got) != len(c.want) {
			t.Fatalf("%s: %d turns, want %d: %+v", c.kind, len(got), len(c.want), got)
		}
		for i := range got {
			if !reflect.DeepEqual(got[i], c.want[i]) {
				t.Errorf("%s, turn %d:\n got %+v\nwant %+v", c.kind, i, got[i], c.want[i])
			}
		}
	}
}

func TestASessionWithNoTranscript(t *testing.T) {
	s, home := store(t)
	write(t, filepath.Join(home, ".claude", "secret.jsonl"), claudeLines[1])
	write(t, filepath.Join(home, ".claude", "projects", "top.jsonl"), claudeLines[1])
	if err := os.MkdirAll(filepath.Join(home, ".claude", "projects", "-src-app", "folder.jsonl"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name string
		kind session.Kind
		id   string
	}{
		{"nothing said yet", session.KindClaude, "11111111-2222-4333-8444-555555555555"},
		{"a pi that said nothing yet", session.KindPi, claudeID},
		{"a shell", session.KindShell, claudeID},
		{"no id", session.KindClaude, ""},
		{"an id that leads out of its folder", session.KindClaude, "../../secret"},
		{"an id that leads to the folder above", session.KindClaude, "../top"},
		{"an absolute path", session.KindClaude, filepath.Join(home, ".claude", "secret")},
		{"a pattern", session.KindClaude, "*"},
		{"the end of another id", session.KindPi, "123456789abc"},
		{"a folder", session.KindClaude, "folder"},
	} {
		if turns, err := s.Read(context.Background(), c.kind, c.id); !errors.Is(err, ErrNone) || turns != nil {
			t.Errorf("%s: %d turns, %v; want ErrNone", c.name, len(turns), err)
		}
	}
	if _, err := New([]string{"HOME=" + t.TempDir()}).Read(context.Background(), session.KindPi, piID); !errors.Is(err, ErrNone) {
		t.Errorf("with no folder of pi's: %v", err)
	}
}

// TestTheFoldersOfTheEnvironment: the agents take their folders from the
// environment that the core starts them with.
func TestTheFoldersOfTheEnvironment(t *testing.T) {
	home := t.TempDir()
	write(t, filepath.Join(home, "cc", "projects", "-p", claudeID+".jsonl"), claudeLines[1])
	write(t, filepath.Join(home, "pi", "sessions", "--p--", "t_"+piID+".jsonl"), piLines[2])
	write(t, filepath.Join(home, "flat", "t_"+piID+".jsonl"), piLines[2], piLines[9])
	env := []string{"HOME=" + home, "CLAUDE_CONFIG_DIR=" + filepath.Join(home, "cc"), "PI_CODING_AGENT_DIR=~/pi"}
	s := New(env)
	if c, p := read(t, s, session.KindClaude, claudeID), read(t, s, session.KindPi, piID); len(c) != 1 || len(p) != 1 {
		t.Errorf("%d turns of Claude Code and %d of pi, want 1 and 1", len(c), len(p))
	}
	if p := read(t, New(append(env, "PI_CODING_AGENT_SESSION_DIR=~/flat")), session.KindPi, piID); len(p) != 2 {
		t.Errorf("pi's own session folder: %d turns, want 2", len(p))
	}
}

func TestTheNewestOfTwoTranscriptsCounts(t *testing.T) {
	s, home := store(t)
	moved := filepath.Join(home, ".claude", "projects", "-src-moved", claudeID+".jsonl")
	write(t, moved, claudeLines[1])
	old := time.Now().Add(-time.Hour)
	if err := os.Chtimes(moved, old, old); err != nil {
		t.Fatal(err)
	}
	if got := read(t, s, session.KindClaude, claudeID); len(got) != len(claudeTurns) {
		t.Errorf("%d turns, want those of the file written last", len(got))
	}
}

// TestEnd: the end of a long conversation has its last turns and the last recap,
// and the line that the read begins in tells nothing.
func TestEnd(t *testing.T) {
	s, home := store(t)
	end := func(kind session.Kind, id string) End {
		t.Helper()
		e, err := s.End(context.Background(), kind, id)
		if err != nil {
			t.Fatal(err)
		}
		return e
	}
	if got, want := end(session.KindClaude, claudeID), (End{Turns: claudeTurns, Recap: "We plan the settings file (its schema first). Next, write it.", IsOld: true}); !reflect.DeepEqual(got, want) {
		t.Errorf("a short one:\n got %+v\nwant %+v", got, want)
	}
	if got := end(session.KindPi, piID); len(got.Turns) != len(piTurns) || got.Recap != "" {
		t.Errorf("one of pi: %+v", got)
	}
	const id = "2b2b2b2b-0000-4000-8000-000000000000"
	said := func(text string) string {
		return `{"type":"assistant","message":{"content":[{"type":"text","text":"` + text + `"}]}}`
	}
	recap := `{"type":"system","subtype":"away_summary","content":"Halfway."}`
	write(t, filepath.Join(home, ".claude", "projects", "-src-app", id+".jsonl"), said("the beginning"), said(strings.Repeat("x", endBytes)), said("the end"), recap)
	if got := end(session.KindClaude, id); len(got.Turns) != 1 || got.Turns[0].Text != "the end" || got.Recap != "Halfway." || got.IsOld {
		t.Errorf("a long one has %d turns and the recap %q, which is old: %v", len(got.Turns), got.Recap, got.IsOld)
	}
	if _, err := s.End(context.Background(), session.KindClaude, "3c3c3c3c-0000-4000-8000-000000000000"); !errors.Is(err, ErrNone) {
		t.Errorf("one that is not there: %v", err)
	}
}

func TestLongLines(t *testing.T) {
	long := `{"type":"assistant","message":{"content":[{"type":"text","text":"` + strings.Repeat("long ", 1<<19) + `end"}]}}`
	in := strings.Join([]string{claudeLines[1], long, strings.Repeat("x", maxLine+1), claudeLines[4]}, "\n")
	var sizes []int
	if err := eachLine(context.Background(), strings.NewReader(in), func(line []byte) { sizes = append(sizes, len(line)) }); err != nil {
		t.Fatal(err)
	}
	if want := []int{len(claudeLines[1]) + 1, len(long) + 1, len(claudeLines[4])}; !reflect.DeepEqual(sizes, want) {
		t.Errorf("lines of %v bytes, want %v: the one past maxLine is skipped", sizes, want)
	}
}

func sources() []Source {
	return []Source{
		{Session: "s1", Kind: session.KindClaude, Agent: claudeID},
		{Session: "s2", Kind: session.KindPi, Agent: piID},
		{Session: "new", Kind: session.KindClaude, Agent: "11111111-2222-4333-8444-555555555555"},
		{Session: "shell", Kind: session.KindShell},
	}
}

// TestSearch finds the text in what was said and told by both agents, and in
// nothing else of their transcripts.
func TestSearch(t *testing.T) {
	s, _ := store(t)
	found, err := s.Search(context.Background(), sources(), " settings FILE ", 10)
	if err != nil {
		t.Fatal(err)
	}
	want := []Hit{
		{Session: "s2", Turn: 2, Who: Agent, At: at(2, 2), Text: "Each theme names the settings file's key.", Ranges: [][2]int{{21, 34}}},
		{Session: "s1", Turn: 1, Who: Agent, At: at(0, 3), Text: "The Settings File goes in the config folder.", Ranges: [][2]int{{4, 17}}},
		{Session: "s1", Turn: 0, Who: You, At: at(0, 0), Text: "Plan the settings file. Start with its schema.", Ranges: [][2]int{{9, 22}}},
	}
	if !reflect.DeepEqual(found, Found{Hits: want}) {
		t.Errorf("\n got %+v\nwant %+v", found.Hits, want)
	}
	if found, err := s.Search(context.Background(), sources(), "settings file", 2); err != nil || len(found.Hits) != 2 || !found.More || found.Hits[0].Session != "s2" {
		t.Errorf("at most two: %+v, %v", found, err)
	}
	for q, n := range map[string]int{"": 0, "  ": 0, "file.*folder": 0, "(": 0, "/review": 1, "subagent": 0, "why</b>": 1} {
		if found, err := s.Search(context.Background(), sources(), q, 10); err != nil || len(found.Hits) != n || found.Hits == nil {
			t.Errorf("%q: %d hits, %v; want %d", q, len(found.Hits), err, n)
		}
	}
}

func TestSearchFoldsTheCaseOfEveryScript(t *testing.T) {
	home := t.TempDir()
	write(t, filepath.Join(home, ".claude", "projects", "-p", claudeID+".jsonl"),
		`{"type":"assistant","message":{"content":[{"type":"text","text":"`+strings.Repeat("ш ", 100)+`😀 Датотека"}]}}`)
	found, err := New([]string{"HOME=" + home}).Search(context.Background(), sources()[:1], "датотека", 10)
	if err != nil || len(found.Hits) != 1 {
		t.Fatalf("%+v, %v", found, err)
	}
	h := found.Hits[0]
	if !strings.HasPrefix(h.Text, "…") || len(h.Ranges) != 1 {
		t.Fatalf("%+v", h)
	}
	units := []rune(h.Text) // the one character above U+FFFF counts twice
	if got := string(units[h.Ranges[0][0]-1 : h.Ranges[0][1]-1]); got != "Датотека" {
		t.Errorf("the range marks %q", got)
	}
}

// TestAFaultNamesNoText: what goes wrong is told without a word of the
// transcript.
func TestAFaultNamesNoText(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root reads every file")
	}
	s, home := store(t)
	if err := os.Chmod(filepath.Join(home, ".claude", "projects", "-src-app", claudeID+".jsonl"), 0); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	log.SetOutput(&out)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	found, err := s.Search(context.Background(), sources(), "settings file", 10)
	if err != nil || len(found.Hits) != 1 || found.Hits[0].Session != "s2" {
		t.Errorf("one transcript that cannot be read hides the others: %+v, %v", found, err)
	}
	if got := out.String(); !strings.Contains(got, "session s1") || strings.Contains(strings.ToLower(got), "settings") {
		t.Errorf("the log says %q", got)
	}
}

func TestASearchThatIsCancelledEnds(t *testing.T) {
	s, _ := store(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if found, err := s.Search(ctx, sources(), "settings file", 10); !errors.Is(err, context.Canceled) || len(found.Hits) != 0 {
		t.Errorf("%+v, %v", found, err)
	}
}

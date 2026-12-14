package transcript

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/session"
)

// TestBegan: a conversation is a session's own only where nothing says that it
// could be another one's.
func TestBegan(t *testing.T) {
	const dir = "/src/shop.worktrees/feat-cart_2"
	started := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	ended := started.Add(time.Hour)
	entry := func(after time.Duration, cwd, entrypoint string) string {
		return fmt.Sprintf("{\"type\":\"mode\",\"mode\":\"a kind with no time\"}\nnot JSON\n{\"type\":\"user\",\"timestamp\":%q,\"cwd\":%q,\"entrypoint\":%q}\n{\"type\":\"user\",\"timestamp\":\"2020-01-01T00:00:00Z\",\"cwd\":\"/later\"}\n",
			started.Add(after).Format(time.RFC3339Nano), cwd, entrypoint)
	}
	type file struct {
		id, text string
		written  time.Time // zero for the session's end
	}
	own := file{id: "own", text: entry(3*time.Second, dir, "cli")}
	for _, c := range []struct {
		name  string
		files []file
		kind  session.Kind
		want  string
	}{
		{"its own", []file{own}, session.KindClaude, "own"},
		{"beside others", []file{own,
			{"before", entry(-time.Second, dir, "cli"), time.Time{}},
			{"later", entry(startsWithin, dir, "cli"), time.Time{}},
			{"headless", entry(4*time.Second, dir, "sdk-cli"), time.Time{}},
			{"elsewhere", entry(4*time.Second, "/src/shop.worktrees/feat/cart-2", "cli"), time.Time{}},
			{"goes-on", entry(4*time.Second, dir, "cli"), ended.Add(time.Minute)},
		}, session.KindClaude, "own"},
		{"two that fit", []file{own, {"second", entry(9*time.Second, dir, "cli"), time.Time{}}}, session.KindClaude, ""},
		{"none that fits", []file{{"later", entry(time.Hour/2, dir, "cli"), time.Time{}}}, session.KindClaude, ""},
		{"no entry with a folder", []file{{"odd", "{\"timestamp\":\"2026-12-12T12:00:01Z\"}\n", time.Time{}}}, session.KindClaude, ""},
		{"no file", nil, session.KindClaude, ""},
		{"another agent", []file{own}, session.KindPi, ""},
		{"a shell", []file{own}, session.KindShell, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			config := filepath.Join(t.TempDir(), "a[b]*") // a pattern's signs are only letters here
			folder := filepath.Join(config, "projects", "-src-shop-worktrees-feat-cart-2")
			if err := os.MkdirAll(folder, 0o700); err != nil {
				t.Fatal(err)
			}
			for _, f := range c.files {
				path := filepath.Join(folder, f.id+".jsonl")
				if err := os.WriteFile(path, []byte(f.text), 0o600); err != nil {
					t.Fatal(err)
				}
				written := ended
				if !f.written.IsZero() {
					written = f.written
				}
				if err := os.Chtimes(path, written, written); err != nil {
					t.Fatal(err)
				}
			}
			s := New([]string{"HOME=" + t.TempDir(), "CLAUDE_CONFIG_DIR=" + config})
			if got := s.Began(c.kind, dir, started, ended); got != c.want {
				t.Errorf("got %q, want %q", got, c.want)
			}
		})
	}
}

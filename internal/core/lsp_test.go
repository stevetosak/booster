package core

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/lsp"
)

// testLanguages are an echo server (cat answers each message with itself) and
// one that is not installed.
var testLanguages = []lsp.Language{
	{Name: "echo", LanguageIDs: []string{"plaintext"}, Command: "cat", Markers: []string{"echo.marker"}, Options: map[string]any{"watch": "yes"}},
	{Name: "missing", Command: "no-such-server-anywhere", Markers: []string{"missing.marker"}, Install: "install it"},
}

func dialLSP(ctx context.Context, info Info, project, dir, language string) (*websocket.Conn, *http.Response, error) {
	q := url.Values{"token": {info.Token}, "dir": {dir}, "language": {language}}
	return websocket.Dial(ctx, "ws://"+info.Addr+"/api/projects/"+project+"/lsp?"+q.Encode(),
		&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {testOrigin}}})
}

// TestLanguageServer lists a checkout's languages with their servers' options,
// relays messages to a server and back, and ends the server with the
// connection.
func TestLanguageServer(t *testing.T) {
	gittest.Isolate(t)
	app := gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	if err := os.WriteFile(filepath.Join(app, "echo.marker"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	pool := lsp.NewPool(testLanguages, os.Environ())
	p, _, info := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) { c.Servers = pool })
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}

	code, body := pageCall(t, info, "GET", "/api/projects/app/languages?dir="+url.QueryEscape(app), nil)
	var langs []lsp.Status
	if code != http.StatusOK || json.Unmarshal(body, &langs) != nil || len(langs) != 1 || langs[0].Name != "echo" || !langs[0].Installed || langs[0].LanguageIDs[0] != "plaintext" || langs[0].Options["watch"] != "yes" {
		t.Fatalf("languages: %d %s", code, body)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	conn, _, err := dialLSP(ctx, info, "app", app, "echo")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	msg := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}`
	if err := conn.Write(ctx, websocket.MessageText, []byte(msg)); err != nil {
		t.Fatal(err)
	}
	if typ, got, err := conn.Read(ctx); err != nil || typ != websocket.MessageText || string(got) != msg {
		t.Fatalf("relayed back: %v %q %v", typ, got, err)
	}
	if pool.Running() != 1 {
		t.Fatalf("%d servers run, want 1", pool.Running())
	}
	conn.Close(websocket.StatusNormalClosure, "")
	for pool.Running() != 0 {
		if ctx.Err() != nil {
			t.Fatal("the server outlived its connection")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// TestLanguageServerRefused: a server that is not installed is a close reason
// that names its install command; a language or checkout that is not known is
// refused before the WebSocket.
func TestLanguageServerRefused(t *testing.T) {
	gittest.Isolate(t)
	app := gittest.Repo(t, filepath.Join(gittest.Dir(t), "app"))
	p, _, info := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) { c.Servers = lsp.NewPool(testLanguages, os.Environ()) })
	if _, err := NewClient(p).AddProject(app, ""); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	conn, _, err := dialLSP(ctx, info, "app", app, "missing")
	if err != nil {
		t.Fatal(err)
	}
	_, _, err = conn.Read(ctx)
	var ce websocket.CloseError
	if !errors.As(err, &ce) || ce.Code != statusNoServer || !strings.Contains(ce.Reason, "install it") {
		t.Fatalf("a missing server: %v, want close %d naming the install command", err, statusNoServer)
	}
	for name, c := range map[string]struct {
		dir, language string
		want          int
	}{
		"unknown language": {app, "cobol", http.StatusBadRequest},
		"not a checkout":   {t.TempDir(), "echo", http.StatusNotFound},
	} {
		_, resp, err := dialLSP(ctx, info, "app", c.dir, c.language)
		if err == nil || resp == nil || resp.StatusCode != c.want {
			t.Errorf("%s: %v, %v; want %d", name, resp, err, c.want)
		}
	}
}

// TestFileOutsideTheCheckouts reads a file by its absolute path, as a
// definition in Go's standard library opens, and refuses a relative one.
func TestFileOutsideTheCheckouts(t *testing.T) {
	_, _, info := startCore(t)
	name := filepath.Join(t.TempDir(), "print.go")
	if err := os.WriteFile(name, []byte("package fmt\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	code, body := pageCall(t, info, "GET", "/api/file?path="+url.QueryEscape(name), nil)
	var f files.File
	if code != http.StatusOK || json.Unmarshal(body, &f) != nil || f.Text != "package fmt\n" || f.Version == "" {
		t.Fatalf("read: %d %s", code, body)
	}
	for path, want := range map[string]int{
		"print.go":                      http.StatusBadRequest,
		filepath.Dir(name) + "/../x.go": http.StatusBadRequest,
		filepath.Dir(name) + "/gone.go": http.StatusNotFound,
	} {
		if code, body := pageCall(t, info, "GET", "/api/file?path="+url.QueryEscape(path), nil); code != want {
			t.Errorf("%s: %d %s, want %d", path, code, body, want)
		}
	}
}

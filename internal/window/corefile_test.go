package window

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/core"
)

func get(t *testing.T, h http.Handler, method, path string) *httptest.ResponseRecorder {
	t.Helper()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(method, path, nil))
	return w
}

func TestCoreFileTellsWhereTheCoreListens(t *testing.T) {
	first := core.Info{Addr: "127.0.0.1:1", Token: "old", PID: 1}
	next := core.Info{Addr: "127.0.0.1:2", Token: "new", PID: 2}
	page := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("page")) })
	h := assets(Options{Core: first, Locate: func() (core.Info, error) { return next, nil }}, newFrame(func(frameState) {}), page)

	w := get(t, h, http.MethodGet, "/core.json")
	if w.Code != http.StatusOK || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("GET /core.json: %d, Cache-Control %q", w.Code, w.Header().Get("Cache-Control"))
	}
	var got address
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if want := (address{Base: "http://127.0.0.1:2", Token: "new"}); got != want {
		t.Errorf("core.json: %+v, want %+v", got, want)
	}
	for _, path := range []string{"/", "/index.html", "/assets/x.js"} {
		if w := get(t, h, http.MethodGet, path); w.Body.String() != "page" {
			t.Errorf("GET %s did not reach the page: %q", path, w.Body)
		}
	}
}

func TestCoreFileSaysWhyThereIsNoCore(t *testing.T) {
	h := coreFile(func() (core.Info, error) { return core.Info{}, errors.New("the core did not answer in time") }, core.Info{})
	w := get(t, h, http.MethodGet, "/core.json")
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), "did not answer in time") {
		t.Errorf("GET /core.json: %d %q", w.Code, w.Body)
	}
}

// TestCoreFileLocatesOnceAtATime: a second core would start beside the
// first, which has not answered yet.
func TestCoreFileLocatesOnceAtATime(t *testing.T) {
	var running, most atomic.Int32
	h := coreFile(func() (core.Info, error) {
		n := running.Add(1)
		defer running.Add(-1)
		for m := most.Load(); n > m && !most.CompareAndSwap(m, n); m = most.Load() {
		}
		time.Sleep(5 * time.Millisecond)
		return core.Info{Addr: "127.0.0.1:2", Token: "t"}, nil
	}, core.Info{})
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() { get(t, h, http.MethodGet, "/core.json") })
	}
	wg.Wait()
	if most.Load() != 1 {
		t.Errorf("%d locates ran at once, want 1", most.Load())
	}
}

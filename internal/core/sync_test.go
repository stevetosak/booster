package core

import (
	"context"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/gittest"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/memsync"
	"github.com/stevetosak/booster/internal/session"
)

// blockedKalfa is a stand-in for a kalfa whose sync has a block.
type blockedKalfa struct{ block *kalfa.SyncBlock }

func (k *blockedKalfa) SyncState(context.Context) (kalfa.SyncAnswer, error) {
	answer := kalfa.SyncAnswer{Syncs: true, Sync: kalfa.Sync{State: kalfa.SyncInStep}}
	if k.block != nil {
		answer.State, answer.Block = kalfa.SyncBlocked, k.block
	}
	return answer, nil
}
func (k *blockedKalfa) RunSync(ctx context.Context, _ kalfa.SyncAsk) (kalfa.SyncAnswer, error) {
	return k.SyncState(ctx)
}
func (*blockedKalfa) OtherMachines(context.Context) ([]string, error) {
	return []string{"macbook"}, nil
}

func TestABlockOverTheAPI(t *testing.T) {
	gittest.Isolate(t)
	at := gittest.Dir(t)
	for _, name := range []string{"app", "boats"} {
		repo := gittest.Repo(t, filepath.Join(at, name))
		gittest.Run(t, repo, "remote", "add", "origin", "git@github.com:pier/"+name+".git")
	}
	says := &blockedKalfa{block: &kalfa.SyncBlock{Kind: kalfa.BlockMerge, Reason: "two texts", Since: time.Date(2026, 12, 26, 20, 0, 0, 0, time.UTC), Files: []string{"projects/github.com/pier/boats/tasks/a.md"}}}
	syncs := memsync.New(memsync.Options{Kalfa: says})
	p, _, _ := startCoreAt(t, coreDir(t), func(any, string) {}, func(c *Config) { c.Syncs = syncs })
	c := NewClient(p)
	for _, name := range []string{"app", "boats"} {
		if _, err := c.CreateProject(filepath.Join(at, name), ""); err != nil {
			t.Fatal(err)
		}
	}
	syncs.Now(t.Context(), kalfa.SyncAsk{})

	var view memsync.View
	look := func() *memsync.Block {
		t.Helper()
		view = memsync.View{}
		if code := callAsWindow(t, p, http.MethodGet, "/api/sync", nil, &view); code != http.StatusOK || view.Stand != memsync.On || len(view.Machines) != 1 {
			t.Fatalf("GET /api/sync: %d, %+v", code, view)
		}
		return view.Block
	}
	b := look()
	if !b.Same(kalfa.BlockMerge, says.block.Since) || b.Shown {
		t.Fatalf("the block: %+v", b)
	}
	seen, size := shownRequest{b.Kind, b.Since}, joinRequest{session.Size{Cols: 80, Rows: 24}}
	for path, in := range map[string]any{"/api/sync/shown": seen, "/api/sync/join": size, "/api/kalfa/update": nil} {
		if code := call(t, p, http.MethodPost, path, in, nil); code != http.StatusForbidden {
			t.Errorf("POST %s on the socket, where the agents are: %d, want 403", path, code)
		}
	}
	if code := callAsWindow(t, p, http.MethodPost, "/api/sync/shown", seen, nil); code != http.StatusOK || !look().Shown {
		t.Errorf("a window showed it: %d, %+v", code, view.Block)
	}

	var first, second session.Info
	for _, info := range []*session.Info{&first, &second} {
		if code := callAsWindow(t, p, http.MethodPost, "/api/sync/join", size, info); code != http.StatusOK {
			t.Fatalf("POST /api/sync/join: %d", code)
		}
	}
	if first.Kind != session.KindClaude || filepath.Base(first.Dir) != "boats" || first.ID == "" || second.ID != first.ID {
		t.Errorf("two clicks: %+v in %s, then %s, want one agent in the Project that the text is about", first.ID, first.Dir, second.ID)
	}
	if text := joinPrompt(b); !strings.Contains(text, b.Files[0]) || !strings.Contains(text, "kalfa sync now") {
		t.Errorf("the prompt: %s", text)
	}

	says.block = nil
	syncs.Now(t.Context(), kalfa.SyncAsk{})
	if code := callAsWindow(t, p, http.MethodPost, "/api/sync/join", size, nil); look() != nil || code != http.StatusConflict {
		t.Errorf("with nothing to join: %d, %+v", code, view.Block)
	}
	if code := callAsWindow(t, p, http.MethodPost, "/api/kalfa/update", nil, nil); code != http.StatusUnprocessableEntity {
		t.Errorf("an update of a kalfa that runs from no checkout: %d, want 422", code)
	}
}

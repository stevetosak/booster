package core

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/sorter"
)

// TestSortThemNow: the window asks for a sort, and an agent on the socket does
// not; the feed tells the window how it went.
func TestSortThemNow(t *testing.T) {
	p, _, _ := cardsCore(t)
	info, err := ReadInfo(p)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()

	ask := func(call func(*testing.T, Paths, string, string, any, any) int, want int) {
		t.Helper()
		if code := call(t, p, "POST", "/api/cards/sort", nil, nil); code != want {
			t.Errorf("sort them now: %d, want %d", code, want)
		}
	}
	ask(callAsWindow, http.StatusConflict) // nothing is new
	addCard(t, p, addCardRequest{Project: "app", Text: "which gate?"})
	ask(call, http.StatusForbidden)
	ask(callAsWindow, http.StatusOK)

	conn, _, err := websocket.Dial(ctx, "ws://"+info.Addr+"/api/events?token="+info.Token, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {testOrigin}}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	conn.SetReadLimit(1 << 20)
	for {
		var m struct {
			Type string       `json:"type"`
			Sort sorter.State `json:"sort"`
		}
		if err := wsjson.Read(ctx, conn, &m); err != nil {
			t.Fatalf("the feed tells no failure: %v", err)
		}
		if m.Type == "feed" && m.Sort.Failed != nil {
			if m.Sort.Running || m.Sort.Last != nil || m.Sort.Failed.Why == "" {
				t.Errorf("the feed: %+v", m.Sort)
			}
			break
		}
	}
	var board []cards.Card
	callAsWindow(t, p, "GET", "/api/cards", nil, &board)
	if len(board) != 1 || board[0].Column != cards.Inbox || board[0].Title != "" {
		t.Errorf("the Board: %+v", board)
	}
}

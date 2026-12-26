package core

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/changes"
	"github.com/stevetosak/booster/internal/elsewhere"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/memsync"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/settings"
	"github.com/stevetosak/booster/internal/theme"
)

// The events protocol, over one WebSocket per window. The core sends the feed
// (the Projects and the sessions, whole, at each change), the settings, the
// themes, the memory sync and the work of the other machines (at once and at each
// change) and which session to show. The window says what the Operator looks at and that
// they came to it, and asks for the Projects to be read again.
type (
	feedMessage struct {
		Type string `json:"type"` // "feed"
		feed.View
	}
	settingsMessage struct {
		Type string `json:"type"` // "settings"
		settings.State
	}
	themesMessage struct {
		Type string `json:"type"` // "themes"
		theme.State
	}
	syncMessage struct {
		Type string `json:"type"` // "sync"
		memsync.View
	}
	elsewhereMessage struct {
		Type string `json:"type"` // "elsewhere"
		elsewhere.View
	}
	showMessage struct {
		Type    string `json:"type"` // "show"
		Session string `json:"session"`
	}
	filesMessage struct {
		Type string `json:"type"` // "files"
		files.Changes
	}
	windowMessage struct {
		Type    string `json:"type"`    // "active" (the window got the desktop's focus), "focus", "refresh", "watch" or "changes"
		Session string `json:"session"` // focus: what has the focus, "" for no session
		Again   bool   `json:"again"`   // focus: it had it already, with the connection before this one
		// watch: the checkout of a Project that the code room shows, "" for
		// none, and its folders whose changes the window wants. changes: the
		// checkout whose changes the window shows, "" for none.
		Project string   `json:"project"`
		Dir     string   `json:"dir"`
		Folders []string `json:"folders"`
	}
)

// refreshEvery is how old the Projects of an open window may be: an agent
// makes worktrees and changes branches on its own.
const refreshEvery = 30 * time.Second

// openLimit is how long a window that the Operator's click opens may take until
// its page asks for events.
const openLimit = time.Minute

// windows are the windows that listen for events.
type windows struct {
	mu   sync.Mutex
	open map[*window]struct{}
	// next is the session for the first window that opens until nextUntil.
	next      string
	nextUntil time.Time
}

type window struct {
	show chan string
}

func (ws *windows) add() *window {
	w := &window{show: make(chan string, 1)}
	ws.mu.Lock()
	defer ws.mu.Unlock()
	if ws.open == nil {
		ws.open = map[*window]struct{}{}
	}
	ws.open[w] = struct{}{}
	if ws.next != "" && time.Now().Before(ws.nextUntil) {
		w.show <- ws.next
	}
	ws.next = ""
	return w
}

func (ws *windows) remove(w *window) {
	ws.mu.Lock()
	defer ws.mu.Unlock()
	delete(ws.open, w)
}

// HasWindow says that a window listens for events.
func (s *Server) HasWindow() bool {
	s.windows.mu.Lock()
	defer s.windows.mu.Unlock()
	return len(s.windows.open) > 0
}

func (ws *windows) showAll(session string) {
	ws.mu.Lock()
	defer ws.mu.Unlock()
	ws.tell(session)
}

// showOrNext has the session shown in each open window; with none open, in the
// first that opens.
func (ws *windows) showOrNext(session string) {
	ws.mu.Lock()
	defer ws.mu.Unlock()
	if len(ws.open) == 0 {
		ws.next, ws.nextUntil = session, time.Now().Add(openLimit)
		return
	}
	ws.tell(session)
}

// tell has each open window show a session. The lock is held.
func (ws *windows) tell(session string) {
	for w := range ws.open {
		select { // only the last one asked for counts
		case <-w.show:
		default:
		}
		w.show <- session
	}
}

// Show makes each open window show a session. With no window open, the one that
// the system opens now shows it.
func (s *Server) Show(session string) { s.windows.showOrNext(session) }

// handleShow makes each open window show a session.
func (s *Server) handleShow(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !slices.ContainsFunc(s.backend.List(), func(i session.Info) bool { return i.ID == id }) {
		s.reply(w, fmt.Errorf("%w: %q", session.ErrNoSession, id), nil)
		return
	}
	s.windows.showAll(id)
	s.reply(w, nil, nil)
}

func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	if s.isStopping() {
		http.Error(w, "the core stops", http.StatusServiceUnavailable)
		return
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true}) // the guard checked the Origin
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	win := s.windows.add()
	defer s.windows.remove(win)
	views, stop := s.feed.Subscribe()
	defer stop()
	states, stopSettings := s.settings.Subscribe()
	defer stopSettings()
	themes, stopThemes := s.themes.Subscribe()
	defer stopThemes()
	syncs, stopSyncs := s.syncs.Subscribe()
	defer stopSyncs()
	works, stopWorks := s.elsewhere.Subscribe()
	defer stopWorks()
	var changed <-chan struct{} // none without a watch
	watch, err := files.NewWatch()
	if err != nil {
		log.Printf("a window gets no file changes: %v", err)
	} else {
		defer watch.Close()
		changed = watch.Ready()
	}
	shown := s.changes.View()
	defer shown.Close()
	reader := make(chan struct{})
	go func() {
		defer close(reader)
		defer cancel()
		s.readWindow(ctx, conn, win, watch, shown)
	}()
	// The window looks at nothing once it is gone, and not before its last
	// message was read.
	defer func() {
		conn.CloseNow()
		<-reader
		s.focus(win, "")
	}()

	s.feed.Refresh()
	refresh := time.NewTicker(refreshEvery)
	defer refresh.Stop()
	for {
		var msg any
		select {
		case <-ctx.Done():
			return
		case <-s.stopping:
			return
		case <-refresh.C:
			s.feed.Refresh()
			continue
		case v := <-views:
			if s.isStopping() { // select takes any case that is ready
				return
			}
			msg = feedMessage{"feed", v}
		case st := <-states:
			msg = settingsMessage{"settings", st}
		case st := <-themes:
			msg = themesMessage{"themes", st}
		case v := <-syncs:
			msg = syncMessage{"sync", v}
		case v := <-works:
			msg = elsewhereMessage{"elsewhere", v}
		case id := <-win.show:
			msg = showMessage{"show", id}
		case <-changed:
			c := watch.Take()
			s.changes.Refresh(c.Dir)
			msg = filesMessage{"files", c}
		case <-shown.Ready():
			c, ok := shown.Take()
			if !ok {
				continue
			}
			msg = changesMessage{"changes", c}
		}
		b, err := json.Marshal(msg)
		if err != nil || conn.Write(ctx, websocket.MessageText, b) != nil {
			return
		}
	}
}

func (s *Server) isStopping() bool {
	select {
	case <-s.stopping:
		return true
	default:
		return false
	}
}

func (s *Server) readWindow(ctx context.Context, conn *websocket.Conn, win *window, watch *files.Watch, shown *changes.View) {
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		var m windowMessage
		if json.Unmarshal(data, &m) != nil {
			continue
		}
		switch m.Type {
		case "focus":
			s.looks(win, m.Session, m.Again)
			if m.Session != "" {
				if err := s.recent.Session(m.Session); err != nil {
					log.Printf("recent: %v", err)
				}
			}
		case "active":
			s.syncs.Say(memsync.Focus)
		case "refresh":
			s.feed.Refresh()
		case "watch":
			if watch == nil {
				continue
			}
			c, err := s.checkoutOf(m.Project, m.Dir)
			if err != nil && m.Dir != "" {
				log.Printf("a window watches no files: %v", err)
			}
			watch.Set(c, m.Folders) // no checkout: no folders
		case "changes":
			c, err := s.checkoutOf(m.Project, m.Dir)
			if err != nil && m.Dir != "" {
				log.Printf("a window shows no changes: %v", err)
			}
			shown.Show(string(c)) // no checkout: none
		}
	}
}

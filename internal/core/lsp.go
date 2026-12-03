package core

import (
	"context"
	"errors"
	"io"
	"log"
	"net/http"

	"github.com/coder/websocket"

	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/lsp"
)

// The code room's language servers. The page connects a WebSocket per
// checkout and language; the core starts the server in the checkout at the
// connection and ends it when the connection closes. Each text message is one
// JSON-RPC message either way.

// The close codes of the language server WebSocket; the reason says more.
const (
	statusNoServer    websocket.StatusCode = 4000 // the server did not start
	statusServerEnded websocket.StatusCode = 4001 // the server ended by itself
)

// maxReason is the most bytes of a WebSocket close reason.
const maxReason = 123

func (s *Server) lspRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/projects/{name}/languages", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.checkout(r)
		if err != nil {
			s.replyFiles(w, err, nil)
			return
		}
		langs, err := s.servers.Languages(string(c))
		if langs == nil {
			langs = []lsp.Status{}
		}
		s.replyFiles(w, err, langs)
	})
	mux.HandleFunc("GET /api/projects/{name}/lsp", s.handleLSP)
	// A file outside the checkouts, which the code room shows read-only.
	mux.HandleFunc("GET /api/file", func(w http.ResponseWriter, r *http.Request) {
		f, err := files.ReadAbsolute(r.URL.Query().Get("path"))
		s.replyFiles(w, err, f)
	})
}

func (s *Server) handleLSP(w http.ResponseWriter, r *http.Request) {
	c, err := s.checkout(r)
	if err != nil {
		s.replyFiles(w, err, nil)
		return
	}
	lang, err := s.servers.Find(r.URL.Query().Get("language"))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	// The guard checked the Origin over TCP; the Unix socket has none.
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	// The page cannot read an HTTP answer to a WebSocket, so a server that
	// does not start is a close reason.
	proc, err := s.servers.Start(lang, string(c))
	if err != nil {
		log.Printf("lsp %s %s: %v", lang.Name, c, err)
		conn.Close(statusNoServer, cut(err.Error(), maxReason))
		return
	}
	defer proc.Close()
	conn.SetReadLimit(lsp.MaxMessage)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	// A closed connection ends the server, which ends the read below.
	go func() {
		<-ctx.Done()
		proc.Close()
	}()
	go func() {
		defer cancel()
		for {
			typ, data, err := conn.Read(ctx)
			if err != nil {
				return
			}
			if typ == websocket.MessageText && proc.Write(data) != nil {
				return
			}
		}
	}()
	for {
		body, err := proc.Read()
		if err != nil {
			if ctx.Err() == nil {
				reason := "the server ended"
				if !errors.Is(err, io.EOF) {
					reason = err.Error()
				}
				conn.Close(statusServerEnded, cut(reason, maxReason))
			}
			return
		}
		if conn.Write(ctx, websocket.MessageText, body) != nil {
			return
		}
	}
}

// cut shortens s to at most n bytes, on a rune's start.
func cut(s string, n int) string {
	if len(s) <= n {
		return s
	}
	for n > 0 && s[n]&0xC0 == 0x80 {
		n--
	}
	return s[:n]
}

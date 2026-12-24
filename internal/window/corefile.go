package window

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"

	"github.com/stevetosak/booster/internal/core"
)

// address is where the page reaches the core, as the page's Core takes it.
type address struct {
	Base  string `json:"base"`
	Token string `json:"token"`
}

func addressOf(info core.Info) address {
	return address{Base: "http://" + info.Addr, Token: info.Token}
}

// coreFile serves core.json to a page that lost its core: where the core
// listens now. locate may start a core, so one request runs at a time, and
// the others then find the core it started.
func coreFile(locate func() (core.Info, error), first core.Info) http.Handler {
	var mu sync.Mutex
	last := first
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		info, err := locate()
		if err == nil && info != last {
			log.Printf("the page follows core %d at %s", info.PID, info.Addr)
			last = info
		}
		mu.Unlock()
		w.Header().Set("Cache-Control", "no-store")
		if err != nil {
			http.Error(w, err.Error(), http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(addressOf(info))
	})
}

// assets serves the page, and beside it core.json and what the page needs to
// draw the window's frame.
func assets(opts Options, f *frame, page http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /core.json", coreFile(opts.Locate, opts.Core))
	mux.HandleFunc("GET /frame.json", f.serveState)
	mux.HandleFunc("GET /glass.png", f.serveGlass)
	mux.Handle("/", page)
	return mux
}

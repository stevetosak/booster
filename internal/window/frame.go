package window

import (
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"image/color"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/glass"
)

// frameEvent tells the page that something of the frame changed; its data is a
// frameState. The page asks for the first one at /frame.json.
const frameEvent = "booster:frame"

// framePace is the least time between two frameEvents: a window that moves
// changes with each refresh of the screen, and the page draws no faster.
const framePace = 8 * time.Millisecond

// frameState is what the page draws of the window's frame where booster draws
// it itself (Own), and what its glass is made from.
type frameState struct {
	// N counts the changes: of two states, the page keeps the newer one.
	N int `json:"n"`
	// Own is false where the system draws the frame. Nothing else counts then.
	Own bool `json:"own"`
	// Round says that the page rounds its corners: the window has room round it,
	// and what lies behind shows through them.
	Round     bool `json:"round"`
	Maximized bool `json:"maximized"`
	// At is where the page begins on the desktop, in px; nil where the system tells no window.
	At *point `json:"at,omitempty"`
	// Picture is the glass; nil until there is one.
	Picture *picture `json:"picture,omitempty"`
	// Plain is the desktop's own colour, for what no picture covers.
	Plain *plain `json:"plain,omitempty"`
	// Left and Right are the window's buttons at each end: "minimize", "maximize" and "close".
	Left  []string `json:"left,omitempty"`
	Right []string `json:"right,omitempty"`
	// DoubleClick is what a double click on the frame does: "maximize", "minimize" or "none".
	DoubleClick string `json:"doubleClick,omitempty"`
}

type point struct {
	X int `json:"x"`
	Y int `json:"y"`
}

type box struct {
	X      int `json:"x"`
	Y      int `json:"y"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

// picture is what lies behind the window as glass: the paths of its px for each
// ground a theme can have, how many px a row has, and the part of the desktop
// that they show.
type picture struct {
	Dark    string `json:"dark"`
	Light   string `json:"light"`
	Columns int    `json:"columns"`
	box
}

type plain struct {
	Dark  string `json:"dark"`
	Light string `json:"light"`
}

// frame holds the state of the window's frame for the page, and the glass that
// the page draws on it.
type frame struct {
	emit func(frameState)

	mu      sync.Mutex
	state   frameState
	glass   *glass.Glass // of state.Picture
	count   int          // the pictures so far: each has paths of its own
	changed chan struct{}
}

// newFrame makes the frame of a window. emit gives a state to the page.
func newFrame(emit func(frameState)) *frame {
	f := &frame{emit: emit, changed: make(chan struct{}, 1)}
	go f.send()
	return f
}

// change edits the state and has the page told.
func (f *frame) change(edit func(*frameState)) {
	f.mu.Lock()
	edit(&f.state)
	f.state.N++
	f.mu.Unlock()
	select {
	case f.changed <- struct{}{}:
	default: // the one that waits takes this change too
	}
}

// show takes a new piece of glass, which shows a part of the desktop.
func (f *frame) show(g *glass.Glass, of box) {
	f.change(func(s *frameState) {
		f.glass = g
		f.count++
		at := fmt.Sprintf("/glass/%d/", f.count)
		s.Picture = &picture{Dark: at + "dark", Light: at + "light", Columns: g.Columns(), box: of}
	})
}

// send gives each change to the page, the newest state at each time.
func (f *frame) send() {
	for range f.changed {
		f.mu.Lock()
		s := f.state
		f.mu.Unlock()
		f.emit(s)
		time.Sleep(framePace)
	}
}

// serveState is /frame.json: the state as it is now.
func (f *frame) serveState(w http.ResponseWriter, _ *http.Request) {
	f.mu.Lock()
	s := f.state
	f.mu.Unlock()
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(s)
}

// serveGlass serves the px of the picture that shows, on the ground that the
// path ends with. An older path gives the newest one too: the page asks for
// that one next. Only here a ground is made, so none is for a page that nobody sees.
func (f *frame) serveGlass(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	made := f.glass
	f.mu.Unlock()
	on := map[string]*glass.Ground{"dark": glass.Dark, "light": glass.Light}[path.Base(r.URL.Path)]
	if made == nil || on == nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/octet-stream")
	_, _ = w.Write(made.On(on))
}

// buttonsOf reads GNOME's button-layout: "close,minimize:maximize" has two
// buttons at the left end and one at the right. booster has no button for the
// other names, such as the app's icon and menu.
func buttonsOf(layout string) (left, right []string) {
	known := func(side string) (out []string) {
		for name := range strings.SplitSeq(side, ",") {
			if name = strings.TrimSpace(name); slices.Contains([]string{"minimize", "maximize", "close"}, name) {
				out = append(out, name)
			}
		}
		return out
	}
	l, r, _ := strings.Cut(layout, ":")
	return known(l), known(r)
}

// doubleClickOf reads GNOME's action-double-click-titlebar. Its other actions
// are the window manager's own, and there the window stays as it is.
func doubleClickOf(action string) string {
	switch action {
	case "toggle-maximize", "":
		return "maximize"
	case "minimize":
		return "minimize"
	default:
		return "none"
	}
}

// fitOf reads GNOME's picture-options.
func fitOf(options string) glass.Fit {
	return map[string]glass.Fit{"zoom": glass.Cover, "scaled": glass.Contain, "stretched": glass.Stretch, "centered": glass.Center, "wallpaper": glass.Tile, "spanned": glass.Span}[options]
}

// pictureFile is the file of a desktop's picture-uri. A slideshow, which is an
// XML file, stands for its first picture.
func pictureFile(uri string) (string, error) {
	u, err := url.Parse(uri)
	if err != nil {
		return "", err
	}
	if u.Scheme != "file" && u.Scheme != "" || u.Path == "" {
		return "", fmt.Errorf("%q is no file", uri)
	}
	if !strings.HasSuffix(u.Path, ".xml") {
		return u.Path, nil
	}
	f, err := os.Open(u.Path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	return firstSlide(f)
}

// firstSlide is the first picture that a slideshow names, in a <file> or in a
// <size> of one.
func firstSlide(r io.Reader) (string, error) {
	d := xml.NewDecoder(r)
	inFile := false
	for {
		token, err := d.Token()
		if errors.Is(err, io.EOF) {
			return "", errors.New("the slideshow names no picture")
		}
		if err != nil {
			return "", err
		}
		switch t := token.(type) {
		case xml.StartElement:
			inFile = inFile || t.Name.Local == "file"
		case xml.EndElement:
			inFile = inFile && t.Name.Local != "file"
		case xml.CharData:
			if path := strings.TrimSpace(string(t)); inFile && path != "" {
				return path, nil
			}
		}
	}
}

// colourOf reads GNOME's primary-color: "#rrggbb", or "#rrrrggggbbbb" from
// older versions. What it cannot read is black.
func colourOf(s string) color.Color {
	digits, ok := strings.CutPrefix(s, "#")
	if !ok || len(digits) != 6 && len(digits) != 12 {
		return color.Black
	}
	long := len(digits) / 3
	var part [3]uint8
	for i := range part {
		v, err := strconv.ParseUint(digits[i*long:i*long+2], 16, 8) // the first two digits of a part
		if err != nil {
			return color.Black
		}
		part[i] = uint8(v)
	}
	return color.RGBA{part[0], part[1], part[2], 255}
}

func hex(c color.RGBA) string { return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B) }

package window

import (
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"math"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/glass"
)

const (
	// paneStep is the time from one picture of a change to the next.
	paneStep = 16 * time.Millisecond
	// melts is how fast the glass goes on to a new light behind it: after this
	// time a third of the way is left. Another theme takes as long as the page's
	// own lights take (frontend/src/theme/tokens.css).
	melts      = 70 * time.Millisecond
	themeMelts = 250 * time.Millisecond
	paneNearby = 0.6 // of 255: from here on it is there
)

// toneEvent is the page's word on the glass, which follows its theme, the Agent
// on the screen and a setting; its data is a pageTone.
const toneEvent = "booster:tone"

type pageTone struct {
	// Light is a theme with dark words on bright glass.
	Light bool `json:"light"`
	// Tint is the glass' own colour, "#rrggbb" or "#rrggbbaa"; its alpha is its strength.
	Tint string `json:"tint"`
	// Through is how much of what lies behind shows through, from 0 to 1.
	Through float64 `json:"through"`
}

// toneOf reads the data of a toneEvent: the tone, and how much shows through.
func toneOf(data any) (*glass.Tone, float64, error) {
	b, err := json.Marshal(data)
	if err != nil {
		return nil, 0, err
	}
	t := pageTone{Through: glass.Standard}
	if err := json.Unmarshal(b, &t); err != nil {
		return nil, 0, err
	}
	tint := color.NRGBA{A: 255}
	form, parts := "#%02x%02x%02x", []any{&tint.R, &tint.G, &tint.B}
	if len(t.Tint) == len("#rrggbbaa") {
		form, parts = form+"%02x", append(parts, &tint.A)
	}
	if _, err := fmt.Sscanf(t.Tint, form, parts...); err != nil {
		return nil, 0, fmt.Errorf("the tint %q: %w", t.Tint, err)
	}
	return glass.NewTone(t.Light, tint, t.Through), t.Through, nil
}

// pane is the glass of the window, which is drawn below the page. Once the
// window shows, a change comes in over some pictures, so nothing on it jumps.
type pane struct {
	// draw takes red, green and blue of each px as 0xRRGGBB, how many px a row
	// has, and the part of the desktop.
	draw func(px []uint32, columns int, at box)

	news chan struct{}
	mu   sync.Mutex
	next light
}

// light is what the pane shows: a piece of glass, the part of the desktop it
// is of, and the tone of the theme.
type light struct {
	glass *glass.Glass
	at    box
	tone  *glass.Tone
	// seen says that the window shows.
	seen bool
}

// newPane makes a pane of dark glass, which the page gives its tone.
func newPane(draw func(px []uint32, columns int, at box)) *pane {
	return &pane{draw: draw, news: make(chan struct{}, 1), next: light{tone: glass.NewTone(false, color.NRGBA{}, glass.Standard)}}
}

// show takes a new piece of glass, which is of a part of the desktop.
func (p *pane) show(g *glass.Glass, of box) { p.change(func(l *light) { l.glass, l.at = g, of }) }

// in takes a new tone.
func (p *pane) in(tone *glass.Tone) { p.change(func(l *light) { l.tone = tone }) }

// shows tells that the window shows from now on.
func (p *pane) shows() { p.change(func(l *light) { l.seen = true }) }

func (p *pane) change(edit func(*light)) {
	p.mu.Lock()
	edit(&p.next)
	p.mu.Unlock()
	select {
	case p.news <- struct{}{}:
	default: // the one that waits takes this change too
	}
}

// underCard makes a piece of this glass fit to lie below a card of the page; nil stays nil.
func (p *pane) underCard(piece *image.RGBA) *image.RGBA {
	if piece != nil {
		p.mu.Lock()
		tone := p.next.tone
		p.mu.Unlock()
		tone.UnderCard(piece)
	}
	return piece
}

// run draws the glass until ctx ends. It does nothing while nothing changes.
func (p *pane) run(ctx context.Context) {
	var now light
	var px, goal []float32
	steps := time.NewTicker(paneStep)
	defer steps.Stop()
	steps.Stop()
	speed := melts
	for {
		select {
		case <-ctx.Done():
			return
		case <-p.news:
			p.mu.Lock()
			next := p.next
			p.mu.Unlock()
			if next.glass == nil {
				continue
			}
			goal = next.glass.In(next.tone)
			if !now.seen || next.at != now.at { // nobody saw the last one, or it was of another desktop
				px = goal
			} else if !next.tone.OneTheme(now.tone) {
				speed = themeMelts
			}
			now = next
			steps.Reset(paneStep)
		case <-steps.C:
		}
		if there := goOn(px, goal, 1-float32(math.Exp(-float64(paneStep)/float64(speed)))); there {
			px, speed = goal, melts
			steps.Stop()
		}
		p.draw(packed(px), now.glass.Columns(), now.at)
	}
}

// goOn takes px a part of the way to the goal, and says whether they are there.
func goOn(px, goal []float32, part float32) bool {
	most := float32(0)
	for i, to := range goal {
		way := to - px[i]
		px[i] += part * way
		most = max(most, way, -way)
	}
	return most*(1-part) < paneNearby
}

// packed gives px as GTK's cairo takes them: 0xRRGGBB.
func packed(px []float32) []uint32 {
	out := make([]uint32, len(px)/3)
	for i := range out {
		c := px[3*i:][:3]
		out[i] = uint32(c[0]+0.5)<<16 | uint32(c[1]+0.5)<<8 | uint32(c[2]+0.5)
	}
	return out
}

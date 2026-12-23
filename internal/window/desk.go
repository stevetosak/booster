package window

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/color"
	"log"
	"math/bits"
	"slices"
	"time"

	"github.com/stevetosak/booster/internal/glass"
)

const (
	// settle is how long the desk waits after a change of the desktop's
	// settings: GNOME writes a new picture as several of them.
	settle = 150 * time.Millisecond
	// slowestLook is the most time between two looks at what lies behind while
	// it changes, and lookRest how long nothing changes before the next change
	// counts as a new one.
	slowestLook = 500 * time.Millisecond
	lookRest    = time.Second
)

// desktop is how the desktop looks, and how it wants its windows. Its places
// are in px of the page.
type desktop struct {
	monitors []box
	// density is how many px of the screen a px of the page has, each way.
	density int
	paper   wallpaper
	colour  color.Color
	// buttons and doubleClick are GNOME's settings of a title bar.
	buttons, doubleClick string
}

// wallpaper is what GNOME draws on the desktop.
type wallpaper struct{ uri, options string }

// place is where the window stands.
type place struct {
	page box
	// filled says that the window fills its screen, or its part of one.
	filled bool
}

// others sees the windows below this one (internal/behind), as a picture that
// is halved some times; nil while nobody sees the page.
type others interface {
	Take(page, near, area image.Rectangle, halvings int) (*image.RGBA, error)
	Moved() <-chan struct{}
	Drawn() <-chan struct{}
}

// unseen is where the system shows a window nothing of the others.
type unseen struct{}

func (unseen) Moved() <-chan struct{} { return nil }
func (unseen) Drawn() <-chan struct{} { return nil }
func (unseen) Take(_, _, _ image.Rectangle, _ int) (*image.RGBA, error) {
	return new(image.RGBA), nil
}

// desk keeps the pane like what lies behind the window: the desktop's picture
// and the windows on it. Of a window that fills its screen nobody sees what
// lies behind. Its glass has the light of the picture alone, so it is the same
// each time and costs nothing.
type desk struct {
	frame *frame
	pane  *pane
	// ask reads how the desktop looks, and picture a file with its true size.
	ask     func() desktop
	picture func(path string) (image.Image, image.Point, error)

	restyled chan struct{}
	stood    chan place
	softened chan int
	asked    int // the last one that softened got

	now    desktop
	ground *image.RGBA // the desktop with no window on it, small
	place  place
	clear  int    // how soft the glass of a window is that does not fill its screen
	seen   []byte // what the glass that shows was made from
	soft   int    // how soft it is
	shown  *glass.Glass
	fault  string // the last one, which is told once
}

func newDesk(f *frame, p *pane, ask func() desktop, picture func(string) (image.Image, image.Point, error)) *desk {
	return &desk{frame: f, pane: p, ask: ask, picture: picture, restyled: make(chan struct{}, 1), stood: make(chan place, 1), softened: make(chan int, 1), asked: glass.Clear, clear: glass.Clear}
}

// restyle tells that the desktop has other settings or monitors.
func (d *desk) restyle() {
	select {
	case d.restyled <- struct{}{}:
	default: // the one that waits stands for this too
	}
}

// stands tells where the window stands now. Only one goroutine may call it.
func (d *desk) stands(at place) { renew(d.stood, at) }

// softens tells how soft the glass is to be (glass.Softness). Only one goroutine may call it.
func (d *desk) softens(soft int) {
	if soft != d.asked {
		d.asked = soft
		renew(d.softened, soft)
	}
}

// renew puts a value in a channel of one, in place of an older one that nobody took.
func renew[T any](c chan T, v T) {
	select {
	case <-c:
	default:
	}
	c <- v
}

// follow keeps the glass like what lies behind until ctx ends. It does nothing
// while nothing changes there.
func (d *desk) follow(ctx context.Context, windows others) {
	d.place = <-d.stood
	d.read()
	looks := 0 // one after the other, with no rest between them
	for {
		looked, soft := time.Now(), d.softness()
		d.look(windows)
		looks++
		moved, drawn := windows.Moved(), windows.Drawn()
		if soft == glass.Calm {
			moved, drawn = nil, nil
		}
		restyled := false
		select {
		case <-ctx.Done():
			return
		case <-d.restyled:
			restyled = true
		case d.place = <-d.stood:
		case d.clear = <-d.softened:
		case <-moved:
		case <-drawn:
		}
		if time.Since(looked) > lookRest {
			looks = 0
		}
		// Another softness is the work of the Operator's hand, which waits for no pace.
		for pace := time.After(time.Until(looked.Add(paceOf(looks)))); pace != nil && d.softness() == soft; {
			select {
			case <-pace:
				pace = nil
			case d.place = <-d.stood:
			case d.clear = <-d.softened:
			}
		}
		if restyled {
			time.Sleep(settle)
			d.read()
		}
	}
}

// paceOf is how long after a look the next one may come. A change after some
// rest shows at once; what never stops, such as a film behind the window, shows
// less and less often, since each new piece of glass has the window drawn again.
func paceOf(looks int) time.Duration {
	return min(slowestLook, time.Duration(looks)*60*time.Millisecond)
}

// read asks the desktop how it looks, and tells the page.
func (d *desk) read() {
	select {
	case <-d.restyled: // this reads it
	default:
	}
	before := d.now
	d.now = d.ask()
	d.frame.change(func(s *frameState) {
		s.Left, s.Right = buttonsOf(d.now.buttons)
		s.DoubleClick = doubleClickOf(d.now.doubleClick)
	})
	if d.ground != nil && d.now.looksLike(before) {
		return
	}
	paper := glass.Paper{Colour: d.now.colour}
	if err := d.hang(&paper); err != nil {
		log.Printf("the glass has no picture of the desktop: %v", err)
	}
	monitors := make([]image.Rectangle, len(d.now.monitors))
	for i, m := range d.now.monitors {
		monitors[i] = d.screen(m)
	}
	d.ground = paper.Lay(monitors, 1<<d.halvings())
}

// looksLike says whether two desktops show the same ground.
func (a desktop) looksLike(b desktop) bool {
	return a.paper == b.paper && a.colour == b.colour && a.density == b.density && slices.Equal(a.monitors, b.monitors)
}

// hang puts the desktop's picture on the paper, where it has one.
func (d *desk) hang(paper *glass.Paper) error {
	fit := fitOf(d.now.paper.options)
	if fit == glass.None || d.now.paper.uri == "" {
		return nil
	}
	path, err := pictureFile(d.now.paper.uri)
	if err != nil {
		return err
	}
	img, size, err := d.picture(path)
	if err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	paper.Picture, paper.Size, paper.Fit = img, size, fit
	return nil
}

// halvings is how often the screen is halved for the glass: a px of it stands
// for about 8 by 8 px of the page, however dense the screen is.
func (d *desk) halvings() int { return 2 + bits.Len(uint(d.now.density)) }

// screen gives a place in px of the screen.
func (d *desk) screen(b box) image.Rectangle {
	r := image.Rect(b.X, b.Y, b.X+b.Width, b.Y+b.Height)
	return image.Rectangle{Min: r.Min.Mul(d.now.density), Max: r.Max.Mul(d.now.density)}
}

// softness is how soft the glass is as the window stands. Calm glass has the
// light of the desktop's picture alone.
func (d *desk) softness() int {
	if d.place.filled {
		return glass.Calm
	}
	return d.clear
}

// look makes the glass anew when what lies behind looks different.
func (d *desk) look(windows others) {
	small := 1 << d.halvings()
	area := image.Rectangle{Min: d.ground.Rect.Min.Mul(small), Max: d.ground.Rect.Max.Mul(small)}
	all, soft := &image.RGBA{Pix: slices.Clone(d.ground.Pix), Stride: d.ground.Stride, Rect: d.ground.Rect}, d.softness()
	if soft != glass.Calm {
		page := d.screen(d.place.page)
		taken, err := windows.Take(page, page.Inset(-glass.Reach*small), area, d.halvings())
		if err != nil {
			d.tell(err)
			taken = new(image.RGBA)
		}
		if taken == nil {
			return
		}
		glass.Stand(all, taken)
	}
	if soft == d.soft && bytes.Equal(all.Pix, d.seen) {
		return
	}
	made := glass.Of(all, soft)
	if soft == d.soft && made.Like(d.shown) {
		return
	}
	d.seen, d.soft, d.shown = all.Pix, soft, made
	at, size := area.Min.Div(d.now.density), area.Size().Div(d.now.density)
	d.pane.show(made, box{X: at.X, Y: at.Y, Width: size.X, Height: size.Y})
}

// tell logs a fault of the view once, however often it comes.
func (d *desk) tell(err error) {
	if err.Error() != d.fault {
		log.Printf("the glass shows the desktop without its windows: %v", err)
	}
	d.fault = err.Error()
}

package window

import (
	"context"
	"errors"
	"image"
	"image/color"
	"reflect"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stevetosak/booster/internal/glass"
)

var (
	white = color.RGBA{255, 255, 255, 255}
	black = color.RGBA{0, 0, 0, 255}
)

func filled(at image.Rectangle, c color.RGBA) *image.RGBA {
	img := image.NewRGBA(at)
	for i := range len(img.Pix) / 4 {
		copy(img.Pix[4*i:], []byte{c.R, c.G, c.B, c.A})
	}
	return img
}

// aDesk is a desktop of one black monitor and one window behind booster's own.
type aDesk struct {
	*desk
	looks        atomic.Int32
	behind       *image.RGBA
	fault        error
	near, area   image.Rectangle
	halvings     int
	moved, drawn chan struct{}
	now          desktop
}

func newADesk(t *testing.T) *aDesk {
	d := &aDesk{behind: filled(image.Rect(0, 0, 100, 50), white), moved: make(chan struct{}, 1), drawn: make(chan struct{}, 1)}
	d.now = desktop{monitors: []box{{Width: 800, Height: 400}}, density: 1, colour: black}
	d.desk = newDesk(newFrame(func(frameState) {}), newPane(nil), func() desktop { return d.now }, nil)
	t.Cleanup(func() { close(d.frame.changed) })
	return d
}

func (d *aDesk) Moved() <-chan struct{} { return d.moved }
func (d *aDesk) Drawn() <-chan struct{} { return d.drawn }
func (d *aDesk) Take(_, near, area image.Rectangle, halvings int) (*image.RGBA, error) {
	d.looks.Add(1)
	d.near, d.area, d.halvings = near, area, halvings
	return d.behind, d.fault
}

// shows is how bright the glass is in its middle, from 0 to 255, and which piece it is.
func (d *aDesk) shows() (light float32, piece *glass.Glass) {
	piece = d.pane.next.glass
	if piece == nil {
		return -1, nil
	}
	px := piece.In(glass.NewTone(false, color.NRGBA{}, glass.Standard))
	return px[len(px)/2/3*3], piece
}

func TestTheGlassShowsTheWindowsBehind(t *testing.T) {
	d := newADesk(t)
	d.place = place{page: box{X: 100, Y: 40, Width: 400, Height: 200}}
	d.read()
	d.look(d)
	bright, first := d.shows()
	if first == nil || first.Columns() != 100 || d.pane.next.at != (box{Width: 800, Height: 400}) {
		t.Fatalf("the glass is %+v", d.pane.next)
	}
	if want := image.Rect(100, 40, 500, 240).Inset(-8 * glass.Reach); d.near != want || d.area != image.Rect(0, 0, 800, 400) || d.halvings != 3 {
		t.Errorf("it looked near %v in %v, halved %d times; want near %v", d.near, d.area, d.halvings, want)
	}
	d.look(d)
	if _, again := d.shows(); again != first {
		t.Error("the same things behind made another piece of glass")
	}
	d.behind = new(image.RGBA) // the window went
	d.look(d)
	if dark, piece := d.shows(); dark >= bright || piece == first {
		t.Errorf("with no window behind the glass is %v, with a white one %v", dark, bright)
	}
}

func TestADenseScreenHasTheSameGlass(t *testing.T) {
	d := newADesk(t)
	d.now.density = 2
	d.place = place{page: box{X: 100, Y: 40, Width: 400, Height: 200}}
	d.read()
	d.look(d)
	if d.halvings != 4 || d.area != image.Rect(0, 0, 1600, 800) || d.near != image.Rect(200, 80, 1000, 480).Inset(-16*glass.Reach) {
		t.Errorf("it looked near %v in %v, halved %d times", d.near, d.area, d.halvings)
	}
	if l := d.pane.next; l.glass.Columns() != 100 || l.at != (box{Width: 800, Height: 400}) {
		t.Errorf("the glass is %+v", l)
	}
}

func TestAWindowThatFillsItsScreenShowsTheDesktopAlone(t *testing.T) {
	d := newADesk(t)
	d.place.filled = true
	d.read()
	d.look(d)
	if light, _ := d.shows(); light > 40 || d.looks.Load() != 0 {
		t.Errorf("the glass is %v after %d looks behind", light, d.looks.Load())
	}
}

// At 0 nothing shows through the glass, so nothing behind it is taken.
func TestASolidWindowLooksAtNothing(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d := newADesk(t)
		ctx, end := context.WithCancel(t.Context())
		d.stands(place{page: box{Width: 400, Height: 200}})
		go d.follow(ctx, d)
		for _, c := range []struct{ soft, looks int }{{glass.Clear, 1}, {3, 2}, {3, 2}, {glass.Calm, 2}, {glass.Clear, 3}} {
			d.softens(c.soft)
			time.Sleep(2 * time.Second)
			synctest.Wait()
			if n := int(d.looks.Load()); n != c.looks || d.soft != c.soft {
				t.Errorf("asked for %d the glass is %d soft after %d looks, want %d", c.soft, d.soft, n, c.looks)
			}
		}
		d.softens(glass.Calm)
		time.Sleep(2 * time.Second)
		before := d.looks.Load()
		d.drawn <- struct{}{}
		time.Sleep(2 * time.Second)
		if n := d.looks.Load(); n != before {
			t.Errorf("%d looks behind a solid window", n-before)
		}
		end()
		synctest.Wait()
	})
}

func TestAFaultOfTheViewLeavesTheDesktop(t *testing.T) {
	d := newADesk(t)
	d.fault = errors.New("the X server is gone")
	d.read()
	d.look(d)
	if light, piece := d.shows(); light > 40 || piece == nil {
		t.Errorf("the glass is %v", light)
	}
}

func TestNobodySeesThePage(t *testing.T) {
	d := newADesk(t)
	d.behind = nil
	d.read()
	d.look(d)
	if _, piece := d.shows(); piece != nil {
		t.Error("a page that nobody sees got glass")
	}
}

// A film behind the window changes with each refresh of the screen. The glass
// follows it slowly, and what comes after some rest shows at once.
func TestTheGlassFollowsAtItsPace(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d := newADesk(t)
		ctx, end := context.WithCancel(t.Context())
		d.stands(place{})
		go d.follow(ctx, d)
		time.Sleep(5 * time.Second)
		synctest.Wait()
		if n := d.looks.Load(); n != 1 {
			t.Fatalf("%d looks while nothing changes, want the first alone", n)
		}
		tell := func(c chan struct{}) {
			select {
			case c <- struct{}{}:
			default:
			}
		}
		tell(d.drawn)
		synctest.Wait()
		if n := d.looks.Load(); n != 2 {
			t.Errorf("a change after a rest waits: %d looks", n)
		}
		for range 600 { // ten seconds of film
			time.Sleep(time.Second / 60)
			tell(d.drawn)
		}
		if n := d.looks.Load() - 2; n < 20 || n > 30 {
			t.Errorf("%d looks in ten seconds of film", n)
		}
		for i := range 60 { // the Operator's hand is on the slider while the film runs
			time.Sleep(time.Second / 60)
			tell(d.drawn)
			soft := 3 + i%2
			d.softens(soft)
			synctest.Wait()
			if d.soft != soft {
				t.Fatalf("the glass is %d soft, and the Operator asked for %d", d.soft, soft)
			}
		}
		time.Sleep(2 * time.Second)
		before := d.looks.Load()
		for i := range 60 { // the window is pulled larger: the desktop behind it stays the same
			time.Sleep(time.Second / 60)
			d.stands(place{page: box{Width: 400 + i, Height: 200}})
		}
		synctest.Wait()
		if n := d.looks.Load() - before; n > 8 {
			t.Errorf("%d looks in one second of a resize", n)
		}
		time.Sleep(2 * time.Second)
		before = d.looks.Load()
		tell(d.moved)
		synctest.Wait()
		if n := d.looks.Load(); n != before+1 {
			t.Errorf("a window that comes after a rest waits: %d looks", n-before)
		}
		tell(d.drawn)
		d.stands(place{filled: true})
		synctest.Wait()
		if d.soft != glass.Calm {
			t.Errorf("a window that comes to fill its screen keeps glass that is %d soft", d.soft)
		}
		time.Sleep(2 * time.Second)
		before = d.looks.Load()
		tell(d.drawn)
		tell(d.moved)
		time.Sleep(2 * time.Second)
		if n := d.looks.Load(); n != before {
			t.Errorf("%d looks behind a window that fills its screen", n-before)
		}
		end()
		synctest.Wait()
	})
}

func TestTheDeskReadsTheDesktopAgain(t *testing.T) {
	d := newADesk(t)
	d.now.buttons, d.now.doubleClick = "close:maximize", "minimize"
	d.read()
	ground := d.ground
	d.read()
	if d.ground != ground {
		t.Error("the same desktop was laid again")
	}
	if s := d.frame.state; !reflect.DeepEqual(s.Left, []string{"close"}) || !reflect.DeepEqual(s.Right, []string{"maximize"}) || s.DoubleClick != "minimize" {
		t.Errorf("the page got %v, %v and %q", s.Left, s.Right, s.DoubleClick)
	}
	d.now.colour = white
	d.read()
	if d.ground == ground || d.ground.RGBAAt(3, 3) != white {
		t.Error("another colour of the desktop does not show")
	}
}

// Package behind sees what lies behind a window of booster: the windows below
// it on an X11 desktop, as one small picture. A desktop that composes its
// screen keeps each window whole, so also the part that another one covers is
// there. Wayland shows a program nothing of the others.
package behind

import (
	"errors"
	"fmt"
	"image"
	"slices"

	"github.com/jezek/xgb"
	"github.com/jezek/xgb/composite"
	"github.com/jezek/xgb/damage"
	"github.com/jezek/xgb/render"
	"github.com/jezek/xgb/xproto"
)

// View sees what lies behind one window.
type View struct {
	x      *xgb.Conn
	root   xproto.Window
	window xproto.Window
	argb   render.Pictformat
	format map[xproto.Visualid]render.Pictformat
	opaque xproto.Atom

	canvas  []canvas
	watched map[xproto.Window]damage.Damage

	moved, drawn chan struct{}
}

// canvas is a picture on the X server.
type canvas struct {
	size    image.Point
	pixmap  xproto.Pixmap
	picture render.Picture
}

// Of sees what lies behind a window, which is one of the desktop's own
// children: the window manager draws no frame round it.
func Of(window uint32) (*View, error) {
	x, err := xgb.NewConn()
	if err != nil {
		return nil, err
	}
	v := &View{x: x, window: xproto.Window(window), watched: map[xproto.Window]damage.Damage{}, moved: make(chan struct{}, 1), drawn: make(chan struct{}, 1)}
	if err := v.ask(); err != nil {
		x.Close()
		return nil, err
	}
	go v.listen()
	return v, nil
}

// ask learns what the X server can do, and has it tell of every window that
// comes, goes or moves.
func (v *View) ask() error {
	setup := xproto.Setup(v.x)
	if setup.ImageByteOrder != xproto.ImageOrderLSBFirst {
		return errors.New("the X server has its px in another order")
	}
	v.root = setup.DefaultScreen(v.x).Root
	for name, begin := range map[string]func(*xgb.Conn) error{"Composite": composite.Init, "Damage": damage.Init, "Render": render.Init} {
		if err := begin(v.x); err != nil {
			return fmt.Errorf("the X server has no %s: %w", name, err)
		}
	}
	// Each of them answers nothing else before it was asked for its version.
	if _, err := composite.QueryVersion(v.x, 0, 4).Reply(); err != nil {
		return err
	}
	if _, err := damage.QueryVersion(v.x, 1, 1).Reply(); err != nil {
		return err
	}
	if _, err := render.QueryVersion(v.x, 0, 11).Reply(); err != nil {
		return err
	}
	formats, err := render.QueryPictFormats(v.x).Reply()
	if err != nil {
		return err
	}
	v.argb, v.format = formatsOf(formats)
	atom, err := xproto.InternAtom(v.x, false, uint16(len(opaqueRegion)), opaqueRegion).Reply()
	if err != nil {
		return err
	}
	v.opaque = atom.Atom
	return xproto.ChangeWindowAttributesChecked(v.x, v.root, xproto.CwEventMask, []uint32{xproto.EventMaskSubstructureNotify}).Check()
}

// formatsOf gives the format of a px with alpha, and that of each kind of window.
func formatsOf(all *render.QueryPictFormatsReply) (argb render.Pictformat, of map[xproto.Visualid]render.Pictformat) {
	for _, f := range all.Formats {
		if d := f.Direct; f.Type == render.PictTypeDirect && f.Depth == 32 && d.AlphaMask == 0xff && d.AlphaShift == 24 && d.RedShift == 16 && d.BlueShift == 0 {
			argb = f.Id
		}
	}
	of = map[xproto.Visualid]render.Pictformat{}
	for _, s := range all.Screens {
		for _, d := range s.Depths {
			for _, visual := range d.Visuals {
				of[visual.Visual] = visual.Format
			}
		}
	}
	return argb, of
}

// Moved tells that a window came, went or moved since the last Take.
func (v *View) Moved() <-chan struct{} { return v.moved }

// Drawn tells that a window behind drew something since the last Take.
func (v *View) Drawn() <-chan struct{} { return v.drawn }

// listen passes on what the X server tells, until the connection ends.
func (v *View) listen() {
	var under xproto.Window
	for {
		event, err := v.x.WaitForEvent()
		if event == nil && err == nil {
			return
		}
		switch e := event.(type) { // an error is of a window that went a moment ago
		case damage.NotifyEvent:
			tell(v.drawn)
		case xproto.ConfigureNotifyEvent:
			if e.Window == v.window && e.AboveSibling == under {
				continue // the window itself moved, with the same ones below it
			}
			if e.Window == v.window {
				under = e.AboveSibling
			}
			tell(v.moved)
		case xproto.MapNotifyEvent, xproto.UnmapNotifyEvent, xproto.ReparentNotifyEvent, xproto.DestroyNotifyEvent:
			tell(v.moved)
		}
	}
}

func tell(c chan struct{}) {
	select {
	case c <- struct{}{}:
	default: // the one that waits stands for this too
	}
}

// Take gives the windows behind as they show within a part of the desktop,
// see-through where none lies. The picture is halved some times, each time by
// the mean of four px, so that lines of text leave their grey and no pattern;
// its place is halved with it. Page is the part of the window that has the
// glass, and near the part of the desktop from where a change can be seen in
// it: Drawn tells of no other. Take gives nil while nobody sees the page.
func (v *View) Take(page, near, area image.Rectangle, halvings int) (*image.RGBA, error) {
	stack, err := v.stack()
	if err != nil {
		return nil, err
	}
	own := slices.IndexFunc(stack, func(w lying) bool { return w.window == v.window })
	if own < 0 {
		return nil, nil
	}
	if _, covered := showing(stack[own+1:], page); covered {
		return nil, nil
	}
	below := stack[:own]
	watched, _ := showing(below, near)
	v.watch(watched)
	if err := v.provide(halfOf(area.Size()), halvings); err != nil {
		return nil, err
	}
	first := v.canvas[0]
	render.FillRectangles(v.x, render.PictOpSrc, first.picture, render.Color{}, []xproto.Rectangle{{Width: uint16(first.size.X), Height: uint16(first.size.Y)}})
	drawn, _ := showing(below, area)
	for _, w := range drawn {
		v.draw(w, area)
	}
	for i, c := range v.canvas[1:] {
		render.Composite(v.x, render.PictOpSrc, v.canvas[i].picture, 0, c.picture, 0, 0, 0, 0, 0, 0, uint16(c.size.X), uint16(c.size.Y))
	}
	last := v.canvas[len(v.canvas)-1]
	got, err := xproto.GetImage(v.x, xproto.ImageFormatZPixmap, xproto.Drawable(last.pixmap), 0, 0, uint16(last.size.X), uint16(last.size.Y), ^uint32(0)).Reply()
	if err != nil {
		return nil, err
	}
	at := area.Min.Div(1 << halvings)
	return pictureOf(got.Data, image.Rectangle{Min: at, Max: at.Add(last.size)}), nil
}

// pictureOf reads the px of an X server, which come as blue, green, red and alpha.
func pictureOf(data []byte, at image.Rectangle) *image.RGBA {
	out := image.NewRGBA(at)
	for i := 0; i+3 < len(data) && i+3 < len(out.Pix); i += 4 {
		out.Pix[i], out.Pix[i+1], out.Pix[i+2], out.Pix[i+3] = data[i+2], data[i+1], data[i], data[i+3]
	}
	return out
}

// watch has the X server tell when one of the windows draws again, once until the next watch.
func (v *View) watch(windows []lying) {
	still := map[xproto.Window]damage.Damage{}
	for _, w := range windows {
		id, ok := v.watched[w.window]
		if ok {
			damage.Subtract(v.x, id, 0, 0)
		} else if fresh, err := damage.NewDamageId(v.x); err == nil {
			id = fresh
			damage.Create(v.x, id, xproto.Drawable(w.window), damage.ReportLevelNonEmpty)
		}
		still[w.window] = id
	}
	for window, id := range v.watched {
		if _, ok := still[window]; !ok {
			damage.Destroy(v.x, id)
		}
	}
	v.watched = still
}

func halfOf(size image.Point) image.Point { return size.Add(image.Pt(1, 1)).Div(2) }

// half samples a picture at each second px, between four px: their mean.
var half = render.Transform{Matrix11: 2 << 16, Matrix22: 2 << 16, Matrix33: 1 << 16}

// halved has a picture drawn half as large.
func (v *View) halved(p render.Picture, by render.Transform) {
	const mean = "bilinear"
	render.SetPictureTransform(v.x, p, by)
	render.SetPictureFilter(v.x, p, uint16(len(mean)), mean, nil)
}

// draw puts a window on the first canvas, which shows the area.
func (v *View) draw(w lying, area image.Rectangle) {
	pixmap, err := xproto.NewPixmapId(v.x)
	if err != nil {
		return
	}
	picture, err := render.NewPictureId(v.x)
	if err != nil {
		return
	}
	composite.NameWindowPixmap(v.x, w.window, pixmap)
	render.CreatePicture(v.x, picture, xproto.Drawable(pixmap), v.format[w.visual], 0, nil)
	at := w.at.Sub(area.Min)
	to := image.Pt(at.Min.X>>1, at.Min.Y>>1)
	by := half // and by the odd px that the halving of its place left
	by.Matrix13, by.Matrix23 = render.Fixed((2*to.X-at.Min.X)<<16), render.Fixed((2*to.Y-at.Min.Y)<<16)
	v.halved(picture, by)
	render.Composite(v.x, render.PictOpOver, picture, 0, v.canvas[0].picture, 0, 0, 0, 0, int16(to.X), int16(to.Y), uint16(at.Dx()/2+1), uint16(at.Dy()/2+1))
	render.FreePicture(v.x, picture)
	xproto.FreePixmap(v.x, pixmap)
}

// provide makes the canvases: the first of the size, each other half as large.
func (v *View) provide(size image.Point, halvings int) error {
	if len(v.canvas) == halvings && v.canvas[0].size == size {
		return nil
	}
	for _, c := range v.canvas {
		render.FreePicture(v.x, c.picture)
		xproto.FreePixmap(v.x, c.pixmap)
	}
	v.canvas = nil
	for range halvings {
		c := canvas{size: size}
		var err error
		if c.pixmap, err = xproto.NewPixmapId(v.x); err != nil {
			return err
		}
		if c.picture, err = render.NewPictureId(v.x); err != nil {
			return err
		}
		if err := xproto.CreatePixmapChecked(v.x, 32, c.pixmap, xproto.Drawable(v.root), uint16(size.X), uint16(size.Y)).Check(); err != nil {
			return err
		}
		render.CreatePicture(v.x, c.picture, xproto.Drawable(c.pixmap), v.argb, 0, nil)
		render.ChangePicture(v.x, c.picture, render.CpRepeat, []uint32{render.RepeatPad}) // an odd size has half a px more
		v.halved(c.picture, half)
		v.canvas = append(v.canvas, c)
		size = halfOf(size)
	}
	return nil
}

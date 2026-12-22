package behind

import (
	"encoding/binary"
	"image"

	"github.com/jezek/xgb/xproto"
)

// opaqueRegion is where a window that can be see-through says which parts of it are not.
const opaqueRegion = "_NET_WM_OPAQUE_REGION"

// lying is a window that lies on the desktop.
type lying struct {
	window xproto.Window
	at     image.Rectangle
	visual xproto.Visualid
	// solid are the parts of the desktop that nothing shows through.
	solid []image.Rectangle
}

// showing gives those of a stack of windows of which something can be seen
// within r, from the lowest to the highest, and says whether r is all covered.
func showing(stack []lying, r image.Rectangle) (seen []lying, covered bool) {
	open := []image.Rectangle{r}
	for i := len(stack) - 1; i >= 0 && len(open) > 0; i-- {
		w := stack[i]
		if !overlaps(w.at, open) {
			continue
		}
		seen = append([]lying{w}, seen...)
		for _, solid := range w.solid {
			var left []image.Rectangle
			for _, part := range open {
				left = append(left, without(part, solid)...)
			}
			open = left
		}
	}
	return seen, len(open) == 0
}

func overlaps(r image.Rectangle, any []image.Rectangle) bool {
	for _, one := range any {
		if r.Overlaps(one) {
			return true
		}
	}
	return false
}

// without gives the parts of r that are outside cut.
func without(r, cut image.Rectangle) (parts []image.Rectangle) {
	cut = cut.Intersect(r)
	if cut.Empty() {
		return []image.Rectangle{r}
	}
	for _, part := range []image.Rectangle{
		{Min: r.Min, Max: image.Pt(r.Max.X, cut.Min.Y)},
		{Min: image.Pt(r.Min.X, cut.Max.Y), Max: r.Max},
		{Min: image.Pt(r.Min.X, cut.Min.Y), Max: image.Pt(cut.Min.X, cut.Max.Y)},
		{Min: image.Pt(cut.Max.X, cut.Min.Y), Max: image.Pt(r.Max.X, cut.Max.Y)},
	} {
		if !part.Empty() {
			parts = append(parts, part)
		}
	}
	return parts
}

// stack gives the windows that lie on the desktop, from the lowest to the
// highest.
func (v *View) stack() ([]lying, error) {
	tree, err := xproto.QueryTree(v.x, v.root).Reply()
	if err != nil {
		return nil, err
	}
	desktop, err := xproto.GetGeometry(v.x, xproto.Drawable(v.root)).Reply()
	if err != nil {
		return nil, err
	}
	type asked struct {
		attributes xproto.GetWindowAttributesCookie
		geometry   xproto.GetGeometryCookie
		opaque     xproto.GetPropertyCookie
	}
	answers := make([]asked, len(tree.Children)) // all are asked at once, so the way to the X server counts once
	for i, w := range tree.Children {
		answers[i] = asked{xproto.GetWindowAttributes(v.x, w), xproto.GetGeometry(v.x, xproto.Drawable(w)), xproto.GetProperty(v.x, false, w, v.opaque, xproto.AtomCardinal, 0, 64)}
	}
	var out []lying
	for i, a := range answers {
		attributes, err := a.attributes.Reply()
		geometry, err2 := a.geometry.Reply()
		opaque, err3 := a.opaque.Reply()
		if err != nil || err2 != nil || err3 != nil || attributes.MapState != xproto.MapStateViewable {
			continue // it went a moment ago, or does not show
		}
		border := int(geometry.BorderWidth)
		at := image.Rect(0, 0, int(geometry.Width)+2*border, int(geometry.Height)+2*border).Add(image.Pt(int(geometry.X), int(geometry.Y)))
		if attributes.Class == xproto.WindowClassInputOnly {
			if attributes.OverrideRedirect && at.Dx() >= int(desktop.Width) && at.Dy() >= int(desktop.Height) {
				out = nil // GNOME keeps the windows that are minimized or in another workspace below one like this
			}
			continue
		}
		w := lying{window: tree.Children[i], at: at, visual: attributes.Visual}
		if geometry.Depth < 32 {
			w.solid = []image.Rectangle{at}
		} else {
			w.solid = regionOf(opaque.Value, at.Min)
		}
		out = append(out, w)
	}
	return out, nil
}

// regionOf reads x, y, width and height of each part of a window's region.
func regionOf(value []byte, at image.Point) (out []image.Rectangle) {
	for ; len(value) >= 16; value = value[16:] {
		n := func(i int) int { return int(int32(binary.LittleEndian.Uint32(value[4*i:]))) }
		out = append(out, image.Rect(n(0), n(1), n(0)+n(2), n(1)+n(3)).Add(at))
	}
	return out
}

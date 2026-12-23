// Package glass makes the ground of booster's window where the system has no
// glass of its own: a small picture of what lies behind, blurred, in the tone
// of a theme. It takes pictures and gives px, and knows no desktop and no
// window.
package glass

import (
	"image"
	"math"
)

// How soft a piece of glass is: the radius of its blur, in px of the small
// picture. Clear glass shows where the windows behind it are, and nothing of
// what is written in them; Calm glass has only light.
const (
	Clear    = 5
	Calm     = 20
	clearest = 1 // no line of text can be read through this one either
)

// Softness is how soft the glass is for how much shows through, from 0 to 1:
// Clear, sharper above the standard, and Calm where nothing shows.
func Softness(through float64) int {
	if through <= 0 {
		return Calm
	}
	more := max(0, min(1, through)-Standard) / (1 - Standard)
	return Clear - int(math.Round(more*(Clear-clearest)))
}

// passes is how many times the box of the blur runs each way: three are close to a Gauss curve.
const passes = 3

// Reach is how many px away a px still changes Clear glass.
const Reach = Clear * passes

// Glass is what lies behind a window once it is blurred.
type Glass struct {
	w, h int
	// px are red, green and blue of each px as a screen counts them, from 0 to
	// 255. A blur of those is as soft on its dark side as on its bright one,
	// which one of the light itself is not.
	px []float32
}

// Of blurs a small opaque picture of the desktop.
func Of(img *image.RGBA, soft int) *Glass {
	w, h := img.Bounds().Dx(), img.Bounds().Dy()
	p, out := make([]float32, 3*w*h), make([]float32, 3*w*h)
	for y := range h {
		row, from := p[3*w*y:][:3*w], img.Pix[y*img.Stride:][:4*w]
		for x := range w {
			row[3*x], row[3*x+1], row[3*x+2] = float32(from[4*x]), float32(from[4*x+1]), float32(from[4*x+2])
		}
	}
	for range passes {
		across(out, p, w, soft)
		down(p, out, w, soft)
	}
	return &Glass{w: w, h: h, px: p}
}

// across gives each px the mean of its neighbours in the row. The px at the
// edges stand for what lies outside.
func across(out, in []float32, w, radius int) {
	part := 1 / float32(2*radius+1)
	for ; len(in) > 0; out, in = out[3*w:], in[3*w:] {
		var r, g, b float32
		for k := -radius; k <= radius; k++ {
			i := 3 * min(max(k, 0), w-1)
			r, g, b = r+in[i], g+in[i+1], b+in[i+2]
		}
		for x := range w {
			o := out[3*x:][:3]
			o[0], o[1], o[2] = r*part, g*part, b*part
			come, leave := in[3*min(x+radius+1, w-1):][:3], in[3*max(x-radius, 0):][:3]
			r, g, b = r+come[0]-leave[0], g+come[1]-leave[1], b+come[2]-leave[2]
		}
	}
}

// down does the same in each column, a row at a time.
func down(out, in []float32, w, radius int) {
	part := 1 / float32(2*radius+1)
	h := len(in) / (3 * w)
	row := func(y int) []float32 { return in[3*w*min(max(y, 0), h-1):][:3*w] }
	sum := make([]float32, 3*w)
	for k := -radius; k <= radius; k++ {
		for i, v := range row(k) {
			sum[i] += v
		}
	}
	for y := range h {
		to, come, leave := out[3*w*y:][:len(sum)], row(y + radius + 1)[:len(sum)], row(y - radius)[:len(sum)]
		for i, s := range sum {
			to[i] = s * part
			sum[i] = s + come[i] - leave[i]
		}
	}
}

// Columns is how many px a row of the glass has.
func (gl *Glass) Columns() int { return gl.w }

// In gives the glass in a tone: red, green and blue of each px, row by row, as
// a screen counts them from 0 to 255.
func (gl *Glass) In(t *Tone) []float32 {
	of := t.table()
	out := make([]float32, len(gl.px))
	for i := 0; i < len(out); i += 3 {
		c, to := gl.px[i:][:3], out[i:][:3]
		to[0], to[1], to[2] = of.at(c[0], c[1], c[2])
	}
	return out
}

// Like says whether nobody sees a difference between two pieces of glass.
func (gl *Glass) Like(other *Glass) bool {
	if other == nil || gl.w != other.w || gl.h != other.h {
		return false
	}
	const step = 2
	for i, v := range gl.px {
		if d := v - other.px[i]; d > step || d < -step {
			return false
		}
	}
	return true
}

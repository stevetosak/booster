// Package glass makes the ground of booster's window where the system lets no
// window see what lies behind it: the desktop's picture, blurred, with its
// lightness held within a band. The band is what keeps a text on the glass
// readable over any picture, black or white; the themes are tested against it
// (internal/theme). The package knows no desktop and no window: it takes a
// picture and gives JPEGs.
package glass

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"math"

	"github.com/stevetosak/booster/internal/oklab"
)

// Ground is how bright the glass is held, for a dark theme or a light one.
type Ground struct {
	// From and To are the darkest and the brightest lightness of the glass, in OKLab.
	From, To float64
	// Chroma is the most colour that a picture gives it.
	Chroma float64
	// bright counts the picture's lightness from white, so a light picture stays white.
	bright bool
}

var (
	// Dark is the ground of a dark theme.
	Dark = Ground{From: 0.15, To: 0.40, Chroma: 0.15}
	// Light is the ground of a light theme.
	Light = Ground{From: 0.84, To: 0.97, Chroma: 0.09, bright: true}
)

const (
	// Width is how wide the glass is made, in px. The page stretches it over a
	// monitor, and the blur leaves nothing that needs more.
	Width = 320
	// radius of the box, and how many times it runs each way: three boxes are close to a Gauss curve.
	radius = 11
	passes = 3

	quality = 92
)

// Glass is a picture once it is small and blurred, before its lightness is held.
type Glass struct {
	w, h int
	pix  []oklab.RGB
}

// Of blurs a picture, which must have at least one px.
func Of(img image.Image) *Glass {
	b := img.Bounds()
	w, h := Width, max(1, (Width*b.Dy()+b.Dx()/2)/b.Dx())
	p := shrunk(img, w, h)
	for range passes {
		p = boxed(boxed(p, w, h, false), w, h, true)
	}
	return &Glass{w: w, h: h, pix: p}
}

// JPEG gives the glass on g.
func (gl *Glass) JPEG(g Ground) ([]byte, error) {
	out := image.NewRGBA(image.Rect(0, 0, gl.w, gl.h))
	for i, c := range gl.pix {
		out.SetRGBA(i%gl.w, i/gl.w, encoded(g.hold(c)))
	}
	var b bytes.Buffer
	if err := jpeg.Encode(&b, out, &jpeg.Options{Quality: quality}); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}

// Plain gives one colour on g: what stands where the desktop has no picture.
func (g Ground) Plain(c color.Color) color.RGBA { return encoded(g.hold(linear(c))) }

// hold brings a colour's lightness into the band and its chroma under the most,
// both on a curve, so the picture keeps its shape, and then takes colour away
// until a screen shows it.
func (g Ground) hold(c oklab.RGB) oklab.RGB {
	lab := oklab.From(c)
	if g.bright {
		lab.L = g.To - (g.To-g.From)*bent(1-lab.L)
	} else {
		lab.L = g.From + (g.To-g.From)*bent(lab.L)
	}
	k := 1.0
	if chroma := math.Hypot(lab.A, lab.B); chroma > 0 {
		k = g.Chroma * math.Tanh(1.5*chroma/g.Chroma) / chroma
	}
	for ; ; k *= 0.94 {
		held := oklab.Lab{L: lab.L, A: lab.A * k, B: lab.B * k}.RGB()
		if k < 0.02 || held.Shown() {
			return held
		}
	}
}

// bent lifts the middle of 0 to 1: most pictures are dark, and their parts would lie close together.
func bent(x float64) float64 {
	const bend = 2.2
	x = min(1, max(0, x))
	return (1 - math.Exp(-bend*x)) / (1 - math.Exp(-bend))
}

// shrunk is img at w by h, each px the mean of what it covers, in linear light.
func shrunk(img image.Image, w, h int) []oklab.RGB {
	b := img.Bounds()
	out := make([]oklab.RGB, w*h)
	for y := range h {
		y0 := y * b.Dy() / h
		y1 := max((y+1)*b.Dy()/h, y0+1)
		for x := range w {
			x0 := x * b.Dx() / w
			x1 := max((x+1)*b.Dx()/w, x0+1)
			var sum oklab.RGB
			for yy := y0; yy < y1; yy++ {
				for xx := x0; xx < x1; xx++ {
					c := linear(img.At(b.Min.X+xx, b.Min.Y+yy))
					for i := range sum {
						sum[i] += c[i]
					}
				}
			}
			n := float64((y1 - y0) * (x1 - x0))
			for i := range sum {
				out[y*w+x][i] = sum[i] / n
			}
		}
	}
	return out
}

// boxed gives each px the mean of its row's neighbours, or of its column's when down; the edge px stand for what lies outside.
func boxed(p []oklab.RGB, w, h int, down bool) []oklab.RGB {
	out := make([]oklab.RGB, len(p))
	n, lines, at := w, h, func(i, line int) int { return line*w + i }
	if down {
		n, lines, at = h, w, func(i, line int) int { return i*w + line }
	}
	for line := range lines {
		for c := range 3 {
			sum := 0.0
			for k := -radius; k <= radius; k++ {
				sum += p[at(min(max(k, 0), n-1), line)][c]
			}
			for i := range n {
				out[at(i, line)][c] = sum / (2*radius + 1)
				sum += p[at(min(i+radius+1, n-1), line)][c] - p[at(max(i-radius, 0), line)][c]
			}
		}
	}
	return out
}

// lights has each step of 8 bits in linear light.
var lights = func() (t [256]float64) {
	for i := range t {
		t[i] = oklab.Linear(float64(i) / 255)
	}
	return t
}()

func linear(c color.Color) oklab.RGB {
	r, g, b, _ := c.RGBA()
	return oklab.RGB{lights[r>>8], lights[g>>8], lights[b>>8]}
}

func encoded(c oklab.RGB) color.RGBA {
	part := func(v float64) uint8 { return uint8(math.Round(255 * oklab.Encoded(v))) }
	return color.RGBA{part(c[0]), part(c[1]), part(c[2]), 255}
}

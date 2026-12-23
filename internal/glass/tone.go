package glass

import (
	"image/color"
	"math"
	"sync"

	"github.com/stevetosak/booster/internal/oklab"
)

// Tone is what a theme makes of the light behind its glass. The light keeps
// its order, bright over dark, within a band in which the theme's words can be
// read over anything, black or white; the themes are tested against it
// (internal/theme). What has a colour keeps it, and what has none takes the
// theme's.
type Tone struct {
	band band
	// tint is the theme's colour on the two axes of hue, as strong as the theme has it.
	tint oklab.Lab

	once sync.Once
	at   *table
}

// band is what the glass can be, in OKLab.
type band struct {
	// from is its lightness over black, and to over white.
	from, to float64
	// chroma is the most colour that what lies behind gives it: a bright glass looks like neon with half of a dark one's.
	chroma float64
	// bright counts the lightness behind from white, so a light desktop stays white.
	bright bool
}

var (
	dark  = band{from: 0.17, to: 0.385, chroma: 0.16}
	light = band{from: 0.84, to: 0.975, chroma: 0.06, bright: true}
)

const (
	// pale is the chroma of a clear sky, which gives the glass three quarters of its most: a pale colour
	// behind gets stronger, as in light that comes through a pane.
	pale = 0.107
	// spared is how much of the tint a full colour behind keeps away.
	spared = 0.85
	// bend lifts the middle of the band: most desktops are dark, and their parts would lie close together.
	bend = 1.0
)

// NewTone is the tone of a theme for light words or dark ones. The tint's
// alpha is how much of its colour the glass has where nothing behind has one.
func NewTone(bright bool, tint color.NRGBA) *Tone {
	t := &Tone{band: dark}
	if bright {
		t.band = light
	}
	own := oklab.From(linear(color.NRGBA{tint.R, tint.G, tint.B, 255}))
	strength := float64(tint.A) / 255
	t.tint = oklab.Lab{A: own.A * strength, B: own.B * strength}
	return t
}

// Of gives one colour behind the glass in the tone.
func (t *Tone) Of(c color.Color) color.RGBA {
	r := t.of(linear(c))
	part := func(v float64) uint8 { return uint8(math.Round(255 * oklab.Encoded(v))) }
	return color.RGBA{part(r[0]), part(r[1]), part(r[2]), 255}
}

func (t *Tone) of(c oklab.RGB) oklab.RGB {
	lab := oklab.From(c)
	l := t.band.from + (t.band.to-t.band.from)*bent(lab.L)
	hue, chroma := math.Atan2(lab.B, lab.A), math.Hypot(lab.A, lab.B)
	full := math.Tanh(chroma / pale) // 0 for a grey, 1 for as much colour as the glass takes
	if t.band.bright {
		l = t.band.to - (t.band.to-t.band.from)*bent(1-lab.L)
	} else {
		hue, full = clean(hue, full)
	}
	tint := 1 - spared*full
	a, b := t.band.chroma*full*math.Cos(hue)+t.tint.A*tint, t.band.chroma*full*math.Sin(hue)+t.tint.B*tint
	for k := 1.0; ; k *= 0.94 { // a dark colour can hold less chroma than a screen shows
		held := oklab.Lab{L: l, A: a * k, B: b * k}.RGB()
		if k < 0.02 || held.Shown() {
			return held
		}
	}
}

// clean keeps a warm colour clean in the dark, where yellow would look olive
// and red brown: it turns towards red and gets paler.
func clean(hue, full float64) (float64, float64) {
	const degree = math.Pi / 180
	near := func(mid, width float64) float64 {
		away := math.Remainder(hue-mid*degree, 2*math.Pi) / (width * degree)
		return math.Exp(-away * away)
	}
	return hue - (42*near(100, 28)+10*near(28, 22))*degree, full * (1 - 0.3*near(40, 45))
}

func bent(x float64) float64 {
	return (1 - math.Exp(-bend*min(1, max(0, x)))) / (1 - math.Exp(-bend))
}

// steps is how many values of each part of a colour the table has.
const steps = 33

// table has the tone's answer for steps values of red, green and blue, evenly
// apart, each part from 0 to 255 as a screen counts it. What lies between them
// is mixed: the answer itself takes a hundred times as long.
type table [steps * steps * steps][3]float32

func (t *Tone) table() *table {
	t.once.Do(func() {
		t.at = new(table)
		light := func(i int) float64 { return oklab.Linear(float64(i) / (steps - 1)) }
		for i := range t.at {
			for part, v := range t.of(oklab.RGB{light(i / steps / steps), light(i / steps % steps), light(i % steps)}) {
				t.at[i][part] = float32(255 * oklab.Encoded(v))
			}
		}
	})
	return t.at
}

// at gives a colour behind the glass in the tone.
func (t *table) at(r, g, b float32) (_, _, _ float32) {
	ri, rf := between(r)
	gi, gf := between(g)
	bi, bf := between(b)
	var out [3]float32
	mix := func(i int, part float32) {
		c := &t[i]
		out[0] += part * c[0]
		out[1] += part * c[1]
		out[2] += part * c[2]
	}
	i := (ri*steps+gi)*steps + bi
	mix(i, (1-rf)*(1-gf)*(1-bf))
	mix(i+1, (1-rf)*(1-gf)*bf)
	mix(i+steps, (1-rf)*gf*(1-bf))
	mix(i+steps+1, (1-rf)*gf*bf)
	mix(i+steps*steps, rf*(1-gf)*(1-bf))
	mix(i+steps*steps+1, rf*(1-gf)*bf)
	mix(i+steps*steps+steps, rf*gf*(1-bf))
	mix(i+steps*steps+steps+1, rf*gf*bf)
	return out[0], out[1], out[2]
}

// between gives the value of the table below v, and how far v is on the way to the next.
func between(v float32) (int, float32) {
	at := min(max(v, 0), 255) * (steps - 1) / 255
	i := min(int(at), steps-2)
	return i, at - float32(i)
}

func linear(c color.Color) oklab.RGB {
	r, g, b, _ := c.RGBA()
	return oklab.RGB{oklab.Linear(float64(r) / 0xffff), oklab.Linear(float64(g) / 0xffff), oklab.Linear(float64(b) / 0xffff)}
}

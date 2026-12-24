package glass

import (
	"image"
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
	theme theme
	band  band
	// tint is the theme's colour on the two axes of hue, as strong as the glass has it.
	tint oklab.Lab

	once sync.Once
	at   *table
}

// theme is what a tone has of its theme.
type theme struct {
	// bright glass is for dark words. It counts the lightness behind from white, so a light desktop stays white.
	bright bool
	tint   color.NRGBA
}

// band is what the glass can be, in OKLab.
type band struct {
	// from is its lightness over black, and to over white. bend lifts what lies between them: most
	// desktops are dark, and their parts would lie close together.
	from, to, bend float64
	// chroma is the most colour that what lies behind gives it: a bright glass looks like neon with half of a dark one's.
	chroma float64
	// tint is how much it has of the theme's, and spared how much of that a full colour behind keeps away.
	tint, spared float64
}

// The bands for how much shows through: nothing, the standard, and the most.
var (
	dark = [3]band{
		{from: 0.21, to: 0.21, bend: 1, tint: 1},
		{from: 0.17, to: 0.385, bend: 1, chroma: 0.16, tint: 1, spared: 0.85},
		{from: 0.04, to: 0.52, bend: 2, chroma: 0.2, tint: 0.5, spared: 0.85}, // a dark window behind stays about as dark as it is
	}
	light = [3]band{
		{from: 0.92, to: 0.92, bend: 1, tint: 1},
		{from: 0.84, to: 0.975, bend: 1, chroma: 0.06, tint: 1, spared: 0.85},
		{from: 0.74, to: 0.985, bend: 1, chroma: 0.1, tint: 0.5, spared: 0.85},
	}
)

// Standard is how much shows through unless the Operator says so, from 0 to 1.
const Standard = 0.5

// bandOf is the band for how much shows through, between two of the three.
func bandOf(of [3]band, through float64) band {
	part := min(1, max(0, through)) / Standard
	i := min(int(part), 1)
	a, b, k := of[i], of[i+1], part-float64(i)
	mix := func(a, b float64) float64 { return (1-k)*a + k*b }
	return band{mix(a.from, b.from), mix(a.to, b.to), mix(a.bend, b.bend), mix(a.chroma, b.chroma), mix(a.tint, b.tint), mix(a.spared, b.spared)}
}

// pale is the chroma of a clear sky, which gives the glass three quarters of its
// most: a pale colour behind gets stronger, as in light that comes through a pane.
const pale = 0.107

// NewTone is the tone of a theme for light words or dark ones. The tint's
// alpha is how much of its colour the glass has where nothing behind has one,
// and through how much shows through, from 0 to 1.
func NewTone(bright bool, tint color.NRGBA, through float64) *Tone {
	t := &Tone{theme: theme{bright: bright, tint: tint}, band: bandOf(dark, through)}
	if bright {
		t.band = bandOf(light, through)
	}
	own := oklab.From(linear(color.NRGBA{tint.R, tint.G, tint.B, 255}))
	strength := float64(tint.A) / 255 * t.band.tint
	t.tint = oklab.Lab{A: own.A * strength, B: own.B * strength}
	return t
}

// OneTheme says whether two tones are of one theme.
func (t *Tone) OneTheme(other *Tone) bool { return t.theme == other.theme }

// Of gives one colour behind the glass in the tone.
func (t *Tone) Of(c color.Color) color.RGBA {
	r := t.of(linear(c))
	part := func(v float64) uint8 { return uint8(math.Round(255 * oklab.Encoded(v))) }
	return color.RGBA{part(r[0]), part(r[1]), part(r[2]), 255}
}

// underCard is how light a dark theme's glass may be below a card, in OKLab. A
// card of clear glass has light of its own, and over a bright desktop its words
// would lose their contrast (internal/theme holds them to it). Most of a dark
// desktop is darker.
const underCard = 0.3

// linears has each part of a colour in linear light.
var linears = sync.OnceValue(func() (out [256]float64) {
	for i := range out {
		out[i] = oklab.Linear(float64(i) / 255)
	}
	return out
})

// UnderCard darkens the glass of img, which has this tone, where it is too light to lie below a card.
func (t *Tone) UnderCard(img *image.RGBA) {
	if t.theme.bright {
		return // the words are dark
	}
	linear := linears()
	for i := 0; i < len(img.Pix); i += 4 {
		px := img.Pix[i:][:3]
		c := oklab.RGB{linear[px[0]], linear[px[1]], linear[px[2]]}
		k := underCard / oklab.From(c).L
		if k >= 1 {
			continue
		}
		for j, light := range c {
			px[j] = uint8(math.Round(255 * oklab.Encoded(light*k*k*k)))
		}
	}
}

func (t *Tone) of(c oklab.RGB) oklab.RGB {
	lab := oklab.From(c)
	l := t.band.from + (t.band.to-t.band.from)*bent(lab.L, t.band.bend)
	hue, chroma := math.Atan2(lab.B, lab.A), math.Hypot(lab.A, lab.B)
	full := math.Tanh(chroma / pale) // 0 for a grey, 1 for as much colour as the glass takes
	if t.theme.bright {
		l = t.band.to - (t.band.to-t.band.from)*bent(1-lab.L, t.band.bend)
	} else {
		hue, full = clean(hue, full)
	}
	tint := 1 - t.band.spared*full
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

// bent lifts a share from 0 to 1 and leaves its two ends.
func bent(x, bend float64) float64 {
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
		var reds sync.WaitGroup // all at once: a slider in Settings asks for a new table at each step
		for red := range steps {
			reds.Go(func() {
				for i := red * steps * steps; i < (red+1)*steps*steps; i++ {
					for part, v := range t.of(oklab.RGB{light(red), light(i / steps % steps), light(i % steps)}) {
						t.at[i][part] = float32(255 * oklab.Encoded(v))
					}
				}
			})
		}
		reds.Wait()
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

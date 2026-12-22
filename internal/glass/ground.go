package glass

import (
	"image/color"
	"math"
	"sync"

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

	once  sync.Once
	table table
}

var (
	// Dark is the ground of a dark theme.
	Dark = &Ground{From: 0.06, To: 0.43, Chroma: 0.13}
	// Light is the ground of a light theme.
	Light = &Ground{From: 0.76, To: 0.97, Chroma: 0.10, bright: true}
)

// Plain gives one colour on g: what stands where the desktop has no picture.
func (g *Ground) Plain(c color.Color) color.RGBA {
	r := g.hold(linear(c))
	part := func(v float64) uint8 { return uint8(math.Round(255 * oklab.Encoded(v))) }
	return color.RGBA{part(r[0]), part(r[1]), part(r[2]), 255}
}

// hold puts a colour within the band and keeps its hue, with as much of its
// chroma as a screen shows there.
func (g *Ground) hold(c oklab.RGB) oklab.RGB {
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

// steps is how many values of each part of a colour the table has.
const steps = 33

// table has hold's answer for steps values of red, green and blue, evenly
// apart, each part from 0 to 255 as a screen counts it. What lies between them
// is mixed: hold itself takes a hundred times as long.
type table [steps * steps * steps][3]float32

func (g *Ground) held() *table {
	g.once.Do(func() {
		light := func(i int) float64 { return oklab.Linear(float64(i) / (steps - 1)) }
		for i := range g.table {
			for part, v := range g.hold(oklab.RGB{light(i / steps / steps), light(i / steps % steps), light(i % steps)}) {
				g.table[i][part] = float32(255 * oklab.Encoded(v))
			}
		}
	})
	return &g.table
}

// at gives a colour as it stands on the ground.
func (t *table) at(r, g, b float32) (uint8, uint8, uint8) {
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
	return uint8(out[0] + 0.5), uint8(out[1] + 0.5), uint8(out[2] + 0.5)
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

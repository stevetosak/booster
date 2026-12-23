package glass

import (
	"image"
	"image/color"
	"math"
	"testing"

	"github.com/stevetosak/booster/internal/oklab"
)

func deepWater() *Tone { return NewTone(false, color.NRGBA{0, 38, 68, 128}) }

func tones() map[string]*Tone {
	return map[string]*Tone{"dark": deepWater(), "light": NewTone(true, color.NRGBA{240, 246, 250, 70}), "a full tint": NewTone(false, color.NRGBA{90, 0, 90, 255})}
}

func labOf(r, g, b float32) oklab.Lab {
	light := func(v float32) float64 { return oklab.Linear(float64(v) / 255) }
	return oklab.From(oklab.RGB{light(r), light(g), light(b)})
}

// lightness of each px of a piece of glass, in OKLab.
func lightness(px []float32) []float64 {
	out := make([]float64, len(px)/3)
	for i := range out {
		out[i] = labOf(px[3*i], px[3*i+1], px[3*i+2]).L
	}
	return out
}

func TestTheGlassStaysInItsBandOverAnyPicture(t *testing.T) {
	pictures := map[string]*image.RGBA{
		"white": plain(64, 40, color.RGBA{255, 255, 255, 255}), "black": plain(64, 40, color.RGBA{0, 0, 0, 255}),
		"blue": plain(64, 40, color.RGBA{0, 0, 255, 255}), "yellow": plain(64, 40, color.RGBA{255, 255, 0, 255}),
		"large checks": checks(240, 135, 40), "small checks": checks(240, 135, 2),
	}
	for name, img := range pictures {
		gl := Of(img, Clear)
		for of, tone := range tones() {
			for i, l := range lightness(gl.In(tone)) {
				if l < tone.band.from-0.01 || l > tone.band.to+0.01 { // the table moves a value by less
					t.Fatalf("%s in %s: lightness %.3f at px %d, outside %v to %v", name, of, l, i, tone.band.from, tone.band.to)
				}
			}
		}
	}
}

// The table that In reads gives what Of gives, which it only stands for.
func TestTheTableIsTrue(t *testing.T) {
	far := func(a float32, b uint8) bool { return math.Abs(float64(a)-float64(b)) > 3 }
	for of, tone := range tones() {
		for _, c := range []color.RGBA{{0, 0, 0, 255}, {255, 255, 255, 255}, {200, 90, 30, 255}, {12, 14, 20, 255}, {90, 120, 240, 255}, {30, 160, 110, 255}} {
			px := Of(plain(9, 9, c), Clear).In(tone)
			if want := tone.Of(c); far(px[0], want.R) || far(px[1], want.G) || far(px[2], want.B) {
				t.Errorf("%s: %v is %v in the table, %v by itself", of, c, px[:3], want)
			}
		}
	}
}

// A dark part of a picture stays darker than a bright one, or the glass would show another picture.
func TestDarkStaysDarker(t *testing.T) {
	for of, tone := range tones() {
		last := -1.0
		for v := 0; v < 256; v += 5 {
			l := oklab.From(linear(tone.Of(color.RGBA{uint8(v), uint8(v), uint8(v), 255}))).L
			if l < last {
				t.Errorf("%s: grey %d is darker than the one before it", of, v)
			}
			last = l
		}
	}
}

// What has a colour keeps its hue, and what has none takes the theme's.
func TestAColourBehindStaysThatColour(t *testing.T) {
	hue := func(c color.RGBA) float64 {
		lab := oklab.From(linear(c))
		return math.Atan2(lab.B, lab.A) * 180 / math.Pi
	}
	apart := func(a, b float64) float64 { return math.Abs(math.Remainder(a-b, 360)) }
	tone := deepWater()
	own := hue(color.RGBA{0, 38, 68, 255})
	for _, v := range []uint8{0, 60, 130, 200, 255} {
		if got := hue(tone.Of(color.RGBA{v, v, v, 255})); apart(got, own) > 12 {
			t.Errorf("grey %d has the hue %.0f, want the theme's %.0f", v, got, own)
		}
	}
	for name, c := range map[string]color.RGBA{"red": {230, 50, 40, 255}, "green": {20, 160, 90, 255}, "blue": {30, 100, 240, 255}, "violet": {130, 60, 230, 255}, "orange": {250, 130, 30, 255}} {
		if got := hue(tone.Of(c)); apart(got, hue(c)) > 25 {
			t.Errorf("%s has the hue %.0f, want near %.0f", name, got, hue(c))
		}
	}
}

package glass

import (
	"image"
	"image/color"
	"math"
	"testing"

	"github.com/stevetosak/booster/internal/oklab"
)

func deepWater() *Tone { return NewTone(false, color.NRGBA{0, 38, 68, 128}, Standard) }

func tones() map[string]*Tone {
	return map[string]*Tone{
		"dark": deepWater(), "light": NewTone(true, color.NRGBA{240, 246, 250, 70}, Standard), "a full tint": NewTone(false, color.NRGBA{90, 0, 90, 255}, Standard),
		"dark, a little": NewTone(false, color.NRGBA{0, 38, 68, 128}, 0.1), "dark, the most": NewTone(false, color.NRGBA{0, 38, 68, 128}, 1), "light, the most": NewTone(true, color.NRGBA{240, 246, 250, 70}, 1),
	}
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

// The table that In reads gives what Of gives, which it only stands for: no eye
// sees two colours apart that are this near in OKLab.
func TestTheTableIsTrue(t *testing.T) {
	const near = 0.015
	for of, tone := range tones() {
		for _, c := range []color.RGBA{{0, 0, 0, 255}, {255, 255, 255, 255}, {200, 90, 30, 255}, {12, 14, 20, 255}, {90, 120, 240, 255}, {30, 160, 110, 255}} {
			px := Of(plain(9, 9, c), Clear).In(tone)
			want := tone.Of(c)
			a, b := labOf(px[0], px[1], px[2]), oklab.From(linear(want))
			if apart := math.Hypot(a.L-b.L, math.Hypot(a.A-b.A, a.B-b.B)); apart > near {
				t.Errorf("%s: %v is %v in the table, %v by itself: %.3f apart", of, c, px[:3], want, apart)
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

// The more shows through, the more white differs from black behind the glass,
// and nothing shows at 0. Each step of a slider is a small one.
func TestHowMuchShowsThrough(t *testing.T) {
	tint := color.NRGBA{0, 38, 68, 128}
	for _, bright := range []bool{false, true} {
		solid := NewTone(bright, tint, 0)
		if black, red := solid.Of(color.Black), solid.Of(color.RGBA{230, 50, 40, 255}); black != red {
			t.Errorf("a solid glass is %v over black and %v over red", black, red)
		}
		last := 0.0
		for per := 0; per <= 100; per++ {
			tone := NewTone(bright, tint, float64(per)/100)
			over := func(c color.Color) float64 { return oklab.From(tone.of(linear(c))).L }
			apart := over(color.White) - over(color.Black)
			if apart < last || apart > last+0.012 {
				t.Errorf("at %d white and black are %.3f apart, and one step before %.3f", per, apart, last)
			}
			last = apart
		}
	}
	if a, b := NewTone(false, tint, -3), NewTone(false, tint, 9); a.band != dark[0] || b.band != dark[2] {
		t.Errorf("out of the scale: %+v and %+v", a.band, b.band)
	}
}

func TestTonesOfOneTheme(t *testing.T) {
	tint := color.NRGBA{0, 38, 68, 128}
	of := NewTone(false, tint, 0.2)
	if !of.OneTheme(NewTone(false, tint, 0.9)) || of.OneTheme(NewTone(true, tint, 0.2)) || of.OneTheme(NewTone(false, color.NRGBA{9, 38, 68, 128}, 0.2)) {
		t.Error("only how much shows through may differ within a theme")
	}
}

func TestAClearerGlassIsSharper(t *testing.T) {
	for through, want := range map[float64]int{0: Calm, 0.01: Clear, Standard: Clear, 0.75: 3, 1: clearest, 4: clearest} {
		if got := Softness(through); got != want {
			t.Errorf("at %v the blur is %d, want %d", through, got, want)
		}
	}
}

// Below a card the glass is no lighter than its words can take, and keeps its
// hue; what is dark enough stays as it is, and so does all glass of a light theme.
func TestTheGlassUnderACard(t *testing.T) {
	dim, lit := color.RGBA{0, 44, 60, 255}, color.RGBA{96, 72, 30, 255}
	under := func(bright bool) (color.RGBA, color.RGBA) {
		img := image.NewRGBA(image.Rect(0, 0, 2, 1))
		img.SetRGBA(0, 0, dim)
		img.SetRGBA(1, 0, lit)
		NewTone(bright, color.NRGBA{}, Standard).UnderCard(img)
		return img.RGBAAt(0, 0), img.RGBAAt(1, 0)
	}
	if a, b := under(true); a != dim || b != lit {
		t.Errorf("of a light theme: %v and %v", a, b)
	}
	a, b := under(false)
	if a != dim {
		t.Errorf("the dark one became %v", a)
	}
	was, is := oklab.From(linear(lit)), oklab.From(linear(b))
	hue := func(c oklab.Lab) float64 { return math.Atan2(c.B, c.A) }
	if math.Abs(is.L-underCard) > 0.005 || math.Abs(hue(is)-hue(was)) > 0.05 {
		t.Errorf("the light one became %v: lightness %.3f, hue %.2f from %.2f", b, is.L, hue(is), hue(was))
	}
}

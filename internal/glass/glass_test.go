package glass

import (
	"image"
	"image/color"
	"math"
	"testing"

	"github.com/stevetosak/booster/internal/oklab"
)

// checks is a picture of the hardest kind: squares of black, white and full colours side by side.
func checks(w, h, size int) *image.RGBA {
	of := []color.RGBA{{0, 0, 0, 255}, {255, 255, 255, 255}, {255, 0, 0, 255}, {0, 255, 0, 255}, {0, 0, 255, 255}, {255, 255, 0, 255}}
	return painted(w, h, func(x, y int) color.RGBA { return of[(x/size+3*(y/size))%len(of)] })
}

func plain(w, h int, c color.RGBA) *image.RGBA {
	return painted(w, h, func(int, int) color.RGBA { return c })
}

func painted(w, h int, at func(x, y int) color.RGBA) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.SetRGBA(x, y, at(x, y))
		}
	}
	return img
}

// lightness of each px of a piece of glass on a ground, in OKLab.
func lightness(gl *Glass, g *Ground) []float64 {
	px := gl.On(g)
	out := make([]float64, len(px)/4)
	for i := range out {
		out[i] = oklab.From(linear(color.RGBA{px[4*i], px[4*i+1], px[4*i+2], 255})).L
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
		gl := Of(img)
		for ground, g := range map[string]*Ground{"dark": Dark, "light": Light} {
			for i, l := range lightness(gl, g) {
				if l < g.From-0.01 || l > g.To+0.01 { // 8 bits and the table move a value by less
					t.Fatalf("%s on %s: lightness %.3f at px %d, outside %v to %v", name, ground, l, i, g.From, g.To)
				}
			}
		}
	}
}

func TestTheBlurLeavesNoEdge(t *testing.T) {
	const w = 240
	l := lightness(Of(checks(w, 135, 40)), Dark)
	most := 0.0
	for i := range l {
		if i%w > 0 {
			most = math.Max(most, math.Abs(l[i]-l[i-1]))
		}
	}
	if most > 0.05 {
		t.Errorf("two px side by side differ by %.3f in lightness", most)
	}
}

// A px changes the glass as far as Reach says, and no farther.
func TestTheReach(t *testing.T) {
	const w, x = 61, 30
	dot := func(c color.RGBA) *Glass {
		return Of(painted(w, 1, func(at, _ int) color.RGBA {
			if at == x {
				return c
			}
			return color.RGBA{40, 40, 40, 255}
		}))
	}
	a, b := dot(color.RGBA{0, 0, 0, 255}), dot(color.RGBA{255, 255, 255, 255})
	for i := range w {
		reached := i >= x-Reach && i <= x+Reach
		if changed := math.Abs(float64(a.px[3*i]-b.px[3*i])) > 0.01; changed != reached {
			t.Errorf("a dot at %d changes px %d: %v, want %v", x, i, changed, reached)
		}
	}
}

// The table that On reads gives what hold gives, which it only stands for.
func TestTheTableIsTrue(t *testing.T) {
	for name, g := range map[string]*Ground{"dark": Dark, "light": Light} {
		for _, c := range []color.RGBA{{0, 0, 0, 255}, {255, 255, 255, 255}, {200, 90, 30, 255}, {12, 14, 20, 255}, {90, 120, 240, 255}, {30, 160, 110, 255}} {
			px := Of(plain(9, 9, c)).On(g)
			if want := g.Plain(c); far(px[0], want.R) || far(px[1], want.G) || far(px[2], want.B) || px[3] != 255 {
				t.Errorf("%s: %v is %v in the table, %v by itself", name, c, px[:4], want)
			}
		}
	}
}

func far(a, b uint8) bool { return math.Abs(float64(a)-float64(b)) > 3 }

func TestTwoPiecesThatLookAlike(t *testing.T) {
	grey := func(v uint8) *Glass { return Of(plain(20, 10, color.RGBA{v, v, v, 255})) }
	if !grey(100).Like(grey(101)) {
		t.Error("a step of one in 255 can be seen")
	}
	if grey(100).Like(grey(106)) || grey(100).Like(nil) || grey(100).Like(Of(plain(10, 20, color.RGBA{100, 100, 100, 255}))) {
		t.Error("a brighter piece, none, and one of another shape look alike")
	}
}

// A dark part of a picture stays darker than a bright one, or the glass would show another picture.
func TestDarkStaysDarker(t *testing.T) {
	for name, g := range map[string]*Ground{"dark": Dark, "light": Light} {
		last := -1.0
		for v := 0; v < 256; v += 5 {
			l := oklab.From(linear(g.Plain(color.RGBA{uint8(v), uint8(v), uint8(v), 255}))).L
			if l < last {
				t.Errorf("%s: grey %d is darker than the one before it", name, v)
			}
			last = l
		}
	}
}

// BenchmarkGlass is one piece over two monitors, as often as the glass can change.
func BenchmarkGlass(b *testing.B) {
	img := checks(480, 135, 20)
	for b.Loop() {
		Of(img).On(Dark)
	}
}

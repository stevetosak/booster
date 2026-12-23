package glass

import (
	"image"
	"image/color"
	"math"
	"testing"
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

func TestTheBlurLeavesNoEdge(t *testing.T) {
	const w = 240
	l := lightness(Of(checks(w, 135, 40), Clear).In(deepWater()))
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
		}), Clear)
	}
	a, b := dot(color.RGBA{0, 0, 0, 255}), dot(color.RGBA{255, 255, 255, 255})
	for i := range w {
		reached := i >= x-Reach && i <= x+Reach
		if changed := math.Abs(float64(a.px[3*i]-b.px[3*i])) > 0.01; changed != reached {
			t.Errorf("a dot at %d changes px %d: %v, want %v", x, i, changed, reached)
		}
	}
}

func TestTwoPiecesThatLookAlike(t *testing.T) {
	grey := func(v uint8) *Glass { return Of(plain(20, 10, color.RGBA{v, v, v, 255}), Clear) }
	if !grey(100).Like(grey(101)) {
		t.Error("a step of one in 255 can be seen")
	}
	if grey(100).Like(grey(106)) || grey(100).Like(nil) || grey(100).Like(Of(plain(10, 20, color.RGBA{100, 100, 100, 255}), Clear)) {
		t.Error("a brighter piece, none, and one of another shape look alike")
	}
}

// BenchmarkGlass is one piece over two monitors, as often as the glass can change.
func BenchmarkGlass(b *testing.B) {
	img, tone := checks(480, 135, 20), deepWater()
	for b.Loop() {
		Of(img, Clear).In(tone)
	}
}

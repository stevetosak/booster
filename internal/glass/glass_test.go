package glass

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"math"
	"testing"

	"github.com/stevetosak/booster/internal/oklab"
)

// checks is a picture of the hardest kind: squares of black, white and full colours side by side.
func checks(w, h, size int) image.Image {
	of := []color.RGBA{{0, 0, 0, 255}, {255, 255, 255, 255}, {255, 0, 0, 255}, {0, 255, 0, 255}, {0, 0, 255, 255}, {255, 255, 0, 255}}
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.SetRGBA(x, y, of[(x/size+3*(y/size))%len(of)])
		}
	}
	return img
}

func plain(w, h int, c color.RGBA) image.Image {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.SetRGBA(x, y, c)
		}
	}
	return img
}

func decoded(t *testing.T, gl *Glass, g Ground) image.Image {
	t.Helper()
	b, err := gl.JPEG(g)
	if err != nil {
		t.Fatal(err)
	}
	img, err := jpeg.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	return img
}

func TestTheGlassStaysInItsBandOverAnyPicture(t *testing.T) {
	pictures := map[string]image.Image{
		"white": plain(64, 40, color.RGBA{255, 255, 255, 255}), "black": plain(64, 40, color.RGBA{0, 0, 0, 255}),
		"blue": plain(64, 40, color.RGBA{0, 0, 255, 255}), "yellow": plain(64, 40, color.RGBA{255, 255, 0, 255}),
		"large checks": checks(640, 400, 160), "small checks": checks(640, 400, 8),
	}
	for name, img := range pictures {
		gl := Of(img)
		for ground, g := range map[string]Ground{"dark": Dark, "light": Light} {
			out := decoded(t, gl, g)
			for y := range out.Bounds().Dy() {
				for x := range out.Bounds().Dx() {
					// JPEG moves a value by a few steps of 255.
					if l := oklab.From(linear(out.At(x, y))).L; l < g.From-0.02 || l > g.To+0.02 {
						t.Fatalf("%s on %s: lightness %.3f at %d,%d, outside %v to %v", name, ground, l, x, y, g.From, g.To)
					}
				}
			}
		}
	}
}

func TestTheBlurLeavesNoEdge(t *testing.T) {
	out := decoded(t, Of(checks(640, 400, 40)), Dark)
	most := 0.0
	for y := range out.Bounds().Dy() {
		for x := 1; x < out.Bounds().Dx(); x++ {
			most = math.Max(most, math.Abs(oklab.From(linear(out.At(x, y))).L-oklab.From(linear(out.At(x-1, y))).L))
		}
	}
	if most > 0.02 {
		t.Errorf("two px side by side differ by %.3f in lightness", most)
	}
}

func TestTheGlassKeepsThePicturesShape(t *testing.T) {
	for _, c := range []struct{ w, h, want int }{{1920, 1080, 180}, {1080, 1920, 569}, {5120, 1440, 90}, {40, 40, 320}, {4000, 3, 1}} {
		if gl := Of(plain(c.w, c.h, color.RGBA{90, 120, 60, 255})); gl.w != Width || gl.h != c.want {
			t.Errorf("%dx%d became %dx%d, want %dx%d", c.w, c.h, gl.w, gl.h, Width, c.want)
		}
	}
}

// A dark part of a picture stays darker than a bright one, or the glass would show another picture.
func TestDarkStaysDarker(t *testing.T) {
	for name, g := range map[string]Ground{"dark": Dark, "light": Light} {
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

func BenchmarkOf(b *testing.B) {
	img := checks(640, 400, 40)
	for b.Loop() {
		gl := Of(img)
		if _, err := gl.JPEG(Dark); err != nil {
			b.Fatal(err)
		}
	}
}

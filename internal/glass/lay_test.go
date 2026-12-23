package glass

import (
	"image"
	"image/color"
	"testing"
)

var (
	red, green, blue, grey = color.RGBA{250, 0, 0, 255}, color.RGBA{0, 250, 0, 255}, color.RGBA{0, 0, 250, 255}, color.RGBA{90, 90, 90, 255}
	left, right            = image.Rect(0, 0, 160, 80), image.Rect(160, 40, 320, 120)
)

// flag has red, green and blue side by side, each a third.
func flag(w, h int) image.Image {
	return painted(w, h, func(x, _ int) color.RGBA { return []color.RGBA{red, green, blue}[3*x/w] })
}

func TestThePictureLiesAsTheDesktopLaysIt(t *testing.T) {
	type px struct{ x, y int } // of the desktop
	for _, c := range []struct {
		name string
		fit  Fit
		size image.Point
		want map[px]color.RGBA
	}{
		{"one that covers loses its sides", Cover, image.Pt(480, 80), map[px]color.RGBA{{0, 0}: green, {152, 72}: green}},
		{"each monitor has it for itself", Cover, image.Pt(160, 80), map[px]color.RGBA{{0, 0}: red, {80, 40}: green, {152, 0}: blue, {160, 40}: red, {312, 112}: blue}},
		{"one that is contained leaves the colour", Contain, image.Pt(480, 80), map[px]color.RGBA{{0, 0}: grey, {0, 40}: red, {80, 40}: green, {152, 40}: blue, {80, 72}: grey}},
		{"one that is stretched", Stretch, image.Pt(30, 900), map[px]color.RGBA{{0, 0}: red, {80, 72}: green, {152, 0}: blue}},
		{"one in the middle", Center, image.Pt(48, 16), map[px]color.RGBA{{40, 40}: grey, {56, 32}: red, {72, 32}: green, {88, 40}: blue, {80, 8}: grey}},
		{"tiles", Tile, image.Pt(48, 16), map[px]color.RGBA{{0, 0}: red, {16, 8}: green, {32, 64}: blue, {48, 0}: red, {160, 40}: red}},
		{"one that spans", Span, image.Pt(320, 120), map[px]color.RGBA{{0, 0}: red, {152, 0}: green, {160, 40}: green, {312, 112}: blue}},
		{"none", None, image.Pt(320, 120), map[px]color.RGBA{{0, 0}: grey, {312, 112}: grey}},
	} {
		out := Paper{Colour: grey, Fit: c.fit, Picture: flag(96, 32), Size: c.size}.Lay([]image.Rectangle{left, right}, 8)
		if out.Rect != image.Rect(0, 0, 40, 15) {
			t.Fatalf("%s: the ground is %v", c.name, out.Rect)
		}
		for at, want := range c.want {
			if got := out.RGBAAt(at.x/8, at.y/8); got != want {
				t.Errorf("%s: %v at %v, want %v", c.name, got, at, want)
			}
		}
	}
}

func TestAMonitorLeftOfTheFirstHasItsPlace(t *testing.T) {
	out := Paper{Colour: grey, Fit: Stretch, Picture: flag(96, 32), Size: image.Pt(96, 32)}.Lay([]image.Rectangle{image.Rect(-160, -8, 0, 72)}, 8)
	if out.Rect != image.Rect(-20, -1, 0, 9) || out.RGBAAt(-20, -1) != red || out.RGBAAt(-1, 8) != blue {
		t.Errorf("%v with %v and %v", out.Rect, out.RGBAAt(-20, -1), out.RGBAAt(-1, 8))
	}
}

func TestAWindowCoversTheDesktop(t *testing.T) {
	ground := image.NewRGBA(image.Rect(-2, 0, 4, 1))
	for x := -2; x < 4; x++ {
		ground.SetRGBA(x, 0, color.RGBA{100, 200, 0, 255})
	}
	windows := image.NewRGBA(image.Rect(-1, 0, 9, 1)) // it can be larger than the ground
	windows.SetRGBA(0, 0, color.RGBA{255, 255, 255, 255})
	windows.SetRGBA(1, 0, color.RGBA{0, 0, 0, 255})
	windows.SetRGBA(2, 0, color.RGBA{128, 128, 128, 128}) // half of a white one
	Stand(ground, windows)
	for x, want := range map[int]color.RGBA{
		-2: {100, 200, 0, 255}, -1: {100, 200, 0, 255}, // no window
		0: {255, 255, 255, 255}, 1: {0, 0, 0, 255}, 2: {178, 228, 128, 255},
	} {
		if got := ground.RGBAAt(x, 0); far(got.R, want.R) || far(got.G, want.G) || far(got.B, want.B) || got.A != 255 {
			t.Errorf("at %d: %v, want %v", x, got, want)
		}
	}
}

func far(a, b uint8) bool { return max(a, b)-min(a, b) > 1 }

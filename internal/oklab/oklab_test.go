package oklab

import (
	"math"
	"testing"
)

func near(a, b, by float64) bool { return math.Abs(a-b) <= by }

// The values are those of the CSS Color specification's own examples.
func TestKnownColours(t *testing.T) {
	for _, c := range []struct {
		name    string
		rgb     RGB
		l, a, b float64
	}{
		{"white", RGB{1, 1, 1}, 1, 0, 0},
		{"black", RGB{0, 0, 0}, 0, 0, 0},
		{"red", RGB{1, 0, 0}, 0.62796, 0.22486, 0.12585},
		{"lime", RGB{0, 1, 0}, 0.86644, -0.23389, 0.17950},
		{"blue", RGB{0, 0, 1}, 0.45201, -0.03246, -0.31153},
	} {
		got := From(c.rgb)
		if !near(got.L, c.l, 1e-4) || !near(got.A, c.a, 1e-4) || !near(got.B, c.b, 1e-4) {
			t.Errorf("%s: %+v, want %v %v %v", c.name, got, c.l, c.a, c.b)
		}
		back := got.RGB()
		for i := range back {
			if !near(back[i], c.rgb[i], 1e-4) {
				t.Errorf("%s comes back as %v", c.name, back)
			}
		}
	}
}

func TestEncodedUndoesLinear(t *testing.T) {
	for i := range 256 {
		v := float64(i) / 255
		if got := Encoded(Linear(v)); !near(got, v, 1e-9) {
			t.Fatalf("%d of 255 comes back as %v", i, got*255)
		}
	}
	if Encoded(-1) != 0 || !near(Encoded(2), 1, 1e-9) {
		t.Error("a part outside 0 to 1 is not held")
	}
}

func TestPolar(t *testing.T) {
	if c := Polar(0.5, 0.1, 90); !near(c.A, 0, 1e-9) || !near(c.B, 0.1, 1e-9) {
		t.Errorf("hue 90 lies on B, got %+v", c)
	}
	if Polar(0.7, 0.4, 150).RGB().Shown() {
		t.Error("a colour far outside sRGB counts as shown")
	}
}

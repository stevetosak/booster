package behind

import (
	"image"
	"reflect"
	"testing"

	"github.com/jezek/xgb/xproto"
)

func rect(x, y, w, h int) image.Rectangle { return image.Rect(x, y, x+w, y+h) }

// solid is a window that nothing shows through, clear one that shows what lies behind it.
func solid(id xproto.Window, at image.Rectangle) lying {
	return lying{window: id, at: at, solid: []image.Rectangle{at}}
}
func clear(id xproto.Window, at image.Rectangle) lying { return lying{window: id, at: at} }

func names(windows []lying) (out []int) {
	for _, w := range windows {
		out = append(out, int(w.window))
	}
	return out
}

func TestOnlyWhatShowsIsTaken(t *testing.T) {
	screen := rect(0, 0, 1000, 800)
	for name, c := range map[string]struct {
		stack   []lying
		in      image.Rectangle
		want    []int
		covered bool
	}{
		"nothing":                             {nil, screen, nil, false},
		"one beside another":                  {[]lying{solid(1, rect(0, 0, 400, 800)), solid(2, rect(400, 0, 600, 800))}, screen, []int{1, 2}, true},
		"one all under another":               {[]lying{solid(1, rect(10, 10, 100, 100)), solid(2, rect(0, 0, 200, 200))}, screen, []int{2}, false},
		"one under two that cover it in part": {[]lying{solid(1, rect(0, 0, 200, 100)), solid(2, rect(0, 0, 100, 100)), solid(3, rect(100, 0, 100, 100))}, screen, []int{2, 3}, false},
		"one that shows between two":          {[]lying{solid(1, rect(0, 0, 200, 100)), solid(2, rect(0, 0, 99, 100)), solid(3, rect(100, 0, 100, 100))}, screen, []int{1, 2, 3}, false},
		"one under glass":                     {[]lying{solid(1, rect(0, 0, 200, 100)), clear(2, screen)}, screen, []int{1, 2}, false},
		"one outside":                         {[]lying{solid(1, rect(500, 500, 100, 100)), solid(2, rect(0, 0, 50, 50))}, rect(0, 0, 200, 200), []int{2}, false},
		"what lies under a covered place":     {[]lying{solid(1, screen), solid(2, rect(-10, -10, 2000, 2000))}, rect(100, 100, 50, 50), []int{2}, true},
	} {
		seen, covered := showing(c.stack, c.in)
		if got := names(seen); !reflect.DeepEqual(got, c.want) || covered != c.covered {
			t.Errorf("%s: %v and covered %v, want %v and %v", name, got, covered, c.want, c.covered)
		}
	}
}

func TestAWindowSaysWhichPartsAreSolid(t *testing.T) {
	word := func(v int32) []byte { return []byte{byte(v), byte(v >> 8), byte(v >> 16), byte(v >> 24)} }
	var value []byte
	for _, v := range []int32{26, 26, 900, 600, -4, 0, 10, 10, 7} { // two parts, and a word that ends too soon
		value = append(value, word(v)...)
	}
	want := []image.Rectangle{rect(126, 76, 900, 600), rect(96, 50, 10, 10)}
	if got := regionOf(value, image.Pt(100, 50)); !reflect.DeepEqual(got, want) {
		t.Errorf("%v, want %v", got, want)
	}
	if got := regionOf(nil, image.Pt(100, 50)); got != nil {
		t.Errorf("a window that says nothing has %v", got)
	}
}

func TestAPictureOfTheServerHasItsColours(t *testing.T) {
	img := pictureOf([]byte{1, 2, 3, 255, 0, 0, 0, 0}, rect(-1, 5, 2, 1))
	if c := img.RGBAAt(-1, 5); c.R != 3 || c.G != 2 || c.B != 1 || c.A != 255 {
		t.Errorf("the first px is %v", c)
	}
	if c := img.RGBAAt(0, 5); c.A != 0 {
		t.Errorf("a px with no window is %v, want see-through", c)
	}
}

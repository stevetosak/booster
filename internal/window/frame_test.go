package window

import (
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/glass"
)

func TestTheWindowsButtonsFollowTheDesktop(t *testing.T) {
	for layout, want := range map[string][2][]string{
		":minimize,maximize,close":              {nil, {"minimize", "maximize", "close"}},
		"close,minimize,maximize:":              {{"close", "minimize", "maximize"}, nil},
		"appmenu:close":                         {nil, {"close"}},
		"icon,menu : minimize , close, spacer,": {nil, {"minimize", "close"}},
		"":                                      {nil, nil},
	} {
		if left, right := buttonsOf(layout); !reflect.DeepEqual([2][]string{left, right}, want) {
			t.Errorf("%q: %v and %v, want %v", layout, left, right, want)
		}
	}
}

func TestADoubleClickFollowsTheDesktop(t *testing.T) {
	for action, want := range map[string]string{"toggle-maximize": "maximize", "": "maximize", "minimize": "minimize", "none": "none", "toggle-shade": "none"} {
		if got := doubleClickOf(action); got != want {
			t.Errorf("%q does %q, want %q", action, got, want)
		}
	}
}

func TestThePicturesFile(t *testing.T) {
	dir := t.TempDir()
	put := func(name, text string) string {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		return "file://" + p
	}
	still := put("still.xml", `<background><starttime><year>2026</year></starttime><static><duration>8</duration><file>/pictures/day.jpg</file></static><static><file>/pictures/night.jpg</file></static></background>`)
	sized := put("sized.xml", `<background><static><file>
		<size width="1920" height="1200">/pictures/wide.png</size><size width="1280" height="1024">/pictures/tall.png</size>
	</file></static></background>`)
	none := put("none.xml", `<background><static><duration>8</duration></static></background>`)
	for uri, want := range map[string]string{
		"file:///usr/share/backgrounds/Two%20words.jpg": "/usr/share/backgrounds/Two words.jpg",
		"/home/me/plain.png":                            "/home/me/plain.png",
		still:                                           "/pictures/day.jpg", sized: "/pictures/wide.png",
	} {
		if got, err := pictureFile(uri); err != nil || got != want {
			t.Errorf("%s: %q, %v, want %q", uri, got, err, want)
		}
	}
	for _, uri := range []string{"", "https://example.org/a.jpg", none, "file://" + dir + "/gone.xml"} {
		if got, err := pictureFile(uri); err == nil {
			t.Errorf("%q gave %q, want a fault", uri, got)
		}
	}
}

func TestThePageGetsTheFrame(t *testing.T) {
	f := newFrame(func(frameState) {})
	h := assets(Options{Locate: func() (core.Info, error) { return core.Info{}, nil }}, f, http.NotFoundHandler())
	state := func() (s frameState) {
		t.Helper()
		w := get(t, h, http.MethodGet, "/frame.json")
		if err := json.Unmarshal(w.Body.Bytes(), &s); err != nil || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("frame.json: %v, %q", err, w.Body)
		}
		return s
	}
	if s := state(); s.Own || s.N != 0 {
		t.Errorf("before anything: %+v, want a frame that is the system's", s)
	}
	f.change(func(s *frameState) { s.Own, s.Glass, s.Right = true, true, []string{"close"} })
	if s := state(); !reflect.DeepEqual(s, frameState{N: 1, Own: true, Glass: true, Right: []string{"close"}}) {
		t.Errorf("then: %+v", s)
	}
}

// What floats over the page can be a piece of the window's glass only with a
// picture of it.
func TestThePageGetsTheGlassBelowIt(t *testing.T) {
	f := newFrame(func(frameState) {})
	h := assets(Options{Locate: func() (core.Info, error) { return core.Info{}, nil }}, f, http.NotFoundHandler())
	if w := get(t, h, http.MethodGet, "/glass.png"); w.Code != http.StatusNotFound {
		t.Errorf("of a window that draws no glass: %d", w.Code)
	}
	var glass *image.RGBA
	f.liesOn(func() *image.RGBA { return glass })
	if w := get(t, h, http.MethodGet, "/glass.png"); w.Code != http.StatusNotFound {
		t.Errorf("before the first glass: %d", w.Code)
	}
	glass = image.NewRGBA(image.Rect(0, 0, 3, 2))
	glass.SetRGBA(2, 1, color.RGBA{10, 20, 30, 255})
	w := get(t, h, http.MethodGet, "/glass.png?1")
	img, err := png.Decode(w.Body)
	if err != nil || w.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("glass.png: %v, %v", err, w.Header())
	}
	if got := color.RGBAModel.Convert(img.At(2, 1)); img.Bounds() != glass.Bounds() || got != glass.At(2, 1) {
		t.Errorf("glass.png: %v with %v in its corner", img.Bounds(), got)
	}
}

// A window that grows changes hundreds of times a second. The page gets as many
// of those states as it takes, and always the last.
func TestThePageGetsTheNewestState(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var got []int
		f := newFrame(func(s frameState) {
			time.Sleep(10 * time.Millisecond)
			got = append(got, s.N)
		})
		for range 100 {
			f.change(func(*frameState) {})
			time.Sleep(time.Millisecond)
		}
		time.Sleep(time.Second)
		synctest.Wait()
		if len(got) > 15 || got[len(got)-1] != 100 {
			t.Errorf("the page got %d states of 100, the last %d", len(got), got[len(got)-1])
		}
		close(f.changed)
	})
}

func TestTheDesktopsOwnColour(t *testing.T) {
	for s, want := range map[string]color.Color{"#2c001e": color.RGBA{0x2c, 0, 0x1e, 255}, "#2c2c00001e1e": color.RGBA{0x2c, 0, 0x1e, 255}, "": color.Black, "#zz0000": color.Black, "purple": color.Black} {
		if got := colourOf(s); got != want {
			t.Errorf("%q: %v, want %v", s, got, want)
		}
	}
}

func TestEachOptionOfThePictureHasAFit(t *testing.T) {
	for _, option := range strings.Fields("zoom scaled stretched centered wallpaper spanned") {
		if fitOf(option) == glass.None {
			t.Errorf("%s has no fit", option)
		}
	}
	if fitOf("none") != glass.None {
		t.Error("none is no picture")
	}
}

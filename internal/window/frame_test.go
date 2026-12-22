package window

import (
	"encoding/json"
	"image/color"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stevetosak/booster/internal/core"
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

func TestThePageGetsTheFrameAndItsGlass(t *testing.T) {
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
	f.change(func(s *frameState) { s.Own, s.At = true, &point{X: 40, Y: 60} })
	f.show(&picture{Dark: "/glass/1/dark.jpg", Light: "/glass/1/light.jpg", Fit: "cover"}, map[string][]byte{"/glass/1/dark.jpg": []byte("dark"), "/glass/1/light.jpg": []byte("light")})
	if s := state(); !s.Own || s.N != 2 || *s.At != (point{40, 60}) || s.Picture.Fit != "cover" {
		t.Errorf("then: %+v", s)
	}
	if w := get(t, h, http.MethodGet, "/glass/1/light.jpg"); w.Body.String() != "light" || w.Header().Get("Content-Type") != "image/jpeg" {
		t.Errorf("the light glass: %d %q", w.Code, w.Body)
	}
	f.show(nil, nil)
	if w := get(t, h, http.MethodGet, "/glass/1/light.jpg"); w.Code != http.StatusNotFound || state().Picture != nil {
		t.Errorf("a glass that is gone: %d", w.Code)
	}
}

// A window that moves changes hundreds of times a second. The page gets few of
// those states, and always the last.
func TestThePageGetsTheNewestStateAtItsPace(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var got []int
		f := newFrame(func(s frameState) { got = append(got, s.At.X) })
		for x := range 100 {
			f.change(func(s *frameState) { s.At = &point{X: x} })
			time.Sleep(time.Millisecond)
		}
		time.Sleep(time.Second)
		synctest.Wait()
		if len(got) > 15 || got[len(got)-1] != 99 {
			t.Errorf("the page got %d states of 100 in 100 ms, the last %d", len(got), got[len(got)-1])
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
	if got := hex(color.RGBA{1, 0xab, 0xff, 255}); got != "#01abff" {
		t.Errorf("hex gives %s", got)
	}
}

func TestEachOptionOfThePictureHasAFit(t *testing.T) {
	for _, option := range strings.Fields("zoom scaled stretched centered wallpaper spanned") {
		if fitOf(option) == "" {
			t.Errorf("%s has no fit", option)
		}
	}
	if fitOf("none") != "" {
		t.Error("none is no picture")
	}
}

package window

import (
	"context"
	"image"
	"image/color"
	"slices"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stevetosak/booster/internal/glass"
)

func grey(v uint8) *glass.Glass {
	return glass.Of(filled(image.Rect(0, 0, 8, 4), color.RGBA{v, v, v, 255}), glass.Clear)
}

func greens(px []uint32) []int {
	out := make([]int, len(px))
	for i, v := range px {
		out[i] = int(v >> 8 & 255)
	}
	return out
}

func TestANewLightComesInSoftly(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var drawn []uint32 // the first px of each picture
		p := newPane(func(px []uint32, columns int, at box) {
			if len(px) != 32 || columns != 8 || at != (box{X: 5, Width: 64, Height: 32}) {
				t.Errorf("%d px in rows of %d, of %v", len(px), columns, at)
			}
			drawn = append(drawn, px[0])
		})
		ctx, end := context.WithCancel(t.Context())
		go p.run(ctx)
		at := box{X: 5, Width: 64, Height: 32}
		for i, change := range []func(){
			func() { p.show(grey(200), at) },
			func() { p.in(glass.NewTone(false, color.NRGBA{B: 90, A: 90}, glass.Standard)) },
			func() { p.show(grey(0), at) },
			p.shows,
		} {
			change()
			synctest.Wait()
			if len(drawn) != i+1 {
				t.Fatalf("%d pictures after %d changes that nobody sees, want one for each", len(drawn), i+1)
			}
		}
		drawn = drawn[len(drawn)-1:]
		p.show(grey(255), at)
		time.Sleep(time.Second)
		synctest.Wait()
		g := greens(drawn)
		if !slices.IsSorted(g) || len(g) < 10 || g[1]-g[0] > (g[len(g)-1]-g[0])/3 {
			t.Errorf("from black to white: %v, want many small steps up", g)
		}
		if want := packed(grey(255).In(p.next.tone))[0]; drawn[len(drawn)-1] != want {
			t.Errorf("it ends at %06x, want %06x", drawn[len(drawn)-1], want)
		}
		before := len(drawn)
		time.Sleep(time.Minute)
		if len(drawn) != before {
			t.Errorf("%d pictures while nothing changes", len(drawn)-before)
		}
		p.show(grey(0), box{X: 5, Width: 64, Height: 32})
		p.in(glass.NewTone(true, color.NRGBA{}, glass.Standard))
		time.Sleep(2 * time.Second)
		synctest.Wait()
		if g := greens(drawn[before:]); len(g) < 20 || g[len(g)-1] < 180 {
			t.Errorf("a theme for dark words: %v, want a slow way to a bright glass", g)
		}
		end()
		synctest.Wait()
	})
}

func TestThePageTellsTheTone(t *testing.T) {
	white := color.RGBA{255, 255, 255, 255}
	for _, c := range []struct {
		data    any
		want    *glass.Tone
		through float64
	}{
		{map[string]any{"light": false, "tint": "#0b2a4580", "through": 0.25}, glass.NewTone(false, color.NRGBA{0x0b, 0x2a, 0x45, 0x80}, 0.25), 0.25},
		{map[string]any{"light": true, "tint": "#f0f4f8"}, glass.NewTone(true, color.NRGBA{0xf0, 0xf4, 0xf8, 255}, glass.Standard), glass.Standard},
	} {
		got, through, err := toneOf(c.data)
		if err != nil || through != c.through || got.Of(white) != c.want.Of(white) || got.Of(color.Black) != c.want.Of(color.Black) {
			t.Errorf("%v: %v, %v through, over white %v, want %v", c.data, err, through, got.Of(white), c.want.Of(white))
		}
	}
	for _, data := range []any{nil, "dark", map[string]any{"tint": "red"}, map[string]any{"tint": "#12"}} {
		if _, _, err := toneOf(data); err == nil {
			t.Errorf("%v is a tone", data)
		}
	}
}

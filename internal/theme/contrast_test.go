package theme

import (
	"fmt"
	"image/color"
	"math"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/stevetosak/booster/internal/glass"
	"github.com/stevetosak/booster/internal/oklab"
)

// paint is a colour as the page mixes it: sRGB, each part from 0 to 1, and its alpha.
type paint struct {
	rgb   [3]float64
	alpha float64
}

var (
	oklchForm = regexp.MustCompile(`^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: / ([\d.]+))?\)$`)
	rgbForm   = regexp.MustCompile(`^rgb\((\d+) (\d+) (\d+) / ([\d.]+)\)$`)
)

// read takes a colour of a preset, with turn degrees added to its hue.
func read(t *testing.T, css string, turn float64) paint {
	t.Helper()
	num := func(s string) float64 {
		if s == "" {
			return 1
		}
		v, err := strconv.ParseFloat(s, 64)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	if m := oklchForm.FindStringSubmatch(css); m != nil {
		p := paint{alpha: num(m[4])}
		for i, v := range oklab.Polar(num(m[1]), num(m[2]), num(m[3])+turn).RGB() {
			p.rgb[i] = oklab.Encoded(v)
		}
		return p
	}
	if m := rgbForm.FindStringSubmatch(css); m != nil {
		return paint{rgb: [3]float64{num(m[1]) / 255, num(m[2]) / 255, num(m[3]) / 255}, alpha: num(m[4])}
	}
	t.Fatalf("%q is in no form that this test reads", css)
	return paint{}
}

// over puts p on an opaque ground.
func (p paint) over(ground [3]float64) (out [3]float64) {
	for i := range out {
		out[i] = p.rgb[i]*p.alpha + ground[i]*(1-p.alpha)
	}
	return out
}

func luminance(c [3]float64) float64 {
	return 0.2126*oklab.Linear(c[0]) + 0.7152*oklab.Linear(c[1]) + 0.0722*oklab.Linear(c[2])
}

// contrast is WCAG's ratio of two opaque colours.
func contrast(a, b [3]float64) float64 {
	x, y := luminance(a), luminance(b)
	return (math.Max(x, y) + 0.05) / (math.Min(x, y) + 0.05)
}

// grounds are what can lie behind a word on the glass of a theme: every kind
// of light behind it in the theme's tone, with each light of the theme at its
// brightest and away, and under the grain, whose mean is a grey of 1.6 %.
func grounds(t *testing.T, th Theme, turn float64) [][3]float64 {
	t.Helper()
	of := func(role string) paint {
		if css, ok := th.Agent[role]; ok {
			return read(t, css, turn)
		}
		return read(t, th.Glass[role], 0)
	}
	tint := of("tint")
	part := func(v float64) uint8 { return uint8(math.Round(255 * v)) }
	tone := glass.NewTone(th.Ground == "light", color.NRGBA{part(tint.rgb[0]), part(tint.rgb[1]), part(tint.rgb[2]), part(tint.alpha)})
	grain := paint{rgb: [3]float64{0.5, 0.5, 0.5}, alpha: 0.016}
	var out [][3]float64
	for i := range 27 {
		part := func(n int) uint8 { return []uint8{0, 128, 255}[n%3] }
		c := tone.Of(color.RGBA{part(i), part(i / 3), part(i / 9), 255})
		held := [3]float64{float64(c.R) / 255, float64(c.G) / 255, float64(c.B) / 255}
		for _, ground := range [][3]float64{held, of("light-a").over(held), of("light-b").over(held)} {
			out = append(out, grain.over(ground))
		}
	}
	return out
}

// What is read on the glass stays readable over any desktop picture, in each
// theme and for each Agent's colour: 4.5:1 for words, and 4:1 on the row under
// the pointer and on the chosen one; 3:1 for marks and for the edge of a field.
func TestTheGlassIsReadableOverAnyDesktop(t *testing.T) {
	words := []string{"ink", "ink-2", "muted", "faint", "accent", "waiting-text", "ok", "stop", "git-modified", "git-untracked"}
	marks := []string{"working", "waiting", "idle", "edge"}
	s, _ := open(t)
	for _, th := range s.State().Themes {
		turns := []float64{0}
		if len(th.Agent) > 0 {
			for h := 15.0; h < 360; h += 15 {
				turns = append(turns, h)
			}
		}
		least := map[string]float64{}
		for _, turn := range turns {
			for _, ground := range grounds(t, th, turn) {
				note := func(role, on string, behind [3]float64) {
					p := read(t, th.Glass[role], 0)
					if css, ok := th.Agent[role]; ok {
						p = read(t, css, turn)
					}
					key := role + on
					if v, seen := least[key]; !seen || contrast(p.over(behind), behind) < v {
						least[key] = contrast(p.over(behind), behind)
					}
				}
				for _, role := range words {
					note(role, "", ground)
					note(role, " under the pointer", read(t, th.Glass["hover"], 0).over(ground))
					if role != "faint" { // on a chosen row the page writes hints in muted (frame.css)
						note(role, " chosen", read(t, th.Glass["on"], 0).over(ground))
					}
				}
				for _, role := range marks {
					note(role, "", ground)
				}
			}
		}
		hold := func(role, on string, want float64) {
			if got, ok := least[role+on]; ok && got < want {
				t.Errorf("%s: %s%s has %.2f:1, want %.1f:1", th.ID, role, on, got, want)
			}
		}
		for _, role := range words {
			hold(role, "", 4.5)
			hold(role, " under the pointer", 4)
			hold(role, " chosen", 4)
		}
		for _, role := range marks {
			if th.Ground == "light" && role == "waiting" {
				continue // amber that is dark enough for white glass is brown, so its mark has a ring in waiting-text there
			}
			hold(role, "", 3)
		}
		if testing.Verbose() {
			t.Log(th.ID, summary(least, words))
		}
	}
}

// wellRoles are what the page writes and marks in the well.
var wellRoles = []string{"ink", "ink-2", "muted", "faint", "accent", "working", "waiting", "ok", "stop", "unsaved", "git-modified", "git-untracked"}

// well is the colour of a preset's well before the glass shows through it.
func well(t *testing.T, th Theme) paint {
	t.Helper()
	if css := presets[th.ID].Glass["well"]; css != "" {
		return read(t, css, 0)
	}
	p := read(t, th.Colors["paper-deep"], 0)
	p.alpha = wellStrength / 100.0
	return p
}

// The well is smoked glass, and what rises in it is a plate of the ink's light
// (tokens.css). Words stay readable on it over any desktop too: 4.5:1, and 4:1
// on a plate for what is read there, such as a card, a row under the pointer
// and the chosen one.
func TestTheWellIsReadableOverAnyDesktop(t *testing.T) {
	plates := map[string]float64{"": 0, " on a card": 0.06, " under the pointer": 0.09, " chosen": 0.13}
	s, _ := open(t)
	for _, th := range s.State().Themes {
		ink := read(t, th.Colors["ink"], 0)
		least := map[string]float64{}
		for _, glass := range grounds(t, th, 0) {
			bare := well(t, th).over(glass)
			for plate, part := range plates {
				ground := paint{rgb: ink.rgb, alpha: part}.over(bare)
				for _, role := range wellRoles {
					if got := contrast(read(t, th.Colors[role], 0).rgb, ground); least[role+plate] == 0 || got < least[role+plate] {
						least[role+plate] = got
					}
				}
				for name, css := range th.Syntax {
					if got := contrast(read(t, css, 0).rgb, ground); plate == "" && (least[name] == 0 || got < least[name]) {
						least[name] = got
					}
				}
			}
		}
		for what, got := range least {
			want := 4.5
			if strings.Contains(what, " ") {
				want = 4
			}
			if strings.HasPrefix(what, "faint ") && !strings.HasSuffix(what, "card") {
				continue // a hint on a lit row takes the quiet ink
			}
			if got < want {
				t.Errorf("%s: %s in the well has %.2f:1, want %.1f:1", th.ID, what, got, want)
			}
		}
		if testing.Verbose() {
			t.Log(th.ID, summary(least, wellRoles))
		}
	}
}

// The same on what is solid: a popup, a dialog and the island.
func TestThePopupsAreReadable(t *testing.T) {
	s, _ := open(t)
	for _, th := range s.State().Themes {
		solid := func(role string) [3]float64 { return read(t, th.Colors[role], 0).rgb }
		for _, role := range wellRoles {
			for ground, want := range map[string]float64{"paper-deep": 4.5, "paper": 4.5, "paper-2": 4.5, "paper-3": 3.8} {
				if got := contrast(solid(role), solid(ground)); got < want {
					t.Errorf("%s: %s on %s has %.2f:1, want %.1f:1", th.ID, role, ground, got, want)
				}
			}
		}
		for _, on := range []string{"accent", "waiting"} {
			if got := contrast(solid(on+"-ink"), solid(on)); got < 7 {
				t.Errorf("%s: text on %s has %.2f:1, want 7:1", th.ID, on, got)
			}
			if got := contrast(read(t, th.Glass[on+"-ink"], 0).rgb, read(t, th.Glass[on], 0).rgb); got < 4.5 {
				t.Errorf("%s: text on %s on the glass has %.2f:1, want 4.5:1", th.ID, on, got)
			}
		}
		for _, ground := range []string{"paper-deep", "paper", "paper-2"} {
			if got := contrast(solid("edge"), solid(ground)); got < 3 {
				t.Errorf("%s: the edge of a field on %s has %.2f:1, want 3:1", th.ID, ground, got)
			}
		}
		for name, css := range th.Syntax {
			if got := contrast(read(t, css, 0).rgb, solid("paper")); got < 4.5 {
				t.Errorf("%s: %s in the code has %.2f:1, want 4.5:1", th.ID, name, got)
			}
		}
	}
}

func summary(least map[string]float64, roles []string) string {
	out := ""
	for _, r := range roles {
		out += fmt.Sprintf("%s %.2f ", r, least[r])
	}
	return out
}

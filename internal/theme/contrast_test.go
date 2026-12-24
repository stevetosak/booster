package theme

import (
	"image"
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

// shares are how much of what lies behind may show through the window, and the
// least contrast that a word has then over any desktop, also on a lit row or a
// card. More than the standard is the Operator's choice, and the setting says
// what it costs; the clearest glass still leaves a word what WCAG asks of a
// large one.
var shares = []struct{ through, word, lit float64 }{
	{0, 4.5, 4}, {glass.Standard / 2, 4.5, 4}, {glass.Standard, 4.5, 4}, {1, 3, 0},
}

// grounds are what can lie behind a word on the glass of a theme: every kind
// of light behind it in the theme's tone, with each light of the theme at its
// brightest and away, and under the grain, whose mean is a grey of 1.6 %. made
// is what else is made of the tone's glass.
func grounds(t *testing.T, th Theme, turn, through float64, made ...func(*glass.Tone, *image.RGBA)) [][3]float64 {
	t.Helper()
	of := func(role string) paint {
		if css, ok := th.Agent[role]; ok {
			return read(t, css, turn)
		}
		return read(t, th.Glass[role], 0)
	}
	tint := of("tint")
	part := func(v float64) uint8 { return uint8(math.Round(255 * v)) }
	tone := glass.NewTone(th.Ground == "light", color.NRGBA{part(tint.rgb[0]), part(tint.rgb[1]), part(tint.rgb[2]), part(tint.alpha)}, through)
	grain := paint{rgb: [3]float64{0.5, 0.5, 0.5}, alpha: 0.016}
	var out [][3]float64
	for i := range 27 {
		part := func(n int) uint8 { return []uint8{0, 128, 255}[n%3] }
		px := image.NewRGBA(image.Rect(0, 0, 1, 1))
		px.SetRGBA(0, 0, tone.Of(color.RGBA{part(i), part(i / 3), part(i / 9), 255}))
		for _, make := range made {
			make(tone, px)
		}
		c := px.RGBAAt(0, 0)
		held := [3]float64{float64(c.R) / 255, float64(c.G) / 255, float64(c.B) / 255}
		for _, ground := range [][3]float64{held, of("light-a").over(held), of("light-b").over(held)} {
			out = append(out, grain.over(ground))
		}
	}
	return out
}

// What the page writes on the glass, and what it marks there.
var (
	glassWords = []string{"ink", "ink-2", "muted", "faint", "accent", "waiting-text", "ok", "stop", "git-modified", "git-untracked"}
	glassMarks = []string{"working", "waiting", "idle", "edge"}
)

// turns are the hues of the Agents, where the theme takes them.
func turns(th Theme) []float64 {
	out := []float64{0}
	if len(th.Agent) > 0 {
		for h := 15.0; h < 360; h += 15 {
			out = append(out, h)
		}
	}
	return out
}

// onTheGlass is the least contrast of each word and mark on the glass of a
// theme, over any desktop and for each Agent's colour. A word has it on the
// row under the pointer and on the chosen one too.
func onTheGlass(t *testing.T, th Theme, through float64) map[string]float64 {
	t.Helper()
	least := map[string]float64{}
	for _, turn := range turns(th) {
		for _, ground := range grounds(t, th, turn, through) {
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
			for _, role := range glassWords {
				note(role, "", ground)
				note(role, " under the pointer", read(t, th.Glass["hover"], 0).over(ground))
				if role != "faint" { // on a chosen row the page writes hints in muted (frame.css)
					note(role, " chosen", read(t, th.Glass["on"], 0).over(ground))
				}
			}
			for _, role := range glassMarks {
				note(role, "", ground)
			}
		}
	}
	return least
}

// What is read on the glass stays readable over any desktop picture. A mark and
// the edge of a field have 3:1 up to the standard.
func TestTheGlassIsReadableOverAnyDesktop(t *testing.T) {
	s, _ := open(t)
	for _, th := range s.State().Themes {
		for _, share := range shares {
			least := onTheGlass(t, th, share.through)
			hold := func(role, on string, want float64) {
				if got, ok := least[role+on]; ok && got < want {
					t.Errorf("%s, %v through: %s%s has %.2f:1, want %.1f:1", th.ID, share.through, role, on, got, want)
				}
			}
			for _, role := range glassWords {
				hold(role, "", share.word)
				hold(role, " under the pointer", share.lit)
				hold(role, " chosen", share.lit)
			}
			for _, role := range glassMarks {
				if share.through > glass.Standard || th.Ground == "light" && role == "waiting" {
					continue // amber that is dark enough for white glass is brown, so its mark has a ring in waiting-text there
				}
				hold(role, "", 3)
			}
		}
	}
}

// The card on hover is a piece of the glass with light of its own (.tree-card in
// frontend/src/styles/tree.css): that of clear glass above and below, where its
// words have the least contrast (--clear in glass.css), and that of the state
// round its mark. The words on the state have some of the state's colour.
const (
	cardLight = 0.18
	cardWord  = 0.45
)

var clearGlass = map[string]struct{ above, below float64 }{"dark": {0.2, 0.12}, "light": {0.5, 0.5}}

// A card is readable over any desktop picture too, and however much shows through.
func TestACardOfGlassIsReadableOverAnyDesktop(t *testing.T) {
	s, _ := open(t)
	for _, th := range s.State().Themes {
		role := func(name string) paint { return read(t, th.Glass[name], 0) }
		clear := clearGlass[th.Ground]
		least := map[string]float64{}
		for _, share := range shares {
			for _, turn := range turns(th) {
				for _, ground := range grounds(t, th, turn, share.through, (*glass.Tone).UnderCard) {
					above, below := white(clear.above).over(ground), white(clear.below).over(ground)
					noteLeast(least, "the task", role("ink"), above)
					noteLeast(least, "the words at rest", role("ink-2"), below)
					noteLeast(least, "the age", role("muted"), below)
					for _, state := range []string{"waiting", "working", "ok"} {
						colour := role(state).rgb
						words := paint{rgb: paint{rgb: colour, alpha: cardWord}.over(role("ink").rgb), alpha: 1}
						noteLeast(least, "the words on "+state, words, paint{rgb: colour, alpha: cardLight}.over(below))
					}
				}
			}
		}
		for what, got := range least {
			if got < 4 {
				t.Errorf("%s: %s on a card have %.2f:1, want 4:1", th.ID, what, got)
			}
		}
	}
}

// The clear glass of a sheet that is read for longer: the open card of the Board
// and what drops from a button (--clear-sheet in glass.css).
var sheetGlass = map[string]struct{ above, below float64 }{"dark": {0.13, 0.08}, "light": {0.5, 0.5}}

func TestASheetOfGlassIsReadableOverAnyDesktop(t *testing.T) {
	s, _ := open(t)
	for _, th := range s.State().Themes {
		clear := sheetGlass[th.Ground]
		least := map[string]float64{}
		for _, share := range shares {
			for _, turn := range turns(th) {
				for _, ground := range grounds(t, th, turn, share.through, (*glass.Tone).UnderCard) {
					above, below := white(clear.above).over(ground), white(clear.below).over(ground)
					chosen := read(t, th.Glass["on"], 0).over(below)
					for _, role := range glassWords {
						word := read(t, th.Glass[role], 0)
						noteLeast(least, role, word, above)
						noteLeast(least, role, word, below)
						if role != "faint" { // on a chosen row the page writes hints in muted
							noteLeast(least, role+" chosen", word, chosen)
						}
					}
				}
			}
		}
		for what, got := range least {
			if got < 4 {
				t.Errorf("%s: %s on a sheet of glass has %.2f:1, want 4:1", th.ID, what, got)
			}
		}
	}
}

// white is the light that a plate or a clear glass adds.
func white(alpha float64) paint { return paint{rgb: [3]float64{1, 1, 1}, alpha: alpha} }

// noteLeast keeps the least contrast of a word in each place that it stands in.
func noteLeast(least map[string]float64, what string, word paint, behind [3]float64) {
	if got := contrast(word.over(behind), behind); least[what] == 0 || got < least[what] {
		least[what] = got
	}
}

// In a light theme a page of the well is a light sheet, whose words are those of
// the glass below it (.page in frame.css and glass.css): the page, the plates on
// it, and a row under the pointer and the chosen one.
func TestALightPageIsReadableOverAnyDesktop(t *testing.T) {
	s, _ := open(t)
	for _, th := range s.State().Themes {
		if th.Ground != "light" {
			continue
		}
		shade := func(alpha float64) paint {
			return paint{rgb: [3]float64{16. / 255, 24. / 255, 36. / 255}, alpha: alpha}
		}
		plates := map[string]paint{"": white(0), " on a card": white(0.72), " on a lit card": white(0.95), " under the pointer": shade(0.06), " chosen": shade(0.1)}
		for _, share := range shares {
			least := map[string]float64{}
			for _, ground := range grounds(t, th, 0, share.through) {
				page := white(0.42).over(ground)
				for plate, light := range plates {
					for _, role := range glassWords {
						noteLeast(least, role+plate, read(t, th.Glass[role], 0), light.over(page))
					}
				}
			}
			for what, got := range least {
				want := share.word
				if strings.HasSuffix(what, "pointer") || strings.HasSuffix(what, "chosen") {
					want = share.lit
				}
				if got < want {
					t.Errorf("%s, %v through: %s on a page has %.2f:1, want %.1f:1", th.ID, share.through, what, got, want)
				}
			}
		}
	}
}

// A card of the Board that asks is amber as a whole (--plate-asks in glass.css),
// and all its words have one of two inks.
func TestAPlateThatAsksIsReadable(t *testing.T) {
	s, _ := open(t)
	for _, th := range s.State().Themes {
		for _, share := range shares[:3] {
			least := map[string]float64{}
			for _, ground := range grounds(t, th, 0, share.through) {
				colours, page := th.Colors, well(t, th, share.through).over(ground)
				amber := read(t, colours["waiting"], 0).rgb
				plates := []paint{{amber, 0.15}, {amber, 0.09}}
				if th.Ground == "light" {
					colours, page = th.Glass, white(0.42).over(ground)
					plates = []paint{{[3]float64{1, 243. / 255, 220. / 255}, 0.92}, {[3]float64{1, 235. / 255, 200. / 255}, 0.86}}
				}
				for _, plate := range plates {
					for _, role := range []string{"ink", "ink-2"} {
						noteLeast(least, role, read(t, colours[role], 0), plate.over(page))
					}
				}
			}
			for role, got := range least {
				if got < 4.5 {
					t.Errorf("%s, %v through: %s on what asks has %.2f:1, want 4.5:1", th.ID, share.through, role, got)
				}
			}
		}
	}
}

// A Plan on the Overview is a bar of light, whose words can stand on the
// brightest part of its light, also under the pointer (.overview-plan). They are
// quieter where no agent is on the Plan, and the light is dim there.
func TestAPlanIsReadableOnItsLight(t *testing.T) {
	s, _ := open(t)
	lights := map[string]struct {
		strength float64
		words    []string
	}{"working": {0.34, []string{"ink"}}, "waiting": {0.34, []string{"ink"}}, "ink-2": {0.2, []string{"ink", "ink-2"}}}
	for _, th := range s.State().Themes {
		for _, share := range shares[:3] {
			least := map[string]float64{}
			for _, ground := range grounds(t, th, 0, share.through) {
				colours, page := th.Colors, well(t, th, share.through).over(ground)
				ink := read(t, colours["ink"], 0).rgb
				bars := map[string]paint{"a bar": {ink, 0.075}, "a bar under the pointer": {ink, 0.12}}
				if th.Ground == "light" {
					colours, page = th.Glass, white(0.42).over(ground)
					bars = map[string]paint{"a bar": white(0.72), "a bar under the pointer": white(0.95)}
				}
				for where, bar := range bars {
					for role, light := range lights {
						lit := paint{read(t, colours[role], 0).rgb, light.strength}.over(bar.over(page))
						for _, word := range light.words {
							noteLeast(least, word+" on the "+role+" of "+where, read(t, colours[word], 0), lit)
						}
					}
				}
			}
			for what, got := range least {
				if got < share.lit {
					t.Errorf("%s, %v through: %s has %.2f:1, want %.1f:1", th.ID, share.through, what, got, share.lit)
				}
			}
		}
	}
}

// wellRoles are what the page writes and marks in the well.
var wellRoles = []string{"ink", "ink-2", "muted", "faint", "accent", "working", "waiting", "ok", "stop", "unsaved", "git-modified", "git-untracked"}

// well is the colour of a preset's well before the glass shows through it, for
// how much shows through as the page mixes it (wellOf in frontend/src/theme/apply.ts).
func well(t *testing.T, th Theme, through float64) paint {
	t.Helper()
	p := read(t, th.Colors["paper-deep"], 0)
	p.alpha = wellStrength / 100.0
	if css := presets[th.ID].Glass["well"]; css != "" {
		p = read(t, css, 0)
	}
	if less := 1 - through/glass.Standard; less > 0 {
		p.alpha += (1 - p.alpha) * less
	} else if th.Ground == "dark" {
		p.alpha *= 1 + less/3
	}
	return p
}

// inTheWell is the least contrast of what the page writes and marks in the well
// of a theme, over any desktop. What rises in the well is a plate of the ink's
// light (tokens.css): a card, a row under the pointer and the chosen one.
func inTheWell(t *testing.T, th Theme, through float64) map[string]float64 {
	t.Helper()
	plates := map[string]float64{"": 0, " on a card": 0.06, " under the pointer": 0.09, " chosen": 0.13}
	ink := read(t, th.Colors["ink"], 0)
	least := map[string]float64{}
	for _, glass := range grounds(t, th, 0, through) {
		bare := well(t, th, through).over(glass)
		for plate, part := range plates {
			ground := paint{rgb: ink.rgb, alpha: part}.over(bare)
			note := func(what, css string) {
				if got := contrast(read(t, css, 0).rgb, ground); least[what] == 0 || got < least[what] {
					least[what] = got
				}
			}
			for _, role := range wellRoles {
				note(role+plate, th.Colors[role])
			}
			if plate == "" {
				for name, css := range th.Syntax {
					note(name, css)
				}
			}
		}
	}
	return least
}

// The well is smoked glass, and words stay readable on it over any desktop too.
func TestTheWellIsReadableOverAnyDesktop(t *testing.T) {
	s, _ := open(t)
	for _, th := range s.State().Themes {
		for _, share := range shares {
			for what, got := range inTheWell(t, th, share.through) {
				want := share.word
				if strings.Contains(what, " ") {
					want = share.lit
				}
				if strings.HasPrefix(what, "faint ") && !strings.HasSuffix(what, "card") {
					continue // a hint on a lit row takes the quiet ink
				}
				if got < want {
					t.Errorf("%s, %v through: %s in the well has %.2f:1, want %.1f:1", th.ID, share.through, what, got, want)
				}
			}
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

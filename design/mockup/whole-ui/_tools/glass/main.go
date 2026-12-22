package main

import (
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png"
	"math"
	"os"
	"time"
)

const width = 320

func linear(c uint32) float64 { return math.Pow(float64(c)/65535, 2.2) }
func gamma(v float64) uint8 {
	return uint8(math.Round(255 * math.Pow(math.Min(1, math.Max(0, v)), 1/2.2)))
}

func shrink(src *image.RGBA, w, h int) [][3]float64 {
	var table [256]float64
	for i := range table {
		table[i] = linear(uint32(i) * 257)
	}
	b := src.Bounds()
	out := make([][3]float64, w*h)
	for y := range h {
		y0, y1 := y*b.Dy()/h, max((y+1)*b.Dy()/h, y*b.Dy()/h+1)
		for x := range w {
			x0, x1 := x*b.Dx()/w, max((x+1)*b.Dx()/w, x*b.Dx()/w+1)
			var sum [3]float64
			n := 0.0
			for yy := y0; yy < y1; yy += 2 {
				for xx := x0; xx < x1; xx += 2 {
					i := src.PixOffset(b.Min.X+xx, b.Min.Y+yy)
					for c := range 3 {
						sum[c] += table[src.Pix[i+c]]
					}
					n++
				}
			}
			for c := range 3 {
				out[y*w+x][c] = sum[c] / n
			}
		}
	}
	return out
}

func box(p [][3]float64, w, h, r int, down bool) [][3]float64 {
	out := make([][3]float64, len(p))
	n, m, at := w, h, func(i, j int) int { return j*w + i }
	if down {
		n, m, at = h, w, func(i, j int) int { return i*w + j }
	}
	for j := range m {
		for c := range 3 {
			sum := 0.0
			for k := -r; k <= r; k++ {
				sum += p[at(min(max(k, 0), n-1), j)][c]
			}
			for i := range n {
				out[at(i, j)][c] = sum / float64(2*r+1)
				sum += p[at(min(i+r+1, n-1), j)][c] - p[at(max(i-r, 0), j)][c]
			}
		}
	}
	return out
}

func main() {
	start := time.Now()
	f, _ := os.Open(os.Args[1])
	img, kind, err := image.Decode(f)
	if err != nil {
		panic(err)
	}
	rgba := image.NewRGBA(img.Bounds())
	draw.Draw(rgba, rgba.Bounds(), img, img.Bounds().Min, draw.Src)
	read := time.Since(start)
	w, h := width, width*rgba.Bounds().Dy()/rgba.Bounds().Dx()
	p := shrink(rgba, w, h)
	for range 3 {
		p = box(box(p, w, h, 11, false), w, h, 11, true)
	}
	for _, tone := range []struct {
		name     string
		from, to float64
		light    bool
	}{{"dark", 0.15, 0.45, false}, {"light", 0.74, 0.97, true}} {
		out := image.NewRGBA(image.Rect(0, 0, w, h))
		for i, c := range p {
			r, g, b := toned(c, tone.from, tone.to, tone.light)
			out.Set(i%w, i/w, color.RGBA{gamma(r), gamma(g), gamma(b), 255})
		}
		o, _ := os.Create(os.Args[2] + "-" + tone.name + ".jpg")
		jpeg.Encode(o, out, &jpeg.Options{Quality: 92})
		o.Close()
	}
	fmt.Printf("%s %dx%d: read %d ms, all %d ms\n", kind, rgba.Bounds().Dx(), rgba.Bounds().Dy(), read.Milliseconds(), time.Since(start).Milliseconds())
}

func toned(c [3]float64, from, to float64, light bool) (float64, float64, float64) {
	l := math.Cbrt(0.4122214708*c[0] + 0.5363325363*c[1] + 0.0514459929*c[2])
	m := math.Cbrt(0.2119034982*c[0] + 0.6806995451*c[1] + 0.1073969566*c[2])
	s := math.Cbrt(0.0883024619*c[0] + 0.2817188376*c[1] + 0.6299787005*c[2])
	L := 0.2104542553*l + 0.7936177850*m - 0.0040720468*s
	A := 1.9779984951*l - 2.4285922050*m + 0.4505937099*s
	B := 0.0259040371*l + 0.7827717662*m - 0.8086757660*s
	bend := func(x float64) float64 { return (1 - math.Exp(-2.2*x)) / (1 - math.Exp(-2.2)) }
	if light {
		L = to - (to-from)*bend(1-L)
	} else {
		L = from + (to-from)*bend(L)
	}
	most := 0.15
	if light {
		most = 0.09
	}
	chroma := math.Hypot(A, B)
	k := 1.0
	if chroma > 0 {
		k = most * math.Tanh(1.5*chroma/most) / chroma
	}
	for {
		a, b := A*k, B*k
		l, m, s := math.Pow(L+0.3963377774*a+0.2158037573*b, 3), math.Pow(L-0.1055613458*a-0.0638541728*b, 3), math.Pow(L-0.0894841775*a-1.2914855480*b, 3)
		r, g, bl := 4.0767416621*l-3.3077115913*m+0.2309699292*s, -1.2684380046*l+2.6097574011*m-0.3413193965*s, -0.0041960863*l-0.7034186147*m+1.7076147010*s
		if k < 0.02 || (min(r, g, bl) >= -0.0005 && max(r, g, bl) <= 1.0005) {
			return r, g, bl
		}
		k *= 0.94
	}
}

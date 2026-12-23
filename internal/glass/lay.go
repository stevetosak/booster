package glass

import (
	"image"
	"image/color"
	"image/draw"
	"math"
)

// Fit is how a desktop lays its picture on a monitor.
type Fit string

const (
	None    Fit = ""        // no picture
	Cover   Fit = "cover"   // as large as it must be to leave no gap
	Contain Fit = "contain" // as large as it can be with no part cut off
	Stretch Fit = "stretch"
	Center  Fit = "center" // at its own size
	Tile    Fit = "tile"   // at its own size, again and again
	Span    Fit = "span"   // Cover over all monitors as if they were one
)

// Paper is what a desktop has as its ground: a colour, and a picture on it.
type Paper struct {
	Colour color.Color
	Fit    Fit
	// Picture can be smaller than the picture is in truth; Size is that one's.
	Picture image.Image
	Size    image.Point
}

// Lay gives the desktop's ground under all monitors, small: a px stands for
// scale by scale px of the desktop.
func (p Paper) Lay(monitors []image.Rectangle, scale int) *image.RGBA {
	var all image.Rectangle
	for _, m := range monitors {
		all = all.Union(m)
	}
	out := image.NewRGBA(small(all, scale))
	draw.Draw(out, out.Bounds(), image.NewUniform(p.Colour), image.Point{}, draw.Src)
	if p.Fit == None || p.Picture == nil || p.Size.X < 1 || p.Size.Y < 1 {
		return out
	}
	if p.Fit == Span {
		monitors = []image.Rectangle{all}
	}
	for _, m := range monitors {
		p.on(out, m, scale)
	}
	return out
}

// on lays the picture on one monitor.
func (p Paper) on(out *image.RGBA, m image.Rectangle, scale int) {
	w, h := float64(p.Size.X), float64(p.Size.Y)
	across, down := float64(m.Dx())/w, float64(m.Dy())/h
	switch p.Fit {
	case Cover, Span:
		across = math.Max(across, down)
		down = across
	case Contain:
		across = math.Min(across, down)
		down = across
	case Center, Tile:
		across, down = 1, 1
	}
	// The picture's corner on the monitor: in the middle, but for tiles, which begin in the monitor's own.
	x0, y0 := (float64(m.Dx())-w*across)/2, (float64(m.Dy())-h*down)/2
	if p.Fit == Tile {
		x0, y0 = 0, 0
	}
	b := p.Picture.Bounds()
	kx, ky := float64(b.Dx())/(w*across), float64(b.Dy())/(h*down) // px of Picture for a px of the desktop
	at := small(m, scale).Intersect(out.Bounds())
	for y := at.Min.Y; y < at.Max.Y; y++ {
		for x := at.Min.X; x < at.Max.X; x++ {
			px, py := (float64(x*scale-m.Min.X)-x0)*kx, (float64(y*scale-m.Min.Y)-y0)*ky
			if p.Fit == Tile {
				px, py = math.Mod(math.Max(px, 0), float64(b.Dx())), math.Mod(math.Max(py, 0), float64(b.Dy()))
			}
			from := image.Rect(int(math.Floor(px)), int(math.Floor(py)), int(math.Ceil(px+kx*float64(scale))), int(math.Ceil(py+ky*float64(scale))))
			if from = from.Add(b.Min).Intersect(b); !from.Empty() {
				out.SetRGBA(x, y, mean(p.Picture, from))
			}
		}
	}
}

// Stand puts windows on the desktop's ground, where both show a part of the
// desktop.
func Stand(ground, windows *image.RGBA) {
	at := ground.Rect.Intersect(windows.Rect)
	draw.Draw(ground, at, windows, at.Min, draw.Over)
}

// small is the part of a small picture that stands for a part of the desktop.
func small(r image.Rectangle, scale int) image.Rectangle {
	down := func(v int) int { return int(math.Floor(float64(v) / float64(scale))) }
	return image.Rect(down(r.Min.X), down(r.Min.Y), down(r.Max.X+scale-1), down(r.Max.Y+scale-1))
}

// mean is the one colour of a part of a picture.
func mean(img image.Image, of image.Rectangle) color.RGBA {
	var sum [3]uint32
	for y := of.Min.Y; y < of.Max.Y; y++ {
		for x := of.Min.X; x < of.Max.X; x++ {
			r, g, b, _ := img.At(x, y).RGBA()
			sum[0], sum[1], sum[2] = sum[0]+r>>8, sum[1]+g>>8, sum[2]+b>>8
		}
	}
	n := uint32(of.Dx() * of.Dy())
	return color.RGBA{uint8(sum[0] / n), uint8(sum[1] / n), uint8(sum[2] / n), 255}
}

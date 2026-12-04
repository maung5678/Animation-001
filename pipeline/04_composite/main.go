// ขั้นที่ 4 (Go): คอมโพสิตเลเยอร์แบบขนาน (goroutine ต่อแถบภาพ)
//
//	ท้องฟ้า (C) + เมฆ parallax (C) + ตัวละคร/ซับ/การ์ด (JS)  ->  RGB ดิบ ออก stdout
//
// run: composite <frames.jsonl> <meta.json> <layersDir> <charDir> > frames.rgb
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"io"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

type Frame struct {
	F           int     `json:"f"`
	T           float64 `json:"t"`
	Zoom        float64 `json:"zoom"`
	Tilt        float64 `json:"tilt"`
	CloudScroll float64 `json:"cloudScroll"`
	Crane       float64 `json:"crane"`
	BgZoom      float64 `json:"bgZoom"`
}

// ค่าความลึกของชั้นฉากหลัง (ตัวละคร = 1.0) — สูตรเดียวกับ layerCam() ใน rig.js
const (
	kSky    = 0.30
	kClouds = 0.60
	pivotY  = 270.0
)

// layerScale: parallax ของการซูม × การยืดฉากหลังตอน dolly zoom
func layerScale(fr Frame, k float64) float64 {
	bg := fr.BgZoom
	if bg == 0 {
		bg = 1
	}
	return (1 + (fr.Zoom-1)*k) * (1 + (bg-1)*math.Min(1, (1-k)/0.4))
}

type Meta struct {
	Width  int `json:"width"`
	Height int `json:"height"`
	Frames int `json:"frames"`
}

// Layer เก็บพิกเซลเป็น float32 (RGBA 0..1) เพื่อสุ่มตัวอย่างแบบ bilinear
type Layer struct {
	W, H int
	Pix  []float32
}

func readNetpbm(path string) *Layer {
	f, err := os.Open(path)
	must(err)
	defer f.Close()
	r := bufio.NewReader(f)
	magic := token(r)
	var w, h, depth int
	switch magic {
	case "P6":
		fmt.Sscan(token(r), &w)
		fmt.Sscan(token(r), &h)
		token(r) // maxval
		depth = 3
	case "P7":
		for {
			line, err := r.ReadString('\n')
			must(err)
			kv := strings.Fields(line)
			if len(kv) == 0 {
				continue
			}
			switch kv[0] {
			case "WIDTH":
				fmt.Sscan(kv[1], &w)
			case "HEIGHT":
				fmt.Sscan(kv[1], &h)
			case "DEPTH":
				fmt.Sscan(kv[1], &depth)
			}
			if kv[0] == "ENDHDR" {
				break
			}
		}
	default:
		panic("unsupported netpbm: " + magic)
	}
	raw := make([]byte, w*h*depth)
	_, err = io.ReadFull(r, raw)
	must(err)
	L := &Layer{W: w, H: h, Pix: make([]float32, w*h*4)}
	for i := 0; i < w*h; i++ {
		for c := 0; c < 3; c++ {
			L.Pix[i*4+c] = float32(raw[i*depth+c]) / 255
		}
		if depth == 4 {
			L.Pix[i*4+3] = float32(raw[i*depth+3]) / 255
		} else {
			L.Pix[i*4+3] = 1
		}
	}
	return L
}

// token อ่านคำถัดไปของหัวไฟล์ P6 (ข้ามช่องว่าง) และกินช่องว่างหนึ่งตัวหลังคำ
func token(r *bufio.Reader) string {
	var sb strings.Builder
	for {
		b, err := r.ReadByte()
		must(err)
		if b == ' ' || b == '\n' || b == '\t' || b == '\r' {
			if sb.Len() > 0 {
				return sb.String()
			}
			continue
		}
		sb.WriteByte(b)
	}
}

func (L *Layer) sample(x, y float64) (r, g, b, a float32) {
	x = math.Max(0, math.Min(float64(L.W)-1.001, x))
	y = math.Max(0, math.Min(float64(L.H)-1.001, y))
	x0, y0 := int(x), int(y)
	fx, fy := float32(x-float64(x0)), float32(y-float64(y0))
	i00 := (y0*L.W + x0) * 4
	i10, i01, i11 := i00+4, i00+L.W*4, i00+L.W*4+4
	p := L.Pix
	mix := func(c int) float32 {
		top := p[i00+c] + (p[i10+c]-p[i00+c])*fx
		bot := p[i01+c] + (p[i11+c]-p[i01+c])*fx
		return top + (bot-top)*fy
	}
	return mix(0), mix(1), mix(2), mix(3)
}

func loadChar(path string) *image.NRGBA {
	f, err := os.Open(path)
	must(err)
	defer f.Close()
	img, err := png.Decode(f)
	must(err)
	if n, ok := img.(*image.NRGBA); ok {
		return n
	}
	n := image.NewNRGBA(img.Bounds())
	draw.Draw(n, n.Bounds(), img, img.Bounds().Min, draw.Src)
	return n
}

func main() {
	if len(os.Args) < 5 {
		fmt.Fprintln(os.Stderr, "usage: composite frames.jsonl meta.json layersDir charDir")
		os.Exit(1)
	}
	var meta Meta
	mb, err := os.ReadFile(os.Args[2])
	must(err)
	must(json.Unmarshal(mb, &meta))
	sky := readNetpbm(filepath.Join(os.Args[3], "sky_far.ppm"))
	clouds := readNetpbm(filepath.Join(os.Args[3], "clouds.pam"))

	ff, err := os.Open(os.Args[1])
	must(err)
	sc := bufio.NewScanner(ff)
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	out := bufio.NewWriterSize(os.Stdout, 1<<22)
	W, H := meta.Width, meta.Height
	buf := make([]byte, W*H*3)
	workers := runtime.NumCPU()

	for sc.Scan() {
		var fr Frame
		must(json.Unmarshal(sc.Bytes(), &fr))
		ch := loadChar(filepath.Join(os.Args[4], fmt.Sprintf("%04d.png", fr.F)))

		// กล้อง: ชั้นไกลขยับน้อย ชั้นเมฆขยับมากกว่า (parallax)
		// กล้องเสมือนเลื่อนบนภาพนิ่งที่ใหญ่กว่าเฟรม: ชั้นไกลขยับน้อยกว่าชั้นใกล้ทุกมูฟ
		camY := -fr.Tilt*640 + fr.Crane
		farScale := layerScale(fr, kSky)
		cloudScale := layerScale(fr, kClouds)
		farCX := float64(sky.W)*0.5 + fr.T*2
		farCY := float64(sky.H) - 470 - camY*kSky/farScale
		clCX := float64(clouds.W)*0.42 + fr.CloudScroll
		clCY := float64(clouds.H) - 470 - camY*kClouds/cloudScale

		var wg sync.WaitGroup
		rows := (H + workers - 1) / workers
		for w := 0; w < workers; w++ {
			y0, y1 := w*rows, min((w+1)*rows, H)
			wg.Add(1)
			go func(y0, y1 int) {
				defer wg.Done()
				for y := y0; y < y1; y++ {
					dy := float64(y) - pivotY
					for x := 0; x < W; x++ {
						dx := float64(x) - float64(W)/2
						r, g, b, _ := sky.sample(farCX+dx/farScale, farCY+dy/farScale)
						cr, cg, cb, ca := clouds.sample(clCX+dx/cloudScale, clCY+dy/cloudScale)
						r += (cr - r) * ca
						g += (cg - g) * ca
						b += (cb - b) * ca
						o := ch.PixOffset(x, y)
						a := float32(ch.Pix[o+3]) / 255
						r += (float32(ch.Pix[o])/255 - r) * a
						g += (float32(ch.Pix[o+1])/255 - g) * a
						b += (float32(ch.Pix[o+2])/255 - b) * a
						i := (y*W + x) * 3
						buf[i] = byte(r*255 + 0.5)
						buf[i+1] = byte(g*255 + 0.5)
						buf[i+2] = byte(b*255 + 0.5)
					}
				}
			}(y0, y1)
		}
		wg.Wait()
		_, err := out.Write(buf)
		must(err)
		if fr.F%48 == 0 {
			fmt.Fprintf(os.Stderr, "[composite] frame %d/%d\r", fr.F, meta.Frames)
		}
	}
	must(out.Flush())
	fmt.Fprintf(os.Stderr, "[composite] done %d frames\n", meta.Frames)
}

func must(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, "composite:", err)
		os.Exit(1)
	}
}

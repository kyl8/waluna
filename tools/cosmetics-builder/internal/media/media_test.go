package media

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/png"
	"testing"
)

func makeSolidPNG(w, h int, c color.NRGBA) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		panic(err)
	}
	return buf.Bytes()
}

// injectACTL inserts a valid PNG acTL chunk right after IHDR to synthesize a real APNG.
func injectACTL(staticPNG []byte, frames uint32) []byte {
	// IHDR is 8 (sig) + 4 (len) + 4 ("IHDR") + 13 (data) + 4 (crc) = 33 bytes
	if len(staticPNG) < 33 {
		panic("png too short")
	}
	var actlData [8]byte
	binary.BigEndian.PutUint32(actlData[0:4], frames)
	binary.BigEndian.PutUint32(actlData[4:8], 0)

	var chunk bytes.Buffer
	_ = binary.Write(&chunk, binary.BigEndian, uint32(8))
	chunk.WriteString("acTL")
	chunk.Write(actlData[:])
	crc := crc32.ChecksumIEEE(append([]byte("acTL"), actlData[:]...))
	_ = binary.Write(&chunk, binary.BigEndian, crc)

	var out bytes.Buffer
	out.Write(staticPNG[:33])
	out.Write(chunk.Bytes())
	out.Write(staticPNG[33:])
	return out.Bytes()
}

func makeTestGIF(frames int) []byte {
	pal := color.Palette{color.RGBA{0, 0, 0, 0}, color.RGBA{255, 80, 120, 255}}
	g := &gif.GIF{}
	for i := 0; i < frames; i++ {
		im := image.NewPaletted(image.Rect(0, 0, 16, 16), pal)
		im.SetColorIndex(i%16, i%16, 1)
		g.Image = append(g.Image, im)
		g.Delay = append(g.Delay, 5)
	}
	var buf bytes.Buffer
	if err := gif.EncodeAll(&buf, g); err != nil {
		panic(err)
	}
	return buf.Bytes()
}

func TestInspectPNGAndAPNG(t *testing.T) {
	staticBytes := makeSolidPNG(64, 64, color.NRGBA{200, 100, 255, 255})
	info, err := Inspect(staticBytes)
	if err != nil {
		t.Fatalf("static png failed: %v", err)
	}
	if info.Format != FormatPNG || info.Animated || info.Width != 64 || info.Height != 64 {
		t.Fatalf("unexpected static png info: %+v", info)
	}

	apngBytes := injectACTL(staticBytes, 6)
	apngInfo, err := Inspect(apngBytes)
	if err != nil {
		t.Fatalf("apng failed: %v", err)
	}
	if apngInfo.Format != FormatPNG || !apngInfo.Animated {
		t.Fatalf("expected animated APNG, got: %+v", apngInfo)
	}
}

func TestInspectGIFStaticAndAnimated(t *testing.T) {
	oneFrame := makeTestGIF(1)
	info1, err := Inspect(oneFrame)
	if err != nil {
		t.Fatalf("1-frame gif failed: %v", err)
	}
	if info1.Format != FormatGIF || info1.Animated {
		t.Fatalf("expected static gif, got %+v", info1)
	}

	twoFrames := makeTestGIF(2)
	info2, err := Inspect(twoFrames)
	if err != nil {
		t.Fatalf("2-frame gif failed: %v", err)
	}
	if info2.Format != FormatGIF || !info2.Animated {
		t.Fatalf("expected animated gif, got %+v", info2)
	}
}

func TestRejectsInvalidMagicBytes(t *testing.T) {
	if _, err := Inspect([]byte("<svg><script>alert(1)</script></svg>")); err == nil {
		t.Fatal("expected SVG payload to be rejected")
	}
}

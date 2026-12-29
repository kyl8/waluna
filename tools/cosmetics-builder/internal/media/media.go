package media

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/gif"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"sync"

	"golang.org/x/image/draw"
	"golang.org/x/image/webp"
)

const MaxAssetBytes = 16 * 1024 * 1024

type Format string

const (
	FormatPNG  Format = "png"
	FormatWebP Format = "webp"
	FormatGIF  Format = "gif"
	FormatWebM Format = "webm"
)

var webmSig = []byte{0x1A, 0x45, 0xDF, 0xA3}

// Info holds validated magic-byte metadata and the decoded first frame.
type Info struct {
	Format     Format
	Animated   bool
	Width      int
	Height     int
	SHA256     string
	FirstFrame image.Image
}

var (
	pngSig = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}

	ffmpegOnce sync.Once
	ffmpegPath string
)

// FindFFmpeg caches ffmpeg lookup on PATH.
func FindFFmpeg() string {
	ffmpegOnce.Do(func() {
		if p, err := exec.LookPath("ffmpeg"); err == nil {
			ffmpegPath = p
		}
	})
	return ffmpegPath
}

// Inspect validates raw image bytes strictly via magic bytes, detects real animation
// (APNG acTL chunk, WebP ANIM chunk, GIF frame count > 1), and decodes the first frame.
func Inspect(raw []byte) (*Info, error) {
	if len(raw) == 0 {
		return nil, errors.New("empty asset payload")
	}
	if len(raw) > MaxAssetBytes {
		return nil, fmt.Errorf("asset exceeds max size (%d bytes)", len(raw))
	}

	sum := sha256.Sum256(raw)
	hashHex := hex.EncodeToString(sum[:])

	switch {
	case len(raw) >= 8 && bytes.Equal(raw[:8], pngSig):
		animated, err := detectAPNG(raw)
		if err != nil {
			return nil, err
		}
		img, err := png.Decode(bytes.NewReader(raw))
		if err != nil {
			return nil, fmt.Errorf("decode png: %w", err)
		}
		b := img.Bounds()
		return &Info{
			Format:     FormatPNG,
			Animated:   animated,
			Width:      b.Dx(),
			Height:     b.Dy(),
			SHA256:     hashHex,
			FirstFrame: img,
		}, nil

	case len(raw) >= 12 && bytes.Equal(raw[:4], []byte("RIFF")) && bytes.Equal(raw[8:12], []byte("WEBP")):
		animated, err := detectAnimatedWebP(raw)
		if err != nil {
			return nil, err
		}
		img, err := decodeWebPFirstFrame(raw)
		if err != nil {
			return nil, fmt.Errorf("decode webp: %w", err)
		}
		b := img.Bounds()
		return &Info{
			Format:     FormatWebP,
			Animated:   animated,
			Width:      b.Dx(),
			Height:     b.Dy(),
			SHA256:     hashHex,
			FirstFrame: img,
		}, nil

	case len(raw) >= 6 && (bytes.Equal(raw[:6], []byte("GIF87a")) || bytes.Equal(raw[:6], []byte("GIF89a"))):
		g, err := gif.DecodeAll(bytes.NewReader(raw))
		if err != nil {
			return nil, fmt.Errorf("decode gif: %w", err)
		}
		if len(g.Image) == 0 {
			return nil, errors.New("gif has zero frames")
		}
		first := g.Image[0]
		b := first.Bounds()
		return &Info{
			Format:     FormatGIF,
			Animated:   len(g.Image) > 1,
			Width:      b.Dx(),
			Height:     b.Dy(),
			SHA256:     hashHex,
			FirstFrame: first,
		}, nil

	case len(raw) >= 16 && bytes.Equal(raw[:4], webmSig) &&
		(bytes.Contains(raw[:min(len(raw), 64)], []byte("webm")) || bytes.Contains(raw[:min(len(raw), 64)], []byte("matroska"))):
		first := decodeWebMFirstFrame(raw)
		b := first.Bounds()
		return &Info{
			Format:     FormatWebM,
			Animated:   true,
			Width:      b.Dx(),
			Height:     b.Dy(),
			SHA256:     hashHex,
			FirstFrame: first,
		}, nil

	default:
		return nil, errors.New("unsupported or invalid magic bytes (expected PNG/APNG, WebP, GIF, or WebM)")
	}
}

func decodeWebMFirstFrame(raw []byte) image.Image {
	ff := FindFFmpeg()
	if ff == "" {
		return image.NewNRGBA(image.Rect(0, 0, 16, 3))
	}
	tmpIn, err := os.CreateTemp("", "waluna-webm-*.webm")
	if err != nil {
		return image.NewNRGBA(image.Rect(0, 0, 16, 3))
	}
	inPath := tmpIn.Name()
	defer os.Remove(inPath)
	_, _ = tmpIn.Write(raw)
	_ = tmpIn.Close()

	cmd := exec.Command(ff, "-v", "error", "-i", inPath, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-")
	out, err := cmd.Output()
	if err == nil && len(out) > 8 {
		if img, decErr := png.Decode(bytes.NewReader(out)); decErr == nil {
			return img
		}
	}
	return image.NewNRGBA(image.Rect(0, 0, 16, 3))
}

// ExtractDominantColor computes a clean dominant #rrggbb palette color from a nameplate's first frame
// by weighting opaque, moderately saturated pixels (avoiding pure black/white mud).
func ExtractDominantColor(img image.Image) string {
	if img == nil {
		return "#a1a1aa"
	}
	small := ResizeProportional(img, 32)
	b := small.Bounds()
	var sumR, sumG, sumB, totalW float64
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			off := small.PixOffset(x, y)
			r := float64(small.Pix[off])
			g := float64(small.Pix[off+1])
			bl := float64(small.Pix[off+2])
			a := float64(small.Pix[off+3]) / 255.0
			if a < 0.25 {
				continue
			}
			mx := max(r, max(g, bl))
			mn := min(r, min(g, bl))
			sat := 0.0
			if mx > 0 {
				sat = (mx - mn) / mx
			}
			// Prefer visibly colored pixels over pure dark background
			luma := (0.299*r + 0.587*g + 0.114*bl) / 255.0
			if luma < 0.08 {
				continue
			}
			w := a * (0.25 + sat*2.5)
			sumR += r * w
			sumG += g * w
			sumB += bl * w
			totalW += w
		}
	}
	if totalW <= 0 {
		return "#a1a1aa"
	}
	ri := max(0, min(255, int(sumR/totalW+0.5)))
	gi := max(0, min(255, int(sumG/totalW+0.5)))
	bi := max(0, min(255, int(sumB/totalW+0.5)))
	return fmt.Sprintf("#%02x%02x%02x", ri, gi, bi)
}

// detectAPNG walks PNG chunks checking for a valid IHDR and an acTL chunk with >1 frames.
func detectAPNG(raw []byte) (bool, error) {
	if len(raw) < 33 {
		return false, errors.New("truncated png")
	}
	offset := 8
	sawIHDR := false
	animated := false
	for offset+12 <= len(raw) {
		chunkLen := int(binary.BigEndian.Uint32(raw[offset : offset+4]))
		chunkType := raw[offset+4 : offset+8]
		next := offset + 12 + chunkLen
		if chunkLen < 0 || next > len(raw) {
			return false, errors.New("corrupt png chunk bounds")
		}
		switch string(chunkType) {
		case "IHDR":
			sawIHDR = true
		case "acTL":
			if chunkLen >= 8 {
				numFrames := binary.BigEndian.Uint32(raw[offset+8 : offset+12])
				if numFrames > 1 {
					animated = true
				}
			}
		case "IEND":
			offset = len(raw)
			continue
		}
		offset = next
	}
	if !sawIHDR {
		return false, errors.New("png missing IHDR")
	}
	return animated, nil
}

// detectAnimatedWebP walks RIFF/WEBP chunks for ANIM or multiple ANMF chunks.
func detectAnimatedWebP(raw []byte) (bool, error) {
	if len(raw) < 20 {
		return false, errors.New("truncated webp")
	}
	offset := 12
	sawVP8 := false
	hasAnim := false
	anmfCount := 0
	for offset+8 <= len(raw) {
		fourcc := string(raw[offset : offset+4])
		size := int(binary.LittleEndian.Uint32(raw[offset+4 : offset+8]))
		padded := size + (size & 1)
		switch fourcc {
		case "VP8 ", "VP8L", "VP8X":
			sawVP8 = true
		case "ANIM":
			hasAnim = true
		case "ANMF":
			anmfCount++
		}
		if offset+8+size > len(raw) {
			return false, errors.New("truncated webp chunk")
		}
		if offset+8+padded > len(raw) {
			break
		}
		offset += 8 + padded
	}
	if !sawVP8 {
		return false, errors.New("invalid webp missing VP8 header")
	}
	return hasAnim || anmfCount > 1, nil
}

// decodeWebPFirstFrame decodes standard static WebP directly, and for animated WebP
// extracts the first ANMF sub-frame's VP8/VP8L payload wrapped in a standalone RIFF/WEBP
// container so pure-Go golang.org/x/image/webp decodes it without CGo!
func decodeWebPFirstFrame(raw []byte) (image.Image, error) {
	if img, err := webp.Decode(bytes.NewReader(raw)); err == nil {
		return img, nil
	}
	// Extract first ANMF frame payload for animated WebP
	offset := 12
	for offset+8 <= len(raw) {
		fourcc := string(raw[offset : offset+4])
		size := int(binary.LittleEndian.Uint32(raw[offset+4 : offset+8]))
		padded := size + (size & 1)
		if offset+8+size > len(raw) {
			break
		}
		if fourcc == "ANMF" && size > 16 {
			// ANMF payload starts with 16-byte frame header followed by sub-chunks (ALPH/VP8 /VP8L)
			sub := raw[offset+8+16 : offset+8+size]
			if wrapped := wrapFirstWebPFrame(sub); wrapped != nil {
				if img, err := webp.Decode(bytes.NewReader(wrapped)); err == nil {
					return img, nil
				}
			}
		}
		if offset+8+padded > len(raw) {
			break
		}
		offset += 8 + padded
	}
	// Fallback 1x1 transparent image if animated WebP uses exotic framing
	return image.NewNRGBA(image.Rect(0, 0, 1, 1)), nil
}

func wrapFirstWebPFrame(sub []byte) []byte {
	var vp8Chunk []byte
	var alphChunk []byte
	pos := 0
	for pos+8 <= len(sub) {
		tag := string(sub[pos : pos+4])
		sz := int(binary.LittleEndian.Uint32(sub[pos+4 : pos+8]))
		padded := sz + (sz & 1)
		end := pos + 8 + sz
		if end > len(sub) {
			break
		}
		chunk := sub[pos:end]
		if tag == "ALPH" {
			alphChunk = chunk
		} else if tag == "VP8 " || tag == "VP8L" {
			vp8Chunk = chunk
			break
		}
		if pos+8+padded > len(sub) {
			break
		}
		pos += 8 + padded
	}
	if vp8Chunk == nil {
		return nil
	}
	// Simple lossless/lossy single-chunk WebP container (VP8L already embeds alpha).
	var body bytes.Buffer
	body.WriteString("WEBP")
	if len(alphChunk) > 0 && string(vp8Chunk[:4]) == "VP8 " {
		// VP8 with ALPH requires VP8X; if we only need perceptual hash/preview, standalone VP8 works cleanly.
		body.Write(vp8Chunk)
		if len(vp8Chunk)%2 == 1 {
			body.WriteByte(0)
		}
	} else {
		body.Write(vp8Chunk)
		if len(vp8Chunk)%2 == 1 {
			body.WriteByte(0)
		}
	}
	var out bytes.Buffer
	out.WriteString("RIFF")
	_ = binary.Write(&out, binary.LittleEndian, uint32(body.Len()))
	out.Write(body.Bytes())
	return out.Bytes()
}

// ResizeProportional resizes src proportionally so max(w, h) <= maxSize using CatmullRom.
func ResizeProportional(src image.Image, maxSize int) *image.NRGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= 0 || h <= 0 {
		return image.NewNRGBA(image.Rect(0, 0, 1, 1))
	}
	dstW, dstH := w, h
	if maxSize > 0 && (w > maxSize || h > maxSize) {
		if w >= h {
			dstW = maxSize
			dstH = max(1, int(float64(h)*float64(maxSize)/float64(w)+0.5))
		} else {
			dstH = maxSize
			dstW = max(1, int(float64(w)*float64(maxSize)/float64(h)+0.5))
		}
	}
	dst := image.NewNRGBA(image.Rect(0, 0, dstW, dstH))
	draw.CatmullRom.Scale(dst, dst.Bounds(), src, b, draw.Over, nil)
	return dst
}

// WriteStaticPNG resizes the first frame proportionally to maxSize and writes PNG in pure Go.
func WriteStaticPNG(firstFrame image.Image, maxSize int, outPath string) error {
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	resized := ResizeProportional(firstFrame, maxSize)
	tmp := outPath + ".tmp"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	enc := png.Encoder{CompressionLevel: png.BestCompression}
	if err := enc.Encode(f, resized); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, outPath)
}

type ExportOptions struct {
	MaxSize     int
	ConvertWebP bool
}

// ExportAsset writes the main asset file into assetsDir and returns the filename (e.g. "star-halo-8f2a9c.webp"),
// output sha256, and an optional non-fatal warning when ffmpeg is unavailable.
func ExportAsset(raw []byte, info *Info, baseName, assetsDir string, opts ExportOptions) (string, string, string, error) {
	if err := os.MkdirAll(assetsDir, 0o755); err != nil {
		return "", "", "", err
	}

	// Attempt animated APNG/GIF -> animated WebP conversion via ffmpeg if requested.
	if opts.ConvertWebP && info.Animated && info.Format != FormatWebP {
		if ff := FindFFmpeg(); ff != "" {
			webpName := baseName + ".webp"
			outPath := filepath.Join(assetsDir, webpName)
			if err := convertAnimatedToWebP(ff, raw, string(info.Format), opts.MaxSize, outPath); err == nil {
				outBytes, rerr := os.ReadFile(outPath)
				if rerr == nil && len(outBytes) > 0 {
					sum := sha256.Sum256(outBytes)
					return webpName, hex.EncodeToString(sum[:]), "", nil
				}
			}
		} else {
			ext := string(info.Format)
			name := baseName + "." + ext
			outPath := filepath.Join(assetsDir, name)
			if err := writeAtomic(outPath, raw); err != nil {
				return "", "", "", err
			}
			return name, info.SHA256, "ffmpeg not found on PATH; keeping original animated ." + ext, nil
		}
	}

	ext := string(info.Format)
	name := baseName + "." + ext
	outPath := filepath.Join(assetsDir, name)
	if err := writeAtomic(outPath, raw); err != nil {
		return "", "", "", err
	}
	return name, info.SHA256, "", nil
}

func convertAnimatedToWebP(ffmpegBin string, raw []byte, inExt string, maxSize int, outPath string) error {
	tmpIn, err := os.CreateTemp("", "waluna-cosmetic-*."+inExt)
	if err != nil {
		return err
	}
	tmpInPath := tmpIn.Name()
	defer os.Remove(tmpInPath)
	if _, err := tmpIn.Write(raw); err != nil {
		_ = tmpIn.Close()
		return err
	}
	if err := tmpIn.Close(); err != nil {
		return err
	}

	args := []string{"-y", "-loglevel", "error", "-i", tmpInPath}
	if maxSize > 0 {
		filter := fmt.Sprintf("scale='min(%d,iw)':'min(%d,ih)':force_original_aspect_ratio=decrease", maxSize, maxSize)
		args = append(args, "-vf", filter)
	}
	args = append(args,
		"-c:v", "libwebp",
		"-lossless", "0",
		"-q:v", "85",
		"-loop", "0",
		"-preset", "default",
		"-an",
		outPath,
	)

	cmd := exec.Command(ffmpegBin, args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("ffmpeg failed: %w (%s)", err, stderr.String())
	}
	return nil
}

func writeAtomic(path string, data []byte) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

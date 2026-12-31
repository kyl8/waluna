package dedup

import (
	"image"
	"math/bits"
	"strings"

	"golang.org/x/image/draw"
)

// Candidate represents one fetched & inspected asset entering the 2-stage deduplicator.
type Candidate struct {
	Type           string // "decoration" or "nameplate"
	Name           string
	Category       string
	Source         string
	SourcePriority int // Lower number = higher priority (1 = custom)
	RemoteURL      string
	StaticURL      string
	PaletteColor   string
	Animated       bool
	Width          int
	Height         int
	SHA256         string
	DHash          uint64
	Raw            []byte
	FirstFrame     image.Image
}

// ComputeAlphaDHash calculates a 64-bit difference hash (dhash) on a normalized 9x8
// alpha-aware grayscale projection of the first frame in pure Go.
func ComputeAlphaDHash(img image.Image) uint64 {
	dst := image.NewNRGBA(image.Rect(0, 0, 9, 8))
	draw.CatmullRom.Scale(dst, dst.Bounds(), img, img.Bounds(), draw.Over, nil)

	var luma [8][9]float64
	for y := 0; y < 8; y++ {
		for x := 0; x < 9; x++ {
			off := dst.PixOffset(x, y)
			r := float64(dst.Pix[off])
			g := float64(dst.Pix[off+1])
			b := float64(dst.Pix[off+2])
			a := float64(dst.Pix[off+3]) / 255.0
			// Alpha-premultiplied luminance ensures transparent vs opaque regions differ cleanly.
			luma[y][x] = (0.299*r + 0.587*g + 0.114*b) * a
		}
	}

	var hash uint64
	bit := uint(0)
	for y := 0; y < 8; y++ {
		for x := 0; x < 8; x++ {
			if luma[y][x] < luma[y][x+1] {
				hash |= 1 << bit
			}
			bit++
		}
	}
	return hash
}

// HammingDistance counts differing bits between two 64-bit hashes.
func HammingDistance(a, b uint64) int {
	return bits.OnesCount64(a ^ b)
}

// Stats tracks 2-stage deduplication metrics.
type Stats struct {
	TotalScanned          int
	ExactDupesRemoved     int
	PerceptualDupesRemoved int
}

// Deduplicator performs Stage 1 exact SHA-256 and Stage 2 perceptual dhash deduplication.
type Deduplicator struct {
	Threshold int
	bySHA     map[string]int
	seenSHA   map[string]bool
	winners   []*Candidate
	Stats     Stats
}

func New(dhashThreshold int) *Deduplicator {
	if dhashThreshold < 0 {
		dhashThreshold = 0
	}
	return &Deduplicator{
		Threshold: dhashThreshold,
		bySHA:     make(map[string]int),
		seenSHA:   make(map[string]bool),
	}
}

// Add inserts a candidate into the deduplicator, resolving exact and perceptual collisions
// scoped strictly per cosmetic Type ("decoration" vs "nameplate").
func (d *Deduplicator) Add(c *Candidate) {
	d.Stats.TotalScanned++
	itemType := c.Type
	if itemType == "" {
		itemType = "decoration"
	}
	shaKey := itemType + ":" + c.SHA256

	// Stage 1: Exact SHA-256 match (including exact copies of previously rejected candidates)
	if idx, exists := d.bySHA[shaKey]; exists {
		d.Stats.ExactDupesRemoved++
		// If identical bytes appear in a higher-priority source with a better name, upgrade metadata.
		if ShouldReplace(d.winners[idx], c) {
			d.winners[idx] = c
		}
		return
	}
	if d.seenSHA[shaKey] {
		d.Stats.ExactDupesRemoved++
		return
	}
	d.seenSHA[shaKey] = true

	// Stage 2: Perceptual dhash match within Hamming threshold (same type only)
	for i, existing := range d.winners {
		exType := existing.Type
		if exType == "" {
			exType = "decoration"
		}
		if exType != itemType {
			continue
		}
		if HammingDistance(existing.DHash, c.DHash) <= d.Threshold {
			d.Stats.PerceptualDupesRemoved++
			if ShouldReplace(existing, c) {
				delete(d.bySHA, exType+":"+existing.SHA256)
				d.winners[i] = c
				d.bySHA[shaKey] = i
			}
			return
		}
	}

	idx := len(d.winners)
	d.winners = append(d.winners, c)
	d.bySHA[shaKey] = idx
}

// Winners returns the final deduplicated candidate set.
func (d *Deduplicator) Winners() []*Candidate {
	return d.winners
}

// ShouldReplace returns true if candidate strictly beats existing according to:
// 1. Animated beats static
// 2. Higher resolution (width * height) beats lower resolution
// 3. Higher-priority source (lower SourcePriority number) beats lower-priority source
// 4. Cleaner/more descriptive human-readable name beats hash/numeric names
func ShouldReplace(existing, candidate *Candidate) bool {
	if candidate.Animated != existing.Animated {
		return candidate.Animated
	}
	areaCand := candidate.Width * candidate.Height
	areaExist := existing.Width * existing.Height
	if areaCand != areaExist {
		return areaCand > areaExist
	}
	if candidate.SourcePriority != existing.SourcePriority {
		return candidate.SourcePriority < existing.SourcePriority
	}
	scoreCand := nameQualityScore(candidate.Name)
	scoreExist := nameQualityScore(existing.Name)
	if scoreCand != scoreExist {
		return scoreCand > scoreExist
	}
	return false
}

func nameQualityScore(name string) int {
	n := strings.TrimSpace(name)
	if n == "" || strings.EqualFold(n, "decoration") {
		return 0
	}
	lower := strings.ToLower(n)
	// Penalize raw Discord hashes (e.g. "a_0c0eeb351ae2cf48...") or pure numeric IDs
	stripped := strings.TrimPrefix(lower, "a_")
	if len(stripped) >= 16 && isAllHex(stripped) {
		return 1
	}
	if isAllDigits(n) {
		return 1
	}
	score := 10
	if strings.Contains(n, " ") {
		score += 3
	}
	if len(n) >= 4 && len(n) <= 40 {
		score += 2
	}
	return score
}

func isAllHex(s string) bool {
	if s == "" {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

func isAllDigits(s string) bool {
	if s == "" {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

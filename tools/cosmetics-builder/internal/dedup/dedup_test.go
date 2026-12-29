package dedup

import (
	"image"
	"image/color"
	"testing"
)

func makePatternImage(w, h int, shift int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			dx := x - w/2
			dy := y - h/2
			distSq := dx*dx + dy*dy
			inner := (w / 3) * (w / 3)
			outer := (w / 2) * (w / 2)
			if distSq >= inner && distSq <= outer {
				r := uint8((x*255/w + shift) % 256)
				g := uint8((y*255/h + shift) % 256)
				img.SetNRGBA(x, y, color.NRGBA{r, g, 220, 255})
			} else {
				img.SetNRGBA(x, y, color.NRGBA{0, 0, 0, 0})
			}
		}
	}
	return img
}

func TestDeduplicatorAnimatedBeatsStaticAndPriorityRules(t *testing.T) {
	d := New(4)
	imgA := makePatternImage(288, 288, 0)
	hashA := ComputeAlphaDHash(imgA)

	// Static item from higher-priority source added first
	d.Add(&Candidate{
		Name:           "Star Halo",
		Category:       "anime",
		Source:         "dev-rick",
		SourcePriority: 7,
		Animated:       false,
		Width:          288,
		Height:         288,
		SHA256:         "aaaa1111",
		DHash:          hashA,
		FirstFrame:     imgA,
	})

	// Exact duplicate (same SHA256)
	d.Add(&Candidate{
		Name:           "Star Halo",
		Category:       "anime",
		Source:         "profilecord",
		SourcePriority: 8,
		Animated:       false,
		Width:          288,
		Height:         288,
		SHA256:         "aaaa1111",
		DHash:          hashA,
		FirstFrame:     imgA,
	})

	// Perceptual duplicate that IS animated (must replace the static winner!)
	d.Add(&Candidate{
		Name:           "Star Halo",
		Category:       "anime",
		Source:         "juleszytb",
		SourcePriority: 4,
		Animated:       true,
		Width:          288,
		Height:         288,
		SHA256:         "bbbb2222",
		DHash:          hashA,
		FirstFrame:     imgA,
	})

	// Same animated item from custom (priority 1) -> must beat juleszytb (priority 4)
	d.Add(&Candidate{
		Name:           "Star Halo Custom",
		Category:       "custom",
		Source:         "custom",
		SourcePriority: 1,
		Animated:       true,
		Width:          288,
		Height:         288,
		SHA256:         "cccc3333",
		DHash:          hashA,
		FirstFrame:     imgA,
	})

	winners := d.Winners()
	if len(winners) != 1 {
		t.Fatalf("expected 1 winner, got %d", len(winners))
	}
	if !winners[0].Animated {
		t.Fatal("expected animated winner to beat static duplicate")
	}
	if winners[0].Source != "custom" {
		t.Fatalf("expected custom source priority to win, got %s", winners[0].Source)
	}
	if d.Stats.ExactDupesRemoved != 1 {
		t.Fatalf("expected 1 exact dupe removed, got %d", d.Stats.ExactDupesRemoved)
	}
	if d.Stats.PerceptualDupesRemoved != 2 {
		t.Fatalf("expected 2 perceptual dupes removed, got %d", d.Stats.PerceptualDupesRemoved)
	}
}

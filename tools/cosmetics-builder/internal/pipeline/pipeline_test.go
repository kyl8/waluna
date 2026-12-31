package pipeline

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"hash/crc32"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"waluna/tools/cosmetics-builder/internal/pack"
	"waluna/tools/cosmetics-builder/internal/sources"
)

func buildRingPNG(w, h int, accent color.NRGBA) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			dx := x - w/2
			dy := y - h/2
			d2 := dx*dx + dy*dy
			if d2 >= (w/3)*(w/3) && d2 <= (w/2)*(w/2) {
				// Vary spatially so dhash has strong horizontal gradient bits
				img.SetNRGBA(x, y, color.NRGBA{
					R: uint8((int(accent.R) + x*3) % 256),
					G: uint8((int(accent.G) + y*2) % 256),
					B: accent.B,
					A: 255,
				})
			}
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		panic(err)
	}
	return buf.Bytes()
}

func makeAPNG(staticPNG []byte) []byte {
	var actlData [8]byte
	binary.BigEndian.PutUint32(actlData[0:4], 4) // 4 frames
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

func TestEndToEndPipelineDeduplicatesStaticVsAnimated(t *testing.T) {
	tmp := t.TempDir()
	staticDir := filepath.Join(tmp, "dev-rick")
	animDir := filepath.Join(tmp, "custom")
	outDir := filepath.Join(tmp, "dist")
	if err := os.MkdirAll(staticDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(animDir, 0o755); err != nil {
		t.Fatal(err)
	}

	ringStatic := buildRingPNG(320, 320, color.NRGBA{240, 120, 200, 255})
	ringAnimated := makeAPNG(ringStatic)
	uniqueStatic := buildRingPNG(288, 288, color.NRGBA{40, 220, 180, 255})
	// Invert spatial gradient so uniqueStatic has a distinct dhash
	uniqueImg := image.NewNRGBA(image.Rect(0, 0, 288, 288))
	for y := 0; y < 288; y++ {
		for x := 0; x < 288; x++ {
			if (x/32+y/32)%2 == 0 {
				uniqueImg.SetNRGBA(x, y, color.NRGBA{255, 255, 255, 255})
			}
		}
	}
	var uBuf bytes.Buffer
	_ = png.Encode(&uBuf, uniqueImg)
	uniqueStatic = uBuf.Bytes()

	// Write static duplicate in dev-rick, exact copy in dev-rick, and animated copy in custom
	_ = os.WriteFile(filepath.Join(staticDir, "Star_Halo.png"), ringStatic, 0o644)
	_ = os.WriteFile(filepath.Join(staticDir, "Star_Halo_Copy.png"), ringStatic, 0o644)
	_ = os.WriteFile(filepath.Join(animDir, "Star_Halo.png"), ringAnimated, 0o644)
	_ = os.WriteFile(filepath.Join(animDir, "Checker_Frame.png"), uniqueStatic, 0o644)

	var logBuf bytes.Buffer
	summary, err := RunBuild(context.Background(), sources.NewClient(), Options{
		PackID:         "test-pack",
		PackName:       "Test Pack",
		PackVersion:    "1.0.0",
		OutputDir:      outDir,
		BaseURL:        "https://cdn.example.com/cosmetics",
		MaxSize:        288,
		Concurrency:    4,
		ConvertWebP:    true,
		DHashThreshold: 4,
		Sources: []sources.SourceConfig{
			{ID: "dev-rick", Type: "dev-rick", Enabled: true, Priority: 7, Path: staticDir, Category: "shop"},
			{ID: "custom", Type: "custom", Enabled: true, Priority: 1, Path: animDir, Category: "custom"},
		},
		Out: &logBuf,
	})
	if err != nil {
		t.Fatalf("RunBuild failed: %v", err)
	}

	if summary.TotalScanned != 4 {
		t.Fatalf("expected 4 scanned, got %d", summary.TotalScanned)
	}
	if summary.ExactDupesRemoved != 1 {
		t.Fatalf("expected 1 exact dupe removed, got %d", summary.ExactDupesRemoved)
	}
	if summary.PerceptualDupesRemoved != 1 {
		t.Fatalf("expected 1 perceptual dupe removed, got %d", summary.PerceptualDupesRemoved)
	}
	if summary.AnimatedCount != 1 || summary.StaticCount != 1 {
		t.Fatalf("expected 1 animated + 1 static winner, got anim=%d static=%d", summary.AnimatedCount, summary.StaticCount)
	}

	rawPack, err := os.ReadFile(filepath.Join(outDir, "pack.json"))
	if err != nil {
		t.Fatalf("pack.json missing: %v", err)
	}
	var p pack.Pack
	if err := json.Unmarshal(rawPack, &p); err != nil {
		t.Fatalf("invalid pack.json: %v", err)
	}
	if len(p.Items) != 2 {
		t.Fatalf("expected 2 pack items, got %d", len(p.Items))
	}
	for _, item := range p.Items {
		if item.Scale != 1.2 {
			t.Errorf("expected scale 1.2, got %v", item.Scale)
		}
		if _, err := os.Stat(filepath.Join(outDir, filepath.FromSlash(item.URL))); err != nil {
			t.Errorf("missing main asset %s: %v", item.URL, err)
		}
		if _, err := os.Stat(filepath.Join(outDir, filepath.FromSlash(item.StaticURL))); err != nil {
			t.Errorf("missing static asset %s: %v", item.StaticURL, err)
		}
		// Verify static.png was resized <= 288
		f, err := os.Open(filepath.Join(outDir, filepath.FromSlash(item.StaticURL)))
		if err != nil {
			t.Fatal(err)
		}
		cfg, err := png.DecodeConfig(f)
		_ = f.Close()
		if err != nil {
			t.Fatal(err)
		}
		if cfg.Width > 288 || cfg.Height > 288 {
			t.Errorf("static png exceeds max-size 288: %dx%d", cfg.Width, cfg.Height)
		}
	}
}

func TestPreferUpstreamWithFallbackAssets(t *testing.T) {
	ringAnimated := makeAPNG(buildRingPNG(288, 288, color.NRGBA{180, 140, 255, 255}))

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/effects.json":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"star","label":"Star Halo","category":"anime","url":"` + srv.URL + `/preset/star.png"}]`))
		case "/preset/star.png":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(ringAnimated)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	outDir := filepath.Join(t.TempDir(), "cosmetics")
	var logBuf bytes.Buffer
	summary, err := RunBuild(context.Background(), sources.NewClient(), Options{
		PackID:          "avatar-decorations",
		PackName:        "Avatar Decorations",
		PackVersion:     "1.0.0",
		OutputDir:       outDir,
		FallbackBaseURL: "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/cosmetics",
		PreferUpstream:  true,
		MaxSize:         288,
		Concurrency:     2,
		ConvertWebP:     false,
		DHashThreshold:  4,
		Sources: []sources.SourceConfig{
			{ID: "wickstudio", Type: "wickstudio", Enabled: true, Priority: 5, URL: srv.URL + "/effects.json", Category: "decorations"},
		},
		Out: &logBuf,
	})
	if err != nil {
		t.Fatalf("RunBuild failed: %v", err)
	}
	if summary.AnimatedCount != 1 {
		t.Fatalf("expected 1 animated item, got %d", summary.AnimatedCount)
	}

	rawPack, err := os.ReadFile(filepath.Join(outDir, "pack.json"))
	if err != nil {
		t.Fatalf("pack.json missing: %v", err)
	}
	var p pack.Pack
	if err := json.Unmarshal(rawPack, &p); err != nil {
		t.Fatalf("invalid pack.json: %v", err)
	}
	if p.FallbackBaseURL != "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/cosmetics" {
		t.Fatalf("unexpected fallbackBaseUrl: %q", p.FallbackBaseURL)
	}
	if len(p.Items) != 1 {
		t.Fatalf("expected 1 item, got %d", len(p.Items))
	}
	item := p.Items[0]
	if item.URL != srv.URL+"/preset/star.png" {
		t.Errorf("expected primary URL to point to upstream, got %q", item.URL)
	}
	if !strings.HasPrefix(item.FallbackURL, "assets/") {
		t.Errorf("expected fallbackUrl to start with assets/, got %q", item.FallbackURL)
	}
	if _, err := os.Stat(filepath.Join(outDir, filepath.FromSlash(item.FallbackURL))); err != nil {
		t.Errorf("expected fallback asset file on disk: %v", err)
	}
	if _, err := os.Stat(filepath.Join(outDir, filepath.FromSlash(item.StaticURL))); err != nil {
		t.Errorf("expected static asset file on disk: %v", err)
	}
}

func TestNameplatesOutputPaletteColorAndScopedDedup(t *testing.T) {
	tmp := t.TempDir()
	decDir := filepath.Join(tmp, "custom", "decorations")
	npDir := filepath.Join(tmp, "custom", "nameplates")
	outDir := filepath.Join(tmp, "dist")
	if err := os.MkdirAll(decDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(npDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Same visual bytes used once as decoration and once as nameplate:
	// scoped dedup per type must keep BOTH (one decoration + one nameplate).
	pinkArt := makeAPNG(buildRingPNG(288, 288, color.NRGBA{244, 114, 182, 255}))
	_ = os.WriteFile(filepath.Join(decDir, "Sakura_Halo.png"), pinkArt, 0o644)
	_ = os.WriteFile(filepath.Join(npDir, "Cherry_Blossoms.png"), pinkArt, 0o644)

	var logBuf bytes.Buffer
	summary, err := RunBuild(context.Background(), sources.NewClient(), Options{
		PackID:         "suite-test",
		PackName:       "Suite Test",
		PackVersion:    "1.0.0",
		OutputDir:      outDir,
		MaxSize:        288,
		Concurrency:    2,
		ConvertWebP:    false,
		DHashThreshold: 4,
		Sources: []sources.SourceConfig{
			{ID: "custom", Type: "custom", Enabled: true, Priority: 1, Path: filepath.Join(tmp, "custom"), Category: "custom"},
		},
		Out: &logBuf,
	})
	if err != nil {
		t.Fatalf("RunBuild failed: %v", err)
	}
	if summary.DecorationCount != 1 || summary.NameplateCount != 1 {
		t.Fatalf("expected 1 decoration and 1 nameplate, got dec=%d np=%d", summary.DecorationCount, summary.NameplateCount)
	}

	rawPack, err := os.ReadFile(filepath.Join(outDir, "pack.json"))
	if err != nil {
		t.Fatal(err)
	}
	var p pack.Pack
	if err := json.Unmarshal(rawPack, &p); err != nil {
		t.Fatal(err)
	}
	var sawNP bool
	for _, it := range p.Items {
		if it.Type == pack.TypeNameplate {
			sawNP = true
			if !strings.HasPrefix(it.URL, "assets/nameplates/") {
				t.Errorf("expected nameplate in assets/nameplates/, got %q", it.URL)
			}
			if !strings.HasPrefix(it.PaletteColor, "#") || len(it.PaletteColor) != 7 {
				t.Errorf("expected #rrggbb paletteColor, got %q", it.PaletteColor)
			}
		}
	}
	if !sawNP {
		t.Fatalf("missing nameplate item in pack.json")
	}
}

func TestFastCatalogDeduplicatesByDiscordHashWithoutDownloadingAssets(t *testing.T) {
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/wick.json":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[
				{"id":"thor","label":"Thor","url":"https://cdn.discordapp.com/avatar-decoration-presets/a_0c0eeb351ae2cf48c6e1eee2cae49d40.png"},
				{"id":"thor_dup","label":"Thor Alt Name","url":"https://cdn.discordapp.com/avatar-decoration-presets/a_0c0eeb351ae2cf48c6e1eee2cae49d40.webp?size=96"},
				{"id":"doom","label":"Doctor Doom","url":"https://cdn.discordapp.com/avatar-decoration-presets/a_a554c2bda1a3b52d4879c3fc3005163b.png"}
			]`))
		default:
			t.Errorf("fast-catalog should not fetch raw image asset %s", r.URL.Path)
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	outDir := filepath.Join(t.TempDir(), "fast")
	var logBuf bytes.Buffer
	summary, err := RunBuild(context.Background(), sources.NewClient(), Options{
		PackID:      "fast-pack",
		PackName:    "Fast Pack",
		PackVersion: "1.0.0",
		OutputDir:   outDir,
		FastCatalog: true,
		MaxSize:     288,
		Sources: []sources.SourceConfig{
			{ID: "wickstudio", Type: "wickstudio", Enabled: true, Priority: 5, URL: srv.URL + "/wick.json"},
		},
		Out: &logBuf,
	})
	if err != nil {
		t.Fatalf("FastCatalog RunBuild failed: %v", err)
	}
	if summary.DecorationCount != 2 || summary.ExactDupesRemoved != 1 {
		t.Fatalf("expected 2 decorations + 1 dupe removed, got dec=%d dup=%d", summary.DecorationCount, summary.ExactDupesRemoved)
	}
	rawPack, err := os.ReadFile(filepath.Join(outDir, "pack.json"))
	if err != nil {
		t.Fatal(err)
	}
	var p pack.Pack
	if err := json.Unmarshal(rawPack, &p); err != nil {
		t.Fatal(err)
	}
	if len(p.Items) != 2 {
		t.Fatalf("expected 2 items in pack.json, got %d", len(p.Items))
	}
	for _, it := range p.Items {
		if it.Category == "" {
			t.Errorf("expected non-empty semantic category")
		}
		if !strings.Contains(it.StaticURL, "passthrough=false") {
			t.Errorf("expected staticUrl with passthrough=false, got %q", it.StaticURL)
		}
		if len(it.SHA256) != 64 {
			t.Errorf("expected 64-hex sha256, got %q", it.SHA256)
		}
	}
}

func TestThreeLimsMirrorBackupResumeAndVerify(t *testing.T) {
	layer0 := makeAPNG(buildRingPNG(288, 288, color.NRGBA{244, 114, 182, 255}))
	layer1 := makeAPNG(buildRingPNG(288, 288, color.NRGBA{168, 85, 247, 255}))
	thumb := buildRingPNG(288, 288, color.NRGBA{244, 114, 182, 255})

	var assetHits int
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/catalog.js":
			w.Header().Set("Content-Type", "application/javascript")
			_, _ = w.Write([]byte(`/* test */
window.DISCORD_CATALOG={"categoriesEn":["Anime"],"decorations":[],"effects":[{"s":"eff1","n":"Sakura","ne":"Sakura Petals","t":"` + srv.URL + `/thumb.png","r":"` + srv.URL + `/thumb.png","c":0,"e":[["` + srv.URL + `/layer0.png",0,2800,0,0,1,[]],["` + srv.URL + `/layer1.png",1,4000,2400,0,2,[]]]}],"nameplates":[]};`))
		case "/layer0.png":
			assetHits++
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(layer0)
		case "/layer1.png":
			assetHits++
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(layer1)
		case "/thumb.png":
			assetHits++
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(thumb)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	tmp := t.TempDir()
	outDir := filepath.Join(tmp, "dist")
	backupDir := filepath.Join(tmp, "backup")

	opts := Options{
		PackID:      "waluna-cosmetics",
		PackName:    "Waluna Cosmetics",
		PackVersion: "1.0.0",
		OutputDir:   outDir,
		Mirror:      true,
		BackupDir:   backupDir,
		Resume:      true,
		MaxSize:     288,
		Concurrency: 2,
		ConvertWebP: false,
		Sources: []sources.SourceConfig{
			{ID: "3limssmile", Type: "3limssmile", Enabled: true, Priority: 3, URL: srv.URL + "/catalog.js"},
		},
		Out: &bytes.Buffer{},
	}

	// Run 1: downloads all layers + thumb, saves snapshot & checksums
	sum1, err := RunBuild(context.Background(), sources.NewClient(), opts)
	if err != nil {
		t.Fatalf("Run 1 failed: %v", err)
	}
	if sum1.ProfileEffectCount != 1 {
		t.Fatalf("expected 1 profile effect, got %d", sum1.ProfileEffectCount)
	}
	if sum1.SnapshotsSaved != 1 {
		t.Fatalf("expected 1 snapshot saved, got %d", sum1.SnapshotsSaved)
	}
	firstHits := assetHits
	if firstHits < 3 {
		t.Fatalf("expected >= 3 asset hits on first run, got %d", firstHits)
	}

	// Verify pack.json credits include 3limssmile
	rawPack, err := os.ReadFile(filepath.Join(outDir, "pack.json"))
	if err != nil {
		t.Fatal(err)
	}
	var p pack.Pack
	if err := json.Unmarshal(rawPack, &p); err != nil {
		t.Fatal(err)
	}
	var has3limsCredit bool
	for _, c := range p.Credits {
		if strings.Contains(c.URL, "3limssmile/Discord-Profile-Editor") {
			has3limsCredit = true
		}
	}
	if !has3limsCredit {
		t.Fatalf("expected 3limssmile credit in pack.json, got %+v", p.Credits)
	}

	// Run 2: --resume must skip all media HTTP downloads
	sum2, err := RunBuild(context.Background(), sources.NewClient(), opts)
	if err != nil {
		t.Fatalf("Run 2 failed: %v", err)
	}
	if assetHits != firstHits {
		t.Fatalf("expected 0 new asset downloads on --resume run, got %d new hits", assetHits-firstHits)
	}
	if sum2.ResumedFromBackup < 3 {
		t.Fatalf("expected >= 3 resumed files, got %d", sum2.ResumedFromBackup)
	}

	// --verify-backup must pass with 0 missing / 0 corrupted
	rep, err := RunVerifyBackup(outDir, &bytes.Buffer{})
	if err != nil {
		t.Fatalf("RunVerifyBackup failed: %v", err)
	}
	if !rep.OK() || rep.FilesChecked < 3 {
		t.Fatalf("expected clean backup verification, got %+v", rep)
	}
}

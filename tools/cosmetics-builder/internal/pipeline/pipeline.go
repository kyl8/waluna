package pipeline

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"waluna/tools/cosmetics-builder/internal/dedup"
	"waluna/tools/cosmetics-builder/internal/media"
	"waluna/tools/cosmetics-builder/internal/pack"
	"waluna/tools/cosmetics-builder/internal/sources"
)

type Options struct {
	PackID          string
	PackName        string
	PackVersion     string
	OutputDir       string
	BaseURL         string
	FallbackBaseURL string
	PreferUpstream  bool
	NoAssets        bool
	FastCatalog     bool
	MaxSize         int
	MaxPerSource    int
	Concurrency     int
	ConvertWebP     bool
	DHashThreshold  int
	Sources         []sources.SourceConfig
	Out             io.Writer
}

type BuildSummary struct {
	SourcesChecked         int
	TotalScanned           int
	FetchErrors            int
	ExactDupesRemoved      int
	PerceptualDupesRemoved int
	DecorationCount        int
	NameplateCount         int
	AnimatedCount          int
	StaticCount            int
	TotalBytes             int64
	PackPath               string
	Warnings               []string
}

// RunCheckOnly checks reachability, freshness, item counts, and estimated animated ratios.
func RunCheckOnly(ctx context.Context, client *sources.Client, opts Options) []sources.CheckReport {
	out := opts.Out
	if out == nil {
		out = os.Stdout
	}
	enabled := enabledSources(opts.Sources)
	reports := make([]sources.CheckReport, len(enabled))

	var wg sync.WaitGroup
	sem := make(chan struct{}, max(1, opts.Concurrency))
	for i, sc := range enabled {
		wg.Add(1)
		go func(idx int, cfg sources.SourceConfig) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			_, rep := client.Discover(ctx, cfg, opts.MaxSize)
			reports[idx] = rep
		}(i, sc)
	}
	wg.Wait()

	fmt.Fprintf(out, "%-14s %-14s %-12s %7s %7s %10s  %s\n", "SOURCE", "STATUS", "UPDATED", "DECORS", "PLATES", "ANIMATED", "NOTE")
	fmt.Fprintf(out, "%s\n", strings.Repeat("-", 96))
	for _, r := range reports {
		ratio := "-"
		if r.ItemCount > 0 {
			pct := float64(r.AnimatedCount) * 100.0 / float64(r.ItemCount)
			ratio = fmt.Sprintf("%.0f%%", pct)
		}
		decCount := r.DecorationCount
		if decCount == 0 && r.NameplateCount == 0 && r.ItemCount > 0 {
			decCount = r.ItemCount
		}
		fmt.Fprintf(out, "%-14s %-14s %-12s %7d %7d %10s  %s\n",
			r.ID, r.Status, r.UpdatedAt, decCount, r.NameplateCount, ratio, r.Note)
	}
	return reports
}

// RunBuild discovers, concurrently fetches/inspects, deduplicates, normalizes, and writes pack.json + assets/.
func RunBuild(ctx context.Context, client *sources.Client, opts Options) (*BuildSummary, error) {
	out := opts.Out
	if out == nil {
		out = os.Stdout
	}
	if opts.Concurrency <= 0 {
		opts.Concurrency = 8
	}
	if opts.MaxSize <= 0 {
		opts.MaxSize = 288
	}

	enabled := enabledSources(opts.Sources)
	summary := &BuildSummary{SourcesChecked: len(enabled)}

	var discovered []sources.DiscoveredItem
	for _, sc := range enabled {
		items, rep := client.Discover(ctx, sc, opts.MaxSize)
		if opts.MaxPerSource > 0 && len(items) > opts.MaxPerSource {
			items = capBalancedByType(items, opts.MaxPerSource)
		}
		fmt.Fprintf(out, "[source:%s] status=%s items=%d (%s)\n", rep.ID, rep.Status, len(items), rep.Note)
		discovered = append(discovered, items...)
	}

	if opts.FastCatalog {
		return runFastCatalogBuild(discovered, summary, opts, out)
	}

	type fetchResult struct {
		candidate *dedup.Candidate
		err       error
	}

	jobs := make(chan sources.DiscoveredItem)
	results := make(chan fetchResult, opts.Concurrency*2)

	var wg sync.WaitGroup
	for w := 0; w < opts.Concurrency; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for item := range jobs {
				cand, err := fetchAndInspect(ctx, client, item)
				results <- fetchResult{candidate: cand, err: err}
			}
		}()
	}

	go func() {
		for _, item := range discovered {
			select {
			case <-ctx.Done():
				break
			case jobs <- item:
			}
		}
		close(jobs)
		wg.Wait()
		close(results)
	}()

	deduper := dedup.New(opts.DHashThreshold)
	for res := range results {
		if res.err != nil {
			summary.FetchErrors++
			continue
		}
		if res.candidate != nil {
			deduper.Add(res.candidate)
		}
	}

	summary.TotalScanned = deduper.Stats.TotalScanned
	summary.ExactDupesRemoved = deduper.Stats.ExactDupesRemoved
	summary.PerceptualDupesRemoved = deduper.Stats.PerceptualDupesRemoved

	decAssetsDir := filepath.Join(opts.OutputDir, "assets", "decorations")
	npAssetsDir := filepath.Join(opts.OutputDir, "assets", "nameplates")
	if !opts.NoAssets {
		if err := os.MkdirAll(decAssetsDir, 0o755); err != nil {
			return nil, err
		}
		if err := os.MkdirAll(npAssetsDir, 0o755); err != nil {
			return nil, err
		}
	}

	warnSet := make(map[string]bool)
	p := &pack.Pack{
		ID:              defaultString(opts.PackID, "waluna-cosmetics"),
		Name:            defaultString(opts.PackName, "Waluna Cosmetics"),
		Version:         defaultString(opts.PackVersion, "1.0.0"),
		BaseURL:         strings.TrimRight(strings.TrimSpace(opts.BaseURL), "/"),
		FallbackBaseURL: strings.TrimRight(strings.TrimSpace(opts.FallbackBaseURL), "/"),
		Items:           make([]pack.Item, 0, len(deduper.Winners())),
	}

	writtenDecAssets := make(map[string]bool)
	writtenNpAssets := make(map[string]bool)

	for _, winner := range deduper.Winners() {
		itemType := winner.Type
		if itemType != pack.TypeNameplate {
			itemType = pack.TypeDecoration
		}
		slug := pack.Slugify(winner.Name)
		shortHash := winner.SHA256
		if len(shortHash) > 6 {
			shortHash = shortHash[:6]
		}
		itemID := fmt.Sprintf("%s-%s", slug, shortHash)

		targetDir := decAssetsDir
		relSubdir := "assets/decorations/"
		writtenSet := writtenDecAssets
		maxDim := opts.MaxSize
		if itemType == pack.TypeNameplate {
			targetDir = npAssetsDir
			relSubdir = "assets/nameplates/"
			writtenSet = writtenNpAssets
			maxDim = 640 // preserve wide 16:3 nameplate clarity
		}

		exportOpts := media.ExportOptions{
			MaxSize:     maxDim,
			ConvertWebP: opts.ConvertWebP,
		}

		var itemURL, fallbackURL, staticURL, outSHA, paletteColor string
		if itemType == pack.TypeNameplate {
			paletteColor = media.ExtractDominantColor(winner.FirstFrame)
		}

		if opts.NoAssets {
			if winner.RemoteURL == "" {
				continue
			}
			itemURL = winner.RemoteURL
			outSHA = winner.SHA256
		} else {
			info := &media.Info{
				Format:     detectFormatFromBytes(winner.Raw),
				Animated:   winner.Animated,
				Width:      winner.Width,
				Height:     winner.Height,
				SHA256:     winner.SHA256,
				FirstFrame: winner.FirstFrame,
			}

			mainFile, exportedSHA, warning, err := media.ExportAsset(winner.Raw, info, itemID, targetDir, exportOpts)
			if err != nil {
				summary.FetchErrors++
				continue
			}
			if warning != "" && !warnSet[warning] {
				warnSet[warning] = true
				summary.Warnings = append(summary.Warnings, warning)
			}

			staticFile := itemID + "-static.png"
			staticPath := filepath.Join(targetDir, staticFile)
			if err := media.WriteStaticPNG(winner.FirstFrame, maxDim, staticPath); err != nil {
				summary.FetchErrors++
				continue
			}

			if st, err := os.Stat(filepath.Join(targetDir, mainFile)); err == nil {
				summary.TotalBytes += st.Size()
			}
			if st, err := os.Stat(staticPath); err == nil {
				summary.TotalBytes += st.Size()
			}

			assetRel := relSubdir + mainFile
			staticURL = relSubdir + staticFile
			writtenSet[mainFile] = true
			writtenSet[staticFile] = true
			outSHA = exportedSHA

			if opts.PreferUpstream && winner.RemoteURL != "" {
				itemURL = winner.RemoteURL
				fallbackURL = assetRel
			} else {
				itemURL = assetRel
			}
		}

		if itemType == pack.TypeNameplate {
			summary.NameplateCount++
		} else {
			summary.DecorationCount++
		}
		if winner.Animated {
			summary.AnimatedCount++
		} else {
			summary.StaticCount++
		}

		scale := pack.DefaultScale
		if itemType == pack.TypeNameplate {
			scale = 0
		}

		p.Items = append(p.Items, pack.Item{
			ID:           itemID,
			Type:         itemType,
			Name:         winner.Name,
			Category:     defaultString(winner.Category, "general"),
			Source:       winner.Source,
			Animated:     winner.Animated,
			URL:          itemURL,
			FallbackURL:  fallbackURL,
			StaticURL:    staticURL,
			Scale:        scale,
			PaletteColor: paletteColor,
			SHA256:       outSHA,
		})
	}

	if !opts.NoAssets && len(p.Items) > 0 {
		for _, pair := range []struct {
			dir  string
			keep map[string]bool
		}{
			{decAssetsDir, writtenDecAssets},
			{npAssetsDir, writtenNpAssets},
		} {
			if entries, err := os.ReadDir(pair.dir); err == nil {
				for _, entry := range entries {
					if entry.IsDir() {
						continue
					}
					if !pair.keep[entry.Name()] {
						_ = os.Remove(filepath.Join(pair.dir, entry.Name()))
					}
				}
			}
		}
		// Clean legacy flat files in assets/ root when structured subfolders are populated
		if entries, err := os.ReadDir(filepath.Join(opts.OutputDir, "assets")); err == nil {
			for _, entry := range entries {
				if !entry.IsDir() {
					_ = os.Remove(filepath.Join(opts.OutputDir, "assets", entry.Name()))
				}
			}
		}
	}

	packPath, err := pack.WriteJSON(opts.OutputDir, p)
	if err != nil {
		return nil, err
	}
	summary.PackPath = packPath

	for _, w := range summary.Warnings {
		fmt.Fprintf(out, "[warn] %s\n", w)
	}
	fmt.Fprintf(out, "\nBuild summary:\n")
	fmt.Fprintf(out, "  sources checked:          %d\n", summary.SourcesChecked)
	fmt.Fprintf(out, "  total scanned:            %d\n", summary.TotalScanned)
	fmt.Fprintf(out, "  decorations:              %d\n", summary.DecorationCount)
	fmt.Fprintf(out, "  nameplates:               %d\n", summary.NameplateCount)
	fmt.Fprintf(out, "  exact dupes removed:      %d\n", summary.ExactDupesRemoved)
	fmt.Fprintf(out, "  perceptual dupes removed: %d\n", summary.PerceptualDupesRemoved)
	fmt.Fprintf(out, "  animated count:           %d\n", summary.AnimatedCount)
	fmt.Fprintf(out, "  static count:             %d\n", summary.StaticCount)
	fmt.Fprintf(out, "  fetch/decode errors:      %d\n", summary.FetchErrors)
	fmt.Fprintf(out, "  total size:               %.2f MB\n", float64(summary.TotalBytes)/(1024.0*1024.0))
	fmt.Fprintf(out, "  output pack:              %s\n", summary.PackPath)

	return summary, nil
}

func fetchAndInspect(ctx context.Context, client *sources.Client, item sources.DiscoveredItem) (*dedup.Candidate, error) {
	var raw []byte
	var err error
	if item.LocalPath != "" {
		raw, err = os.ReadFile(item.LocalPath)
		if err != nil {
			return nil, err
		}
	} else if item.RemoteURL != "" {
		var status int
		raw, status, err = client.FetchBytes(ctx, item.RemoteURL, media.MaxAssetBytes)
		if err != nil {
			return nil, err
		}
		if status != http.StatusOK {
			return nil, fmt.Errorf("HTTP %d", status)
		}
	} else {
		return nil, fmt.Errorf("item has neither localPath nor remoteURL")
	}

	info, err := media.Inspect(raw)
	if err != nil {
		return nil, err
	}
	dhash := dedup.ComputeAlphaDHash(info.FirstFrame)
	itemType := item.Type
	if itemType != pack.TypeNameplate {
		itemType = pack.TypeDecoration
	}
	return &dedup.Candidate{
		Type:           itemType,
		Name:           item.Name,
		Category:       item.Category,
		Source:         item.Source,
		SourcePriority: item.SourcePriority,
		RemoteURL:      item.RemoteURL,
		Animated:       info.Animated,
		Width:          info.Width,
		Height:         info.Height,
		SHA256:         info.SHA256,
		DHash:          dhash,
		Raw:            raw,
		FirstFrame:     info.FirstFrame,
	}, nil
}

func detectFormatFromBytes(raw []byte) media.Format {
	if len(raw) >= 12 && string(raw[:4]) == "RIFF" && string(raw[8:12]) == "WEBP" {
		return media.FormatWebP
	}
	if len(raw) >= 6 && (string(raw[:6]) == "GIF87a" || string(raw[:6]) == "GIF89a") {
		return media.FormatGIF
	}
	if len(raw) >= 4 && raw[0] == 0x1A && raw[1] == 0x45 && raw[2] == 0xDF && raw[3] == 0xA3 {
		return media.FormatWebM
	}
	return media.FormatPNG
}

func enabledSources(all []sources.SourceConfig) []sources.SourceConfig {
	out := make([]sources.SourceConfig, 0, len(all))
	for _, sc := range all {
		if sc.Enabled {
			out = append(out, sc)
		}
	}
	return out
}

func defaultString(v, fallback string) string {
	if strings.TrimSpace(v) == "" {
		return fallback
	}
	return strings.TrimSpace(v)
}

func capBalancedByType(items []sources.DiscoveredItem, limit int) []sources.DiscoveredItem {
	var decs, nps []sources.DiscoveredItem
	for _, it := range items {
		if it.Type == pack.TypeNameplate {
			nps = append(nps, it)
		} else {
			decs = append(decs, it)
		}
	}
	if len(nps) == 0 {
		return decs[:min(limit, len(decs))]
	}
	if len(decs) == 0 {
		return nps[:min(limit, len(nps))]
	}
	half := max(1, limit/2)
	takeDec := min(half, len(decs))
	takeNp := min(limit-takeDec, len(nps))
	out := make([]sources.DiscoveredItem, 0, takeDec+takeNp)
	out = append(out, decs[:takeDec]...)
	out = append(out, nps[:takeNp]...)
	return out
}

func runFastCatalogBuild(
	discovered []sources.DiscoveredItem,
	summary *BuildSummary,
	opts Options,
	out io.Writer,
) (*BuildSummary, error) {
	type fastEntry struct {
		item sources.DiscoveredItem
		hash string
	}

	byDiscordHash := make(map[string]*fastEntry)
	byNameKey := make(map[string]*fastEntry)
	var winners []*fastEntry

	preferIncoming := func(inc, cur sources.DiscoveredItem) bool {
		if inc.LikelyAnimated != cur.LikelyAnimated {
			return inc.LikelyAnimated
		}
		if inc.SourcePriority != cur.SourcePriority {
			return inc.SourcePriority < cur.SourcePriority
		}
		// Prefer shorter cleaner Discord CDN URL or one with staticUrl when tied
		if (inc.StaticURL != "") != (cur.StaticURL != "") {
			return inc.StaticURL != ""
		}
		return false
	}

	for _, raw := range discovered {
		if strings.TrimSpace(raw.RemoteURL) == "" {
			continue
		}
		summary.TotalScanned++
		itemType := raw.Type
		if itemType != pack.TypeNameplate {
			itemType = pack.TypeDecoration
		}
		raw.Type = itemType
		if raw.Name == "" {
			raw.Name = "Cosmetic"
		}

		dHash := sources.ExtractDiscordPresetHash(raw.RemoteURL)
		hashKey := ""
		if dHash != "" {
			hashKey = itemType + "::hash::" + dHash
		}
		nameKey := itemType + "::name::" + pack.Slugify(raw.Name)

		var existing *fastEntry
		if hashKey != "" {
			existing = byDiscordHash[hashKey]
		}
		if existing == nil {
			existing = byNameKey[nameKey]
		}

		if existing != nil {
			summary.ExactDupesRemoved++
			if preferIncoming(raw, existing.item) {
				if raw.StaticURL == "" && existing.item.StaticURL != "" {
					raw.StaticURL = existing.item.StaticURL
				}
				if len(existing.item.Name) > 0 && len(existing.item.Name) < len(raw.Name) && len(raw.Name) >= 36 {
					raw.Name = existing.item.Name
				}
				existing.item = raw
			} else {
				if existing.item.StaticURL == "" && raw.StaticURL != "" {
					existing.item.StaticURL = raw.StaticURL
				}
				if len(raw.Name) > 0 && len(raw.Name) < len(existing.item.Name) && len(existing.item.Name) >= 36 {
					existing.item.Name = raw.Name
				}
			}
			if hashKey != "" && byDiscordHash[hashKey] == nil {
				byDiscordHash[hashKey] = existing
			}
			if byNameKey[nameKey] == nil {
				byNameKey[nameKey] = existing
			}
			continue
		}

		entry := &fastEntry{item: raw, hash: dHash}
		winners = append(winners, entry)
		if hashKey != "" {
			byDiscordHash[hashKey] = entry
		}
		byNameKey[nameKey] = entry
	}

	p := &pack.Pack{
		ID:              defaultString(opts.PackID, "waluna-cosmetics"),
		Name:            defaultString(opts.PackName, "Waluna Cosmetics"),
		Version:         defaultString(opts.PackVersion, "1.0.0"),
		BaseURL:         strings.TrimRight(strings.TrimSpace(opts.BaseURL), "/"),
		FallbackBaseURL: strings.TrimRight(strings.TrimSpace(opts.FallbackBaseURL), "/"),
		Items:           make([]pack.Item, 0, len(winners)),
	}

	for _, entry := range winners {
		it := entry.item
		sum := sha256.Sum256([]byte(it.Type + ":" + it.RemoteURL))
		fullSHA := hex.EncodeToString(sum[:])
		slug := pack.Slugify(it.Name)
		itemID := fmt.Sprintf("%s-%s", slug, fullSHA[:6])

		scale := pack.DefaultScale
		paletteColor := ""
		if it.Type == pack.TypeNameplate {
			scale = 0
			paletteColor = "#71717a"
			summary.NameplateCount++
		} else {
			summary.DecorationCount++
		}
		if it.LikelyAnimated {
			summary.AnimatedCount++
		} else {
			summary.StaticCount++
		}

		p.Items = append(p.Items, pack.Item{
			ID:           itemID,
			Type:         it.Type,
			Name:         it.Name,
			Category:     defaultString(it.Category, "discord"),
			Source:       it.Source,
			Animated:     it.LikelyAnimated,
			URL:          it.RemoteURL,
			StaticURL:    it.StaticURL,
			Scale:        scale,
			PaletteColor: paletteColor,
			SHA256:       fullSHA,
		})
	}

	packPath, err := pack.WriteJSON(opts.OutputDir, p)
	if err != nil {
		return nil, err
	}
	summary.PackPath = packPath

	fmt.Fprintf(out, "\nFast catalog build summary:\n")
	fmt.Fprintf(out, "  sources checked:          %d\n", summary.SourcesChecked)
	fmt.Fprintf(out, "  total scanned:            %d\n", summary.TotalScanned)
	fmt.Fprintf(out, "  decorations:              %d\n", summary.DecorationCount)
	fmt.Fprintf(out, "  nameplates:               %d\n", summary.NameplateCount)
	fmt.Fprintf(out, "  duplicates removed:       %d\n", summary.ExactDupesRemoved)
	fmt.Fprintf(out, "  animated count:           %d\n", summary.AnimatedCount)
	fmt.Fprintf(out, "  static count:             %d\n", summary.StaticCount)
	fmt.Fprintf(out, "  output pack:              %s\n", summary.PackPath)

	return summary, nil
}

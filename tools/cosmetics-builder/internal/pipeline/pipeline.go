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
	"sync/atomic"

	"waluna/tools/cosmetics-builder/internal/backup"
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
	Mirror          bool
	BackupDir       string
	Resume          bool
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
	ProfileEffectCount     int
	AnimatedCount          int
	StaticCount            int
	ResumedFromBackup      int
	SnapshotsSaved         int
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

	fmt.Fprintf(out, "%-14s %-14s %-12s %7s %7s %7s %10s  %s\n", "SOURCE", "STATUS", "UPDATED", "DECORS", "PLATES", "EFFECTS", "ANIMATED", "NOTE")
	fmt.Fprintf(out, "%s\n", strings.Repeat("-", 106))
	for _, r := range reports {
		ratio := "-"
		if r.ItemCount > 0 {
			pct := float64(r.AnimatedCount) * 100.0 / float64(r.ItemCount)
			ratio = fmt.Sprintf("%.0f%%", pct)
		}
		decCount := r.DecorationCount
		if decCount == 0 && r.NameplateCount == 0 && r.ProfileEffectCount == 0 && r.ItemCount > 0 {
			decCount = r.ItemCount
		}
		fmt.Fprintf(out, "%-14s %-14s %-12s %7d %7d %7d %10s  %s\n",
			r.ID, r.Status, r.UpdatedAt, decCount, r.NameplateCount, r.ProfileEffectCount, ratio, r.Note)
	}
	return reports
}

// RunVerifyBackup checks all local asset files referenced by <outputDir>/pack.json against SHA-256 hashes.
func RunVerifyBackup(outputDir string, out io.Writer) (*backup.VerifyReport, error) {
	if out == nil {
		out = os.Stdout
	}
	rep, err := backup.VerifyOutput(outputDir)
	if err != nil {
		return nil, err
	}
	fmt.Fprintf(out, "Backup verification (%s):\n", rep.PackPath)
	fmt.Fprintf(out, "  items checked:    %d\n", rep.ItemsChecked)
	fmt.Fprintf(out, "  files checked:    %d\n", rep.FilesChecked)
	fmt.Fprintf(out, "  missing files:    %d\n", len(rep.MissingFiles))
	fmt.Fprintf(out, "  corrupted files:  %d\n", len(rep.CorruptedFiles))
	for _, m := range rep.MissingFiles {
		fmt.Fprintf(out, "  [missing] %s\n", m)
	}
	for _, c := range rep.CorruptedFiles {
		fmt.Fprintf(out, "  [corrupt] %s\n", c)
	}
	return rep, nil
}

// RunBuild discovers, concurrently fetches/inspects, deduplicates, mirrors, and writes pack.json + assets/.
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

	var backupMgr *backup.Manager
	if strings.TrimSpace(opts.BackupDir) != "" {
		var err error
		backupMgr, err = backup.Load(opts.BackupDir)
		if err != nil {
			return nil, fmt.Errorf("init backup dir %s: %w", opts.BackupDir, err)
		}
	}

	summary := &BuildSummary{}
	var savedSnapshots int64
	if backupMgr != nil {
		prevOnSnap := client.OnSnapshot
		prevFallback := client.FallbackSnapshot
		client.OnSnapshot = func(sourceID string, raw []byte) {
			if p, err := backupMgr.SaveSnapshot(sourceID, raw); err == nil && p != "" {
				atomic.AddInt64(&savedSnapshots, 1)
			}
			if prevOnSnap != nil {
				prevOnSnap(sourceID, raw)
			}
		}
		client.FallbackSnapshot = func(sourceID string) ([]byte, string, bool) {
			if data, p, ok := backupMgr.LatestSnapshot(sourceID); ok {
				return data, p, true
			}
			if prevFallback != nil {
				return prevFallback(sourceID)
			}
			return nil, "", false
		}
		defer func() {
			client.OnSnapshot = prevOnSnap
			client.FallbackSnapshot = prevFallback
		}()
	}

	enabled := enabledSources(opts.Sources)
	summary.SourcesChecked = len(enabled)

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
		res, err := runFastCatalogBuild(discovered, summary, opts, out)
		if backupMgr != nil {
			_ = backupMgr.Flush()
		}
		return res, err
	}

	var singleAssetItems []sources.DiscoveredItem
	var effectItems []sources.DiscoveredItem
	for _, item := range discovered {
		if item.Type == pack.TypeProfileEffect {
			effectItems = append(effectItems, item)
		} else {
			singleAssetItems = append(singleAssetItems, item)
		}
	}

	var resumedCount int64
	fetchRaw := func(localPath, remoteURL string) ([]byte, error) {
		if localPath != "" {
			return os.ReadFile(localPath)
		}
		if remoteURL == "" {
			return nil, fmt.Errorf("item has neither localPath nor remoteURL")
		}
		if opts.Resume && backupMgr != nil {
			if cached, _, ok := backupMgr.LookupResume(remoteURL, opts.OutputDir); ok {
				atomic.AddInt64(&resumedCount, 1)
				return cached, nil
			}
		}
		raw, status, err := client.FetchBytes(ctx, remoteURL, media.MaxAssetBytes)
		if err != nil {
			return nil, err
		}
		if status != http.StatusOK {
			return nil, fmt.Errorf("HTTP %d", status)
		}
		return raw, nil
	}

	// Stage A: Concurrent fetch & 2-stage dedup for Decorations + Nameplates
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
				cand, err := fetchAndInspect(item, fetchRaw)
				results <- fetchResult{candidate: cand, err: err}
			}
		}()
	}

	go func() {
		for _, item := range singleAssetItems {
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
	effAssetsDir := filepath.Join(opts.OutputDir, "assets", "profile_effects")
	if !opts.NoAssets {
		for _, dir := range []string{decAssetsDir, npAssetsDir, effAssetsDir} {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, err
			}
		}
	}

	warnSet := make(map[string]bool)
	var warnMu sync.Mutex
	addWarning := func(w string) {
		if w == "" {
			return
		}
		warnMu.Lock()
		if !warnSet[w] {
			warnSet[w] = true
			summary.Warnings = append(summary.Warnings, w)
		}
		warnMu.Unlock()
	}

	p := &pack.Pack{
		ID:              defaultString(opts.PackID, "waluna-cosmetics"),
		Name:            defaultString(opts.PackName, "Waluna Cosmetics"),
		Version:         defaultString(opts.PackVersion, "1.0.0"),
		BaseURL:         strings.TrimRight(strings.TrimSpace(opts.BaseURL), "/"),
		FallbackBaseURL: strings.TrimRight(strings.TrimSpace(opts.FallbackBaseURL), "/"),
		Items:           make([]pack.Item, 0, len(deduper.Winners())+len(effectItems)),
	}

	writtenDecAssets := make(map[string]bool)
	writtenNpAssets := make(map[string]bool)
	writtenEffDirs := make(map[string]bool)
	usedSources := make(map[string]bool)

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
			maxDim = 640
		}

		exportOpts := media.ExportOptions{
			MaxSize:     maxDim,
			ConvertWebP: opts.ConvertWebP,
		}

		var itemURL, fallbackURL, staticURL, fallbackStaticURL, outSHA, paletteColor string
		if itemType == pack.TypeNameplate {
			paletteColor = winner.PaletteColor
			if paletteColor == "" || paletteColor == "#71717a" {
				if extracted := media.ExtractDominantColor(winner.FirstFrame); extracted != "" {
					paletteColor = extracted
				}
			}
		}

		if opts.NoAssets {
			if winner.RemoteURL == "" {
				continue
			}
			itemURL = winner.RemoteURL
			staticURL = winner.StaticURL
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
			addWarning(warning)

			staticFile := itemID + "-static.png"
			staticPath := filepath.Join(targetDir, staticFile)
			if err := media.WriteStaticPNG(winner.FirstFrame, maxDim, staticPath); err != nil {
				summary.FetchErrors++
				continue
			}

			var mainSize int64
			if st, err := os.Stat(filepath.Join(targetDir, mainFile)); err == nil {
				mainSize = st.Size()
				summary.TotalBytes += mainSize
			}
			if st, err := os.Stat(staticPath); err == nil {
				summary.TotalBytes += st.Size()
			}

			assetRel := relSubdir + mainFile
			staticRel := relSubdir + staticFile
			writtenSet[mainFile] = true
			writtenSet[staticFile] = true
			outSHA = exportedSHA

			if backupMgr != nil && winner.RemoteURL != "" {
				backupMgr.Record(winner.RemoteURL, exportedSHA, assetRel, mainSize)
			}

			if opts.PreferUpstream && winner.RemoteURL != "" {
				itemURL = winner.RemoteURL
				fallbackURL = assetRel
				if winner.StaticURL != "" {
					staticURL = winner.StaticURL
					fallbackStaticURL = staticRel
				} else {
					staticURL = staticRel
				}
			} else {
				itemURL = assetRel
				staticURL = staticRel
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
		usedSources[winner.Source] = true

		scale := pack.DefaultScale
		if itemType == pack.TypeNameplate {
			scale = 0
		}

		p.Items = append(p.Items, pack.Item{
			ID:                itemID,
			Type:              itemType,
			Name:              winner.Name,
			Category:          defaultString(winner.Category, "general"),
			Source:            winner.Source,
			Animated:          winner.Animated,
			URL:               itemURL,
			FallbackURL:       fallbackURL,
			StaticURL:         staticURL,
			FallbackStaticURL: fallbackStaticURL,
			Scale:             scale,
			PaletteColor:      paletteColor,
			SHA256:            outSHA,
		})
	}

	// Stage B: Deduplicate & mirror multi-layer Profile Effects concurrently
	dedupedEffects, effDupes := deduplicateDiscoveredEffects(effectItems)
	summary.TotalScanned += len(effectItems)
	summary.ExactDupesRemoved += effDupes

	type effectBuildRes struct {
		item     *pack.Item
		dirName  string
		bytesOut int64
		err      error
	}

	if len(dedupedEffects) > 0 {
		effJobs := make(chan sources.DiscoveredItem)
		effResults := make(chan effectBuildRes, opts.Concurrency*2)
		var effWG sync.WaitGroup
		for w := 0; w < opts.Concurrency; w++ {
			effWG.Add(1)
			go func() {
				defer effWG.Done()
				for eff := range effJobs {
					it, dirName, sz, err := processProfileEffect(eff, fetchRaw, effAssetsDir, opts, backupMgr, addWarning)
					effResults <- effectBuildRes{item: it, dirName: dirName, bytesOut: sz, err: err}
				}
			}()
		}
		go func() {
			for _, eff := range dedupedEffects {
				select {
				case <-ctx.Done():
					break
				case effJobs <- eff:
				}
			}
			close(effJobs)
			effWG.Wait()
			close(effResults)
		}()

		seenEffectComposite := make(map[string]bool)
		for res := range effResults {
			if res.err != nil {
				summary.FetchErrors++
				continue
			}
			if res.item == nil {
				continue
			}
			if res.item.SHA256 != "" && seenEffectComposite[res.item.SHA256] {
				summary.ExactDupesRemoved++
				continue
			}
			if res.item.SHA256 != "" {
				seenEffectComposite[res.item.SHA256] = true
			}
			if res.dirName != "" {
				writtenEffDirs[res.dirName] = true
			}
			summary.TotalBytes += res.bytesOut
			summary.ProfileEffectCount++
			if res.item.Animated {
				summary.AnimatedCount++
			} else {
				summary.StaticCount++
			}
			usedSources[res.item.Source] = true
			p.Items = append(p.Items, *res.item)
		}
	}

	summary.ResumedFromBackup = int(atomic.LoadInt64(&resumedCount))
	summary.SnapshotsSaved = int(atomic.LoadInt64(&savedSnapshots))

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
		if entries, err := os.ReadDir(effAssetsDir); err == nil {
			for _, entry := range entries {
				if entry.IsDir() && !writtenEffDirs[entry.Name()] {
					_ = os.RemoveAll(filepath.Join(effAssetsDir, entry.Name()))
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

	p.Credits = buildCredits(usedSources, summary.NameplateCount > 0, summary.ProfileEffectCount > 0)

	if backupMgr != nil {
		if err := backupMgr.Flush(); err != nil {
			addWarning(fmt.Sprintf("failed to save backup checksums: %v", err))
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
	fmt.Fprintf(out, "  profile effects:          %d\n", summary.ProfileEffectCount)
	fmt.Fprintf(out, "  exact dupes removed:      %d\n", summary.ExactDupesRemoved)
	fmt.Fprintf(out, "  perceptual dupes removed: %d\n", summary.PerceptualDupesRemoved)
	fmt.Fprintf(out, "  animated count:           %d\n", summary.AnimatedCount)
	fmt.Fprintf(out, "  static count:             %d\n", summary.StaticCount)
	if summary.ResumedFromBackup > 0 {
		fmt.Fprintf(out, "  resumed from backup:      %d\n", summary.ResumedFromBackup)
	}
	if summary.SnapshotsSaved > 0 {
		fmt.Fprintf(out, "  snapshots archived:       %d\n", summary.SnapshotsSaved)
	}
	fmt.Fprintf(out, "  fetch/decode errors:      %d\n", summary.FetchErrors)
	fmt.Fprintf(out, "  total size:               %.2f MB\n", float64(summary.TotalBytes)/(1024.0*1024.0))
	fmt.Fprintf(out, "  output pack:              %s\n", summary.PackPath)

	return summary, nil
}

func deduplicateDiscoveredEffects(items []sources.DiscoveredItem) ([]sources.DiscoveredItem, int) {
	byKey := make(map[string]sources.DiscoveredItem, len(items))
	var order []string
	dupes := 0
	for _, it := range items {
		key := strings.TrimSpace(it.EffectID)
		if key == "" {
			key = pack.Slugify(it.Name)
		}
		if cur, exists := byKey[key]; exists {
			dupes++
			if (it.LikelyAnimated && !cur.LikelyAnimated) ||
				(it.LikelyAnimated == cur.LikelyAnimated && it.SourcePriority < cur.SourcePriority) {
				byKey[key] = it
			}
			continue
		}
		byKey[key] = it
		order = append(order, key)
	}
	out := make([]sources.DiscoveredItem, 0, len(order))
	for _, k := range order {
		out = append(out, byKey[k])
	}
	return out, dupes
}

func processProfileEffect(
	eff sources.DiscoveredItem,
	fetchRaw func(localPath, remoteURL string) ([]byte, error),
	effAssetsDir string,
	opts Options,
	backupMgr *backup.Manager,
	addWarning func(string),
) (*pack.Item, string, int64, error) {
	layersSpec := eff.Layers
	if len(layersSpec) == 0 {
		// Single-layer custom local effect file
		layersSpec = []sources.DiscoveredEffectLayer{{
			URL:        eff.RemoteURL,
			ZOrder:     1,
			StartMs:    0,
			DurationMs: 4000,
			Loop:       true,
			Position:   "loop",
		}}
	}

	type fetchedLayer struct {
		spec sources.DiscoveredEffectLayer
		raw  []byte
		info *media.Info
	}
	fetched := make([]fetchedLayer, 0, len(layersSpec))
	anyAnimated := false
	rawHashes := make([]string, 0, len(layersSpec))

	for idx, layer := range layersSpec {
		localPath := ""
		if idx == 0 && eff.LocalPath != "" && layer.URL == "" {
			localPath = eff.LocalPath
		}
		raw, err := fetchRaw(localPath, layer.URL)
		if err != nil {
			return nil, "", 0, err
		}
		info, err := media.Inspect(raw)
		if err != nil {
			return nil, "", 0, err
		}
		if info.Animated {
			anyAnimated = true
		}
		rawHashes = append(rawHashes, info.SHA256)
		fetched = append(fetched, fetchedLayer{spec: layer, raw: raw, info: info})
	}
	if len(fetched) == 0 {
		return nil, "", 0, fmt.Errorf("profile effect %q has no valid layers", eff.Name)
	}

	compRaw := sha256.Sum256([]byte(strings.Join(rawHashes, ":")))
	compRawHex := hex.EncodeToString(compRaw[:])
	itemID := fmt.Sprintf("%s-%s", pack.Slugify(eff.Name), compRawHex[:6])

	if opts.NoAssets {
		layersOut := make([]pack.EffectLayer, 0, len(fetched))
		for _, fl := range fetched {
			if fl.spec.URL == "" {
				continue
			}
			layersOut = append(layersOut, pack.EffectLayer{
				URL:         fl.spec.URL,
				ZOrder:      fl.spec.ZOrder,
				StartMs:     fl.spec.StartMs,
				DurationMs:  fl.spec.DurationMs,
				Loop:        fl.spec.Loop,
				LoopDelayMs: fl.spec.LoopDelayMs,
				Position:    fl.spec.Position,
				SHA256:      fl.info.SHA256,
			})
		}
		if len(layersOut) == 0 {
			return nil, "", 0, fmt.Errorf("no remote layer URLs for --no-assets")
		}
		return &pack.Item{
			ID:               itemID,
			Type:             pack.TypeProfileEffect,
			Name:             eff.Name,
			Category:         defaultString(eff.Category, "fantasia"),
			Source:           eff.Source,
			Animated:         anyAnimated || eff.LikelyAnimated,
			StaticURL:        eff.StaticURL,
			ReducedMotionURL: eff.ReducedMotionURL,
			Layers:           layersOut,
			SHA256:           compRawHex,
		}, "", 0, nil
	}

	itemDir := filepath.Join(effAssetsDir, itemID)
	if err := os.MkdirAll(itemDir, 0o755); err != nil {
		return nil, "", 0, err
	}
	relDir := "assets/profile_effects/" + itemID + "/"

	exportOpts := media.ExportOptions{
		MaxSize:     900, // preserve 450x880 profile effect vertical framing
		ConvertWebP: opts.ConvertWebP,
	}

	var totalBytes int64
	layersOut := make([]pack.EffectLayer, 0, len(fetched))
	exportedHashes := make([]string, 0, len(fetched))

	for i, fl := range fetched {
		baseName := fmt.Sprintf("layer_%d", i)
		mainFile, exportedSHA, warning, err := media.ExportAsset(fl.raw, fl.info, baseName, itemDir, exportOpts)
		if err != nil {
			return nil, "", 0, err
		}
		addWarning(warning)
		var fSize int64
		if st, err := os.Stat(filepath.Join(itemDir, mainFile)); err == nil {
			fSize = st.Size()
			totalBytes += fSize
		}
		relPath := relDir + mainFile
		if backupMgr != nil && fl.spec.URL != "" {
			backupMgr.Record(fl.spec.URL, exportedSHA, relPath, fSize)
		}

		layerURL := relPath
		fallbackURL := ""
		if opts.PreferUpstream && fl.spec.URL != "" {
			layerURL = fl.spec.URL
			fallbackURL = relPath
		}
		exportedHashes = append(exportedHashes, exportedSHA)
		layersOut = append(layersOut, pack.EffectLayer{
			URL:         layerURL,
			FallbackURL: fallbackURL,
			ZOrder:      fl.spec.ZOrder,
			StartMs:     fl.spec.StartMs,
			DurationMs:  fl.spec.DurationMs,
			Loop:        fl.spec.Loop,
			LoopDelayMs: fl.spec.LoopDelayMs,
			Position:    fl.spec.Position,
			SHA256:      exportedSHA,
		})
	}

	// Mirror static.png (fetch staticUrl if provided, else render first layer frame in pure Go)
	staticRel := relDir + "static.png"
	staticPath := filepath.Join(itemDir, "static.png")
	wroteStatic := false
	if eff.StaticURL != "" {
		if rawStatic, err := fetchRaw("", eff.StaticURL); err == nil {
			if infoStatic, err := media.Inspect(rawStatic); err == nil {
				if err := media.WriteStaticPNG(infoStatic.FirstFrame, 900, staticPath); err == nil {
					wroteStatic = true
					if st, err := os.Stat(staticPath); err == nil {
						totalBytes += st.Size()
						if backupMgr != nil {
							sum := sha256.Sum256(mustReadFile(staticPath))
							backupMgr.Record(eff.StaticURL, hex.EncodeToString(sum[:]), staticRel, st.Size())
						}
					}
				}
			}
		}
	}
	if !wroteStatic {
		if err := media.WriteStaticPNG(fetched[0].info.FirstFrame, 900, staticPath); err == nil {
			wroteStatic = true
			if st, err := os.Stat(staticPath); err == nil {
				totalBytes += st.Size()
			}
		}
	}

	// Mirror reduced.png (fetch reducedMotionUrl if distinct, else reuse static.png)
	reducedRel := staticRel
	if eff.ReducedMotionURL != "" && eff.ReducedMotionURL != eff.StaticURL {
		reducedPath := filepath.Join(itemDir, "reduced.png")
		if rawRed, err := fetchRaw("", eff.ReducedMotionURL); err == nil {
			if infoRed, err := media.Inspect(rawRed); err == nil {
				if err := media.WriteStaticPNG(infoRed.FirstFrame, 900, reducedPath); err == nil {
					reducedRel = relDir + "reduced.png"
					if st, err := os.Stat(reducedPath); err == nil {
						totalBytes += st.Size()
						if backupMgr != nil {
							sum := sha256.Sum256(mustReadFile(reducedPath))
							backupMgr.Record(eff.ReducedMotionURL, hex.EncodeToString(sum[:]), reducedRel, st.Size())
						}
					}
				}
			}
		}
	}

	compExported := sha256.Sum256([]byte(strings.Join(exportedHashes, ":")))
	compExportedHex := hex.EncodeToString(compExported[:])

	staticURL, fallbackStaticURL := staticRel, ""
	reducedURL, fallbackReducedURL := reducedRel, ""
	if opts.PreferUpstream {
		if eff.StaticURL != "" {
			staticURL = eff.StaticURL
			fallbackStaticURL = staticRel
		}
		if eff.ReducedMotionURL != "" {
			reducedURL = eff.ReducedMotionURL
			fallbackReducedURL = reducedRel
		}
	}
	if !wroteStatic {
		staticURL = eff.StaticURL
		reducedURL = eff.ReducedMotionURL
	}

	return &pack.Item{
		ID:                       itemID,
		Type:                     pack.TypeProfileEffect,
		Name:                     eff.Name,
		Category:                 defaultString(eff.Category, "fantasia"),
		Source:                   eff.Source,
		Animated:                 anyAnimated || eff.LikelyAnimated,
		StaticURL:                staticURL,
		FallbackStaticURL:        fallbackStaticURL,
		ReducedMotionURL:         reducedURL,
		FallbackReducedMotionURL: fallbackReducedURL,
		Layers:                   layersOut,
		SHA256:                   compExportedHex,
	}, itemID, totalBytes, nil
}

func mustReadFile(p string) []byte {
	b, _ := os.ReadFile(p)
	return b
}

func buildCredits(usedSources map[string]bool, hasNameplates, hasEffects bool) []pack.Credit {
	var credits []pack.Credit
	if usedSources["3limssmile"] || usedSources["discord-capture"] || hasEffects {
		credits = append(credits, pack.Credit{
			Name: "3limssmile — Discord-Profile-Editor",
			URL:  "https://github.com/3limssmile/Discord-Profile-Editor",
			Note: "Catalog reference, profile effect layer structure, and profile preview inspiration",
		})
	}
	if usedSources["decor"] {
		credits = append(credits, pack.Credit{
			Name: "Decor (Vencord)",
			URL:  "https://github.com/decor-discord",
			Note: "Open-source community avatar decorations",
		})
	}
	if hasNameplates {
		credits = append(credits, pack.Credit{
			Name: "lezzthanthree — Discord-Nameplate",
			URL:  "https://github.com/lezzthanthree/Discord-Nameplate",
			Note: "Nameplate layout reference",
		})
	}
	if usedSources["juleszytb"] {
		credits = append(credits, pack.Credit{
			Name: "JulesZYTB — discord-collectibles-downloader",
			URL:  "https://github.com/JulesZYTB/discord-collectibles-downloader",
			Note: "Collectibles archive reference",
		})
	}
	if usedSources["wickstudio"] {
		credits = append(credits, pack.Credit{
			Name: "wickstudio — Discord-Avatar-Decoration-Bot",
			URL:  "https://github.com/wickstudio/Discord-Avatar-Decoration-Bot",
			Note: "Preset effects catalog",
		})
	}
	if usedSources["hayanaga"] {
		credits = append(credits, pack.Credit{
			Name: "Hayanaga — SillyTavern-AvatarDecorations-CSS",
			URL:  "https://github.com/Hayanaga/SillyTavern-AvatarDecorations-CSS",
			Note: "Animated APNG decoration pack",
		})
	}
	return credits
}

func fetchAndInspect(
	item sources.DiscoveredItem,
	fetchRaw func(localPath, remoteURL string) ([]byte, error),
) (*dedup.Candidate, error) {
	raw, err := fetchRaw(item.LocalPath, item.RemoteURL)
	if err != nil {
		return nil, err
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
		StaticURL:      item.StaticURL,
		PaletteColor:   item.PaletteColor,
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
	var decs, nps, effs []sources.DiscoveredItem
	for _, it := range items {
		switch it.Type {
		case pack.TypeNameplate:
			nps = append(nps, it)
		case pack.TypeProfileEffect:
			effs = append(effs, it)
		default:
			decs = append(decs, it)
		}
	}
	buckets := [][]sources.DiscoveredItem{}
	if len(decs) > 0 {
		buckets = append(buckets, decs)
	}
	if len(nps) > 0 {
		buckets = append(buckets, nps)
	}
	if len(effs) > 0 {
		buckets = append(buckets, effs)
	}
	if len(buckets) == 0 {
		return nil
	}
	out := make([]sources.DiscoveredItem, 0, limit)
	idxs := make([]int, len(buckets))
	for len(out) < limit {
		progressed := false
		for b := range buckets {
			if len(out) >= limit {
				break
			}
			if idxs[b] < len(buckets[b]) {
				out = append(out, buckets[b][idxs[b]])
				idxs[b]++
				progressed = true
			}
		}
		if !progressed {
			break
		}
	}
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
	usedSources := make(map[string]bool)

	preferIncoming := func(inc, cur sources.DiscoveredItem) bool {
		if inc.LikelyAnimated != cur.LikelyAnimated {
			return inc.LikelyAnimated
		}
		if inc.SourcePriority != cur.SourcePriority {
			return inc.SourcePriority < cur.SourcePriority
		}
		if (inc.StaticURL != "") != (cur.StaticURL != "") {
			return inc.StaticURL != ""
		}
		return false
	}

	for _, raw := range discovered {
		if raw.Type == pack.TypeProfileEffect {
			if len(raw.Layers) == 0 {
				continue
			}
		} else if strings.TrimSpace(raw.RemoteURL) == "" {
			continue
		}
		summary.TotalScanned++
		itemType := raw.Type
		if itemType != pack.TypeNameplate && itemType != pack.TypeProfileEffect {
			itemType = pack.TypeDecoration
		}
		raw.Type = itemType
		if raw.Name == "" {
			raw.Name = "Cosmetic"
		}

		dHash := ""
		if itemType == pack.TypeProfileEffect && raw.EffectID != "" {
			dHash = raw.EffectID
		} else {
			dHash = sources.ExtractDiscordPresetHash(raw.RemoteURL)
		}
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
		usedSources[it.Source] = true

		if it.Type == pack.TypeProfileEffect {
			layersOut := make([]pack.EffectLayer, 0, len(it.Layers))
			layerURLs := make([]string, 0, len(it.Layers))
			for _, l := range it.Layers {
				layerURLs = append(layerURLs, l.URL)
				layersOut = append(layersOut, pack.EffectLayer{
					URL:         l.URL,
					ZOrder:      l.ZOrder,
					StartMs:     l.StartMs,
					DurationMs:  l.DurationMs,
					Loop:        l.Loop,
					LoopDelayMs: l.LoopDelayMs,
					Position:    l.Position,
				})
			}
			sum := sha256.Sum256([]byte("profile_effect:" + strings.Join(layerURLs, "|")))
			fullSHA := hex.EncodeToString(sum[:])
			itemID := fmt.Sprintf("%s-%s", pack.Slugify(it.Name), fullSHA[:6])
			summary.ProfileEffectCount++
			if it.LikelyAnimated {
				summary.AnimatedCount++
			} else {
				summary.StaticCount++
			}
			p.Items = append(p.Items, pack.Item{
				ID:               itemID,
				Type:             pack.TypeProfileEffect,
				Name:             it.Name,
				Category:         defaultString(it.Category, "fantasia"),
				Source:           it.Source,
				Animated:         it.LikelyAnimated,
				StaticURL:        it.StaticURL,
				ReducedMotionURL: it.ReducedMotionURL,
				Layers:           layersOut,
				SHA256:           fullSHA,
			})
			continue
		}

		sum := sha256.Sum256([]byte(it.Type + ":" + it.RemoteURL))
		fullSHA := hex.EncodeToString(sum[:])
		slug := pack.Slugify(it.Name)
		itemID := fmt.Sprintf("%s-%s", slug, fullSHA[:6])

		scale := pack.DefaultScale
		paletteColor := ""
		if it.Type == pack.TypeNameplate {
			scale = 0
			paletteColor = defaultString(it.PaletteColor, "#71717a")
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
			Category:     defaultString(it.Category, "outros"),
			Source:       it.Source,
			Animated:     it.LikelyAnimated,
			URL:          it.RemoteURL,
			StaticURL:    it.StaticURL,
			Scale:        scale,
			PaletteColor: paletteColor,
			SHA256:       fullSHA,
		})
	}

	p.Credits = buildCredits(usedSources, summary.NameplateCount > 0, summary.ProfileEffectCount > 0)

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
	fmt.Fprintf(out, "  profile effects:          %d\n", summary.ProfileEffectCount)
	fmt.Fprintf(out, "  duplicates removed:       %d\n", summary.ExactDupesRemoved)
	fmt.Fprintf(out, "  animated count:           %d\n", summary.AnimatedCount)
	fmt.Fprintf(out, "  static count:             %d\n", summary.StaticCount)
	fmt.Fprintf(out, "  output pack:              %s\n", summary.PackPath)

	return summary, nil
}

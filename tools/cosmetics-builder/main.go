package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"strings"

	"waluna/tools/cosmetics-builder/internal/pipeline"
	"waluna/tools/cosmetics-builder/internal/sources"
)

type stringList []string

func (s *stringList) String() string { return strings.Join(*s, ",") }
func (s *stringList) Set(v string) error {
	*s = append(*s, v)
	return nil
}

func main() {
	var (
		configPath      = flag.String("config", "./sources.json", "Path to sources.json config file")
		checkOnly       = flag.Bool("check-only", false, "Run health/freshness check across configured sources without downloading assets")
		outputDir       = flag.String("output", "./dist", "Output directory for assets/ and pack.json")
		baseURL         = flag.String("base-url", "", "Optional baseUrl written into pack.json (e.g. CDN / jsDelivr / R2)")
		fallbackBaseURL = flag.String("fallback-base-url", "", "Optional fallbackBaseUrl written into pack.json (e.g. GitHub raw URL for /assets fallback)")
		preferUpstream  = flag.Bool("prefer-upstream", false, "Use upstream source URL as primary item url and place local assets/ copy in fallbackUrl")
		mirror          = flag.Bool("mirror", true, "Download and mirror 100% of referenced media files locally under <output>/assets/ with relative pack.json paths")
		backupDir       = flag.String("backup-dir", "./backup", "Directory for dated upstream catalog snapshots and checksums.json resume index")
		resume          = flag.Bool("resume", true, "Skip re-downloading unchanged files whose SHA-256 matches backup/checksums.json")
		verifyBackup    = flag.Bool("verify-backup", false, "Validate all local asset files in <output>/assets/ against <output>/pack.json SHA-256 hashes")
		catalogInput    = flag.String("catalog-input", "", "Optional path to a Discord collectibles-categories/v2 JSON or _capture/capture.json file")
		noAssets        = flag.Bool("no-assets", false, "Do not write assets/ files; emit catalog pack.json pointing only to upstream URLs")
		fastCatalog     = flag.Bool("fast-catalog", false, "Index full upstream catalogs into pack.json without downloading raw image bytes")
		maxSize         = flag.Int("max-size", 288, "Target square max dimension for decorations in pixels")
		maxDecSize      = flag.Int("max-decoration-size", 0, "Alias for --max-size (target square max dimension for decorations)")
		maxPerSource    = flag.Int("max-per-source", 0, "Optional cap of items scanned per source (0 = unlimited)")
		concurrency     = flag.Int("concurrency", 8, "Worker pool size for concurrent fetching and processing")
		convertWebP     = flag.Bool("convert-webp", true, "Convert animated APNG/GIF to animated WebP via ffmpeg if available on PATH")
		dhashThreshold  = flag.Int("dhash-threshold", 4, "Perceptual dhash Hamming distance threshold for deduplication")
		packID          = flag.String("pack-id", "", "Override pack id written into pack.json")
		packName        = flag.String("pack-name", "", "Override pack name written into pack.json")
		packVersion     = flag.String("pack-version", "", "Override pack version written into pack.json")
		adHocSources    stringList
	)
	flag.Var(&adHocSources, "source", "Repeatable ad-hoc source override/addition (e.g. custom:./my-frames, decor, 3limssmile, discord-capture:./capture.json)")
	flag.Parse()

	if *verifyBackup {
		rep, err := pipeline.RunVerifyBackup(*outputDir, os.Stdout)
		if err != nil {
			fmt.Fprintf(os.Stderr, "verify-backup failed: %v\n", err)
			os.Exit(1)
		}
		if !rep.OK() {
			os.Exit(1)
		}
		return
	}

	effectiveMaxSize := *maxSize
	if *maxDecSize > 0 {
		effectiveMaxSize = *maxDecSize
	}
	effectiveNoAssets := *noAssets || !*mirror

	opts := pipeline.Options{
		PackID:          "waluna-cosmetics",
		PackName:        "Waluna Cosmetics",
		PackVersion:     "1.0.0",
		OutputDir:       *outputDir,
		BaseURL:         *baseURL,
		FallbackBaseURL: *fallbackBaseURL,
		PreferUpstream:  *preferUpstream,
		Mirror:          *mirror,
		BackupDir:       *backupDir,
		Resume:          *resume,
		NoAssets:        effectiveNoAssets,
		FastCatalog:     *fastCatalog,
		MaxSize:         effectiveMaxSize,
		MaxPerSource:    *maxPerSource,
		Concurrency:     *concurrency,
		ConvertWebP:     *convertWebP,
		DHashThreshold:  *dhashThreshold,
		Out:             os.Stdout,
	}

	if len(adHocSources) > 0 || *catalogInput != "" {
		if *catalogInput != "" {
			opts.Sources = append(opts.Sources, sources.ParseAdHocSource("discord-capture:"+*catalogInput))
		}
		for _, spec := range adHocSources {
			opts.Sources = append(opts.Sources, sources.ParseAdHocSource(spec))
		}
	} else {
		cfg, err := sources.LoadConfig(*configPath)
		if err != nil {
			fmt.Fprintf(os.Stderr, "error loading config %s: %v\n", *configPath, err)
			os.Exit(1)
		}
		opts.PackID = cfg.PackID
		opts.PackName = cfg.PackName
		opts.PackVersion = cfg.Version
		opts.Sources = cfg.Sources
	}

	if *packID != "" {
		opts.PackID = *packID
	}
	if *packName != "" {
		opts.PackName = *packName
	}
	if *packVersion != "" {
		opts.PackVersion = *packVersion
	}

	ctx := context.Background()
	client := sources.NewClient()

	if *checkOnly {
		pipeline.RunCheckOnly(ctx, client, opts)
		return
	}

	if _, err := pipeline.RunBuild(ctx, client, opts); err != nil {
		fmt.Fprintf(os.Stderr, "build failed: %v\n", err)
		os.Exit(1)
	}
}

# Waluna Cosmetics Builder CLI (`tools/cosmetics-builder`)

Pure-Go (zero-CGo) CLI that aggregates, deduplicates, mirrors, backs up, and verifies **Avatar Decorations**, **Nameplates**, and multi-layer **Profile Effects** into a self-contained Waluna `pack.json` + `assets/` directory.

External cosmetic packs are intentionally kept out of the main Waluna repository and binary. Host the generated output directory on your own CDN/repository (or use the auto-updating `avatar_decorations` Waluna plugin) and Waluna `core/` caches equipped assets locally on disk for 100% offline playback.

## Quick Start

```bash
cd tools/cosmetics-builder

# 1. Health & freshness check across all configured sources (no downloads)
CGO_ENABLED=0 go run . --check-only

# 2. Full local mirror + dated backup snapshots + resume index
CGO_ENABLED=0 go run . --mirror --backup-dir ./backup --output ./dist

# 3. Verify every mirrored file against pack.json SHA-256 hashes
CGO_ENABLED=0 go run . --verify-backup --output ./dist
```

## Key Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--config` | `./sources.json` | Source configuration file |
| `--source` | *(repeatable)* | Ad-hoc override/addition (`custom:./dir`, `decor`, `3limssmile`, `3limssmile:./catalog.js`, `discord-capture:./capture.json`) |
| `--catalog-input` | `""` | Build directly from a Discord `collectibles-categories/v2` JSON or `_capture/capture.json` file (independent of upstream repos) |
| `--mirror` | `true` | Download and mirror 100% of referenced media files into `<output>/assets/{decorations,nameplates,profile_effects}/` with relative paths in `pack.json` |
| `--backup-dir` | `./backup` | Archives dated raw upstream catalogs (`backup/snapshots/<source>_YYYY-MM-DD.json`) and maintains `backup/checksums.json` |
| `--resume` | `true` | Skip re-downloading unchanged files whose SHA-256 matches `backup/checksums.json` |
| `--verify-backup` | `false` | Validate all local files in `<output>/assets/` against `<output>/pack.json` SHA-256 hashes |
| `--fast-catalog` | `false` | Index catalogs into `pack.json` without downloading raw image bytes |
| `--convert-webp` | `true` | Convert animated APNG/GIF to animated `.webp` via `ffmpeg` if available on `PATH` (falls back cleanly to original animated format) |
| `--max-size` | `288` | Target max square dimension for avatar decorations |
| `--concurrency` | `8` | Worker pool size |

## Source Priority (Deduplication Order)

`custom` > `decor` > `3limssmile` > `itspi3141` > `juleszytb` > `wickstudio` > `hayanaga` > `dev-rick` > `profilecord`

Animated assets always win over static copies during both exact SHA-256 and perceptual `dhash` deduplication.

## Offline Resilience & Catalog Snapshots

- Every run with `--backup-dir` archives raw upstream catalogs to `<backup-dir>/snapshots/<source>_YYYY-MM-DD.json`.
- If an upstream repository (such as `3limssmile/Discord-Profile-Editor`) is temporarily unreachable or removed, the CLI automatically falls back to the latest archived local snapshot in `<backup-dir>/snapshots/`.
- You can also rebuild the entire catalog independently from a raw Discord `collectibles-categories/v2` capture via `--catalog-input ./capture.json` (ported in pure Go from `3limssmile/Discord-Profile-Editor/tools/build_catalog.py`).

## Credits & Acknowledgments

- **3limssmile** — [`3limssmile/Discord-Profile-Editor`](https://github.com/3limssmile/Discord-Profile-Editor): Catalog snapshot reference, multi-layer profile effect timeline structure, and profile preview inspiration.
- **Decor (Vencord)** — [`decor-discord`](https://github.com/decor-discord): Open-source community avatar decorations and preset API.
- **lezzthanthree** — [`lezzthanthree/Discord-Nameplate`](https://github.com/lezzthanthree/Discord-Nameplate): Nameplate `16:3` layout and palette reference.

> **Disclaimer:** Third-party and Discord artwork, presets, and trademarks belong to their respective owners and are never bundled inside the main Waluna repository or release binaries.

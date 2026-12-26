---
aside: false
pageClass: wide-page
title: Architecture
description: How Desktop and Android clients connect to Waluna's Rust core.
---

# Architecture

Waluna centralizes your library, torrent downloads, media proxy, and extension runtimes inside a single Rust core (`core/`). Desktop talks to the core over in-memory IPC; Android connects over local HTTP on your Wi-Fi or runs the core natively on the device via **Waluna Server**.

<ArchitectureMap />

## Main layers

### Rust core (`core/src/`)

- **Unified entry (`core/src/core.rs`)**: runs the Axum router on `0.0.0.0:8080`, exposes the same router via `NativeApiRouter` (zero-port IPC), and announces the instance on LAN via UDP (`45889`) and `/health`.
- **Persistence (`core/src/db/`)**: SQLite via `sqlx` in `WAL` mode with `foreign_keys = ON`, storing library entries, watch history, isolated profiles, metadata cache, and authenticated sessions.
- **Realtime & media**: `/ws` WebSocket streams live events; the media proxy rewrites HLS playlists, injects private headers, and serves `Range` requests with `SparseRangeCache`.
- **Torrents (`core/src/infra/torrent/`)**: `librqbit` session with header pre-buffering and dynamic piece prioritization for instant `Range` playback.

### Clients (`apps/`)

- **Desktop (`apps/desktop/`)**: React 19 UI on Tauri v2 and `libmpv` rendered on a dedicated Win32 D3D11 surface with automatic `vo=libmpv` fallback.
- **Android (`apps/android/`)**: native Kotlin + Jetpack Compose client with automatic switching between your PC on LAN and the standalone **Waluna Server** APK (`:server-app`, embedding `libwaluna_mobile.so` via JNI).

## Where data lives

| Layer | Source | Runtime (Desktop) |
| --- | --- | --- |
| Clients | `apps/desktop/`, `apps/android/` | Installed application |
| Rust core | `core/src/` | Local process (`0.0.0.0:8080`) |
| SQLite database | `core/src/db/` | `<data_dir>/data/waluna.db` |
| QuickJS sources | `core/bundled/sources/` | `<data_dir>/sources/` |
| Lua 5.4 plugins | `core/bundled/plugins/` | `<data_dir>/data/plugins/` |
| Plugin storage | `core/src/plugins/manager.rs` | `<data_dir>/data/plugin-storage/` |
| Logs | `core/src/logging.rs` | `<data_dir>/logs/` |

To inspect every method exposed by the runtimes, open the [API Index](/en/reference/apis), the [JS Sources guide](/en/sources/guide), or the [Lua Plugins guide](/en/plugins/overview).

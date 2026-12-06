# Waluna Backend v2 Architecture

## Project Structure

```
server/
├── src/
│   ├── main.rs              # Entry point, routes configuration
│   ├── lib.rs               # Library exports
│   ├── error.rs             # Error handling (AppError)
│   ├── config.rs            # Application configuration
│   │
│   ├── domain/              # Domain entities
│   │   ├── mod.rs
│   │   ├── anime.rs         # AnimeInfo, AnimeSearchResult
│   │   └── episode.rs       # Episode, EpisodeList
│   │
│   ├── api/                 # API layer
│   │   ├── mod.rs
│   │   └── handlers/        # HTTP handlers
│   │       ├── mod.rs
│   │       ├── anime.rs     # /search/anime, /search/episodes
│   │       ├── config.rs    # /config/* endpoints
│   │       ├── torrent.rs   # download/playback /torrent/*
│   │       ├── torrent_provider.rs # provider search/details/config
│   │       ├── hls.rs       # /hls/*
│   │       ├── streams.rs   # /streams/*
│   │       └── sources/     # Source management
│   │           ├── mod.rs
│   │           ├── registry.rs       # Source registry CRUD
│   │           ├── unified.rs        # Unified cross-source search
│   │           ├── animefire/        # AnimeFire provider
│   │
│   ├── services/            # Business logic
│   │   ├── mod.rs
│   │   └── anime_search.rs  # AnimeSearchService
│   │
│   └── infra/               # Infrastructure layer
│       ├── mod.rs
│       ├── http_client.rs   # SharedHttpClient (global)
│       ├── external/        # External API clients
│       │   ├── mod.rs
│       │   ├── anilist.rs   # AniList GraphQL
│       │   └── anizip.rs    # AniZip Episode API
│       ├── torrent/         # Torrent client and provider boundary
│       │   ├── mod.rs
│       │   ├── client.rs
│       │   └── providers/   # nekoBT primary, Nyaa.si fallback
│       ├── media/           # Media processing
│       │   ├── mod.rs
│       │   ├── hls_manager.rs
│       │   └── stream_manager.rs
│       ├── proxy/           # Proxy management
│       │   ├── mod.rs
│       │   ├── manager.rs   # ProxyManager
│       │   ├── client.rs
│       │   ├── socks_client.rs
│       │   └── testproxies.rs
│       └── sources/         # Source management
│           ├── mod.rs
│           ├── registry.rs  # SourceRegistry
│           └── manager.rs   # SourceManager
│
├── cache/                   # Runtime cache
│   ├── downloads/           # Downloaded files
│   ├── hls/                 # HLS segments
│   └── subtitles/           # Extracted subtitles
│
├── ffmpeg/                  # FFmpeg binaries
│   └── bin/
│       ├── ffmpeg.exe
│       └── ffprobe.exe
│
├── docs/                    # Documentation
│   ├── API.md               # API endpoints
│   └── ARCHITECTURE.md      # This file
│
├── Cargo.toml
└── validproxies.txt         # Proxy list
```

## Architecture Layers

```
┌────────────────────────────────────────────────────────────────┐
│                        API Layer                               │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐           │
│  │ Anime Search │ │ Torrent Mgmt │ │ HLS Streaming│           │
│  └──────────────┘ └──────────────┘ └──────────────┘           │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐           │
│  │   Config     │ │   Streams    │ │   Sources    │           │
│  └──────────────┘ └──────────────┘ └──────────────┘           │
└────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌────────────────────────────────────────────────────────────────┐
│                    Services Layer                              │
│     AnimeSearchService (fastest provider selection)            │
└────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌────────────────────────────────────────────────────────────────┐
│                 Infrastructure Layer                           │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐           │
│  │  External    │ │    Media     │ │   Torrent    │           │
│  │  APIs        │ │  (HLS, FFmpeg│ │   Client     │           │
│  │  (AniList,   │ │   Streams)   │ │              │           │
│  │   AniZip)    │ │              │ │              │           │
│  └──────────────┘ └──────────────┘ └──────────────┘           │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐           │
│  │   Proxy      │ │ HTTP Client  │ │   Sources    │           │
│  │  (rotation)  │ │  (shared)    │ │  (registry)  │           │
│  └──────────────┘ └──────────────┘ └──────────────┘           │
└────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌────────────────────────────────────────────────────────────────┐
│                      Domain Layer                              │
│        AnimeInfo, Episode, Genre, SearchResult                 │
└────────────────────────────────────────────────────────────────┘
```

## Key Components

### 1. AnimeSearchService
**Location:** `services/anime_search.rs`

Selects AniList as the anime provider.

```rust
let service = AnimeSearchService::new().await;
let (results, selection) = service.search("Anime Name").await?;
// Results: Vec<AnimeSearchResult>
// Selection: { chosen, comparison: { anilist_ms } }
```

### 2. SourceRegistry & SourceManager
**Location:** `infra/sources/`

Manages external content sources (anime, torrent, streaming).

```rust
let registry = SourceRegistry::new();
registry.register(source_info).await?;
registry.list_by_priority().await;
```

**Operations:**
- Register/Unregister sources
- Enable/Disable management
- Priority ordering
- Type filtering

### 3. Unified Source Search
**Location:** `api/handlers/sources/unified.rs`

Searches multiple sources in parallel and aggregates results.

```
GET /sources/search?query=X&sources=animefire,anitsu&limit=10
```

### 4. HLSManager
**Location:** `infra/media/hls_manager.rs`

Converts videos to HLS using FFmpeg.

```rust
HLSManager::start_conversion(id, input_file).await?;
HLSManager::get_status(&id).await?;
```

### 5. StreamManager
**Location:** `infra/media/stream_manager.rs`

Extracts video/audio/subtitle streams from files.

### 6. ProxyManager
**Location:** `infra/proxy/manager.rs`

Manages proxy rotation with auto-blacklisting.

```rust
let manager = ProxyManager::new("./validproxies.txt");
manager.load_proxies().await?;
let proxy = manager.get_next_proxy(); // Round-robin
```

### 7. SharedHttpClient
**Location:** `infra/http_client.rs`

Global HTTP client with connection pooling.

```rust
let client = SharedHttpClient::global().await;
```

## Data Flows

### Anime Search Flow
```
GET /search/anime?name=X
  ↓
AnimeSearchService::search()
  ├─ select_best_provider() {
  │   1. Use AniList
  │   2. Return results
  │ }
  ├─ provider.search()
  │   └─ [AniList GraphQL]
  ├─ Normalize results
  └─ Return with source info
```

### Unified Source Search Flow
```
GET /sources/search?query=X&sources=a,b,c
  ↓
Parallel search on:
  ├─ AnimeFire (async)
  └─ Anitsu (async)
  ↓
Aggregate results with:
  ├─ Source name
  ├─ Latency metrics
  ├─ Result count
  └─ Status (success/error)
```

### Download & Playback Flow
```
1. Search:   GET /torrent/search?q=X → nekoBT → optional Nyaa.si fallback
2. Details:  GET /torrent/details/nekobt/{id} on selection only
3. Download: POST /torrent/start → TorrentClient → cache/downloads/
4. Convert:  POST /hls/convert/{id} → HLSManager → cache/hls/
5. Stream:   GET /hls/playlist/{id} → M3U8 with URLs
6. Segments: GET /hls/segments/{id}/{seg} → TS files
```

### Episode Information Flow
```
GET /search/episodes?anilist_id=X
  ↓
AniZip API
  ├─ Episode list
  ├─ Air dates
  ├─ Images
  └─ Synopsis
  ↓
Filter aired/unaired
  ↓
Return normalized data
```

## External Services

| Service | Purpose | Endpoint | Rate Limit |
|---------|---------|----------|-----------|
| AniList | Anime metadata (GraphQL) | `https://graphql.anilist.co` | ~90/min |
| AniZip | Episode data | `https://api.ani.zip/mappings` | ~200/min |
| nekoBT | Primary torrent search/details | `https://nekobt.to/api/v1` | Provider-defined |
| NyaaSi | Basic torrent fallback | `https://nyaa.si` | None |
| AnimeFire | Brazilian anime streaming | `https://animefire.io` | None |

## Configuration

**Server:**
- Host: `127.0.0.1`
- Port: `8080`
- Workers: Auto

**FFmpeg:**
- Path: `./ffmpeg/bin/`
- Video: H.264 (libx264), 2500kbps
- Audio: AAC, 128kbps
- Preset: veryfast

**Cache:**
- Base: `./cache/`
- TTL: 3600 seconds
- Max: 100 GB

**Proxies:**
- File: `./validproxies.txt`
- Auto-blacklist: After 3 failures
- Format: `http://ip:port` or `socks5://ip:port`

## Performance Characteristics

| Operation | Time |
|-----------|------|
| Provider selection | ~2 seconds |
| Anime search | ~0.5-1 second |
| Episode fetch | ~0.5 seconds |
| HLS conversion | Real-time or faster |
| Proxy rotation | O(1) round-robin |

## Security

- No authentication (localhost only)
- Proxy credentials not stored
- FFmpeg command injection prevention
- File path traversal protection
- External API rate limiting

## Future Improvements

1. Database persistence for sources
2. Caching layer for metadata
3. User authentication
4. Advanced filtering/recommendations
5. Multiple proxy providers
6. DASH streaming support
7. WebRTC peer discovery

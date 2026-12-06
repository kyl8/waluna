# Waluna Backend

A Rust-based backend for anime streaming and download management.

## Features

- 🔍 **Anime Search** - Search across AniList with automatic provider selection
- 📥 **Torrent Downloads** - Download anime via magnet links
- 🎬 **HLS Proxy** - Relay playlists and segments provided by streaming sources
- 📝 **Subtitle Extraction** - Extract and serve subtitles from video files
- 🔗 **Multiple Sources** - nekoBT torrent metadata with NyaaSi fallback, plus AnimeFire and Anitsu

## Quick Start

### Prerequisites

- Rust 1.70+
- FFmpeg (with ffprobe)

### Installation

1. Clone the repository
2. Place FFmpeg binaries in `./ffmpeg/bin/`
3. Run the server:

```bash
cd server
cargo run --release --features server-cli --bin waluna-back
```

The server will start at `http://localhost:8080`

### Test the API

```bash
# Search for anime
curl "http://localhost:8080/search/anime?name=One%20Piece"

# Search torrents
curl "http://localhost:8080/torrent/search?q=One%20Piece%2001"

# Start a download
curl -X POST "http://localhost:8080/torrent/start" \
  -H "Content-Type: application/json" \
  -d '{"magnet": "magnet:?xt=urn:btih:..."}'
```

## Documentation

- [API Reference](./API.md)
- [Architecture](./ARCHITECTURE.md)

## Project Structure

```
server/
├── src/
│   ├── api/handlers/    # HTTP endpoints
│   ├── domain/          # Data models
│   ├── infra/           # Infrastructure (clients, managers)
│   └── services/        # Business logic
├── cache/               # Runtime cache
├── ffmpeg/              # FFmpeg binaries
└── docs/                # Documentation
```

## License

MIT

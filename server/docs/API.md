# Waluna Backend API Documentation

## Base URL
```
http://127.0.0.1:8080
```

## Health & Configuration

### Health Check
```
GET /health
GET /
```

**Response:**
```json
{
  "ok": true,
  "status": "running"
}
```

### Get Full Configuration
```
GET /config
```

**Response:**
```json
{
  "ok": true,
  "server": {
    "host": "127.0.0.1",
    "port": 8080
  },
  "subtitles": {...},
  "media": {...},
  "cache": {...}
}
```

### Get Subtitles Configuration
```
GET /config/subtitles
```

### Get Media Configuration
```
GET /config/media
```

### Get Cache Configuration
```
GET /config/cache
```

### Get Subtitle Template
```
GET /config/subtitle-template
```

### Initialize Cache Directories
```
POST /config/init-cache
```

## Anime Search

### Search Anime
Searches anime using the AniList provider.

```
GET /search/anime?name=<query>
```

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Anime title to search |

**Response:**
```json
{
  "ok": true,
  "source": {
    "chosen": "anilist",
    "comparison": {
      "anilist": 245
    }
  },
  "count": 15,
  "data": [
    {
      "id": 1,
      "title": "Cowboy Bebop",
      "title_english": "Cowboy Bebop",
      "title_japanese": "カウボーイビバップ",
      "type": "TV",
      "images": {
        "jpg": {
          "image_url": "https://...",
          "large_image_url": "https://..."
        }
      },
      "synopsis": "In the year 2071...",
      "episodes": 26,
      "genres": [{"name": "Action"}, {"name": "Sci-Fi"}],
      "score": "8.8",
      "popularity": 45,
      "status": "Finished Airing",
      "season": "fall",
      "year": 1998
    }
  ]
}
```

### Search Episodes
Gets episode information from AniZip.

```
GET /search/episodes?anilist_id=<id>
GET /search/episodes?mal_id=<id>
```

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `anilist_id` | integer | Optional | AniList anime ID |
| `mal_id` | integer | Optional | MyAnimeList ID |

**Response:**
```json
{
  "ok": true,
  "term": "1",
  "episodeCount": 26,
  "data": [
    {
      "uid": "1-key-1",
      "number": 1.0,
      "absoluteNumber": 1.0,
      "title": "Asteroid Blues",
      "overview": "A bounty hunter escorts a woman...",
      "image": "https://...",
      "airDate": "1998-10-24",
      "runtime": 24,
      "season": 1,
      "isAired": true
    }
  ]
}
```

## Torrent Management

### Legacy: Start Download
```
POST /torrent/start
```

**Request Body:**
```json
{
  "magnet": "magnet:?xt=urn:btih:..."
}
```

### Legacy: Get Download Status
```
GET /torrent/status?id=<torrent_id>
```

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Torrent ID |

### Legacy: Get Download Progress
```
GET /torrent/progress?id=<torrent_id>
```

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Torrent ID |

**Response:**
```json
{
  "ok": true,
  "id": "torrent_123",
  "status": "downloading",
  "progress": 45.5,
  "speed": "5.2 MB/s",
  "eta": "00:05:30",
  "peers": 12,
  "seeds": 8
}
```

### Legacy: List Torrent Files
```
GET /torrent/list
```

Optional query: `pretty=1`

### Legacy: Stop Download
```
POST /torrent/stop
```

**Request Body:**
```json
{
  "id": "<torrent_id_or_infohash_or_name>",
  "trash": false
}
```

### Legacy: Encode Magnet Link
```
GET /torrent/encode?q=<magnet_or_url>
```

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `q` | string | Yes | Magnet link or torrent URL |

### Legacy: Decode Magnet Link
```
GET /torrent/decode?encoded=<url_encoded>
```

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `encoded` | string | Yes | URL encoded value |

### Compatibility: rqbit API Surface

These endpoints are now available to keep compatibility with rqbit clients.

```http
GET /stats
GET /dht/stats
GET /dht/table
POST /rust_log

GET /torrents
GET /torrents/playlist
POST /torrents
POST /torrents/resolve_magnet

GET /torrents/{id_or_infohash}
GET /torrents/{id_or_infohash}/haves
GET /torrents/{id_or_infohash}/peer_stats
GET /torrents/{id_or_infohash}/stats
GET /torrents/{id_or_infohash}/stats/v1
GET /torrents/{id_or_infohash}/playlist
GET /torrents/{id_or_infohash}/stream/{file_idx}

POST /torrents/{id_or_infohash}/pause
POST /torrents/{id_or_infohash}/start
POST /torrents/{id_or_infohash}/forget
POST /torrents/{id_or_infohash}/delete
POST /torrents/{id_or_infohash}/update_only_files
```

#### `POST /torrents`
- Body raw bytes:
- magnet URL text (`magnet:?xt=...`) or HTTP URL text
- `.torrent` bytes
- Optional query param: `is_url=true|false`

#### `POST /torrents/{id_or_infohash}/update_only_files`
```json
{
  "only_files": [0, 1, 2]
}
```

This supports multifile selective downloading. The indexes are file indexes from torrent metadata.

#### `POST /torrents/resolve_magnet`
**Request Body:**
```json
{
  "url": "magnet:?xt=urn:btih:..."
}
```

- If `Accept: application/json`, returns JSON containing torrent name and bytes.
- Otherwise returns `application/x-bittorrent` binary.

## HLS Conversion & Streaming

### Start HLS Conversion
```
POST /hls/convert/:id
```

**Path Parameters:**
- `id`: Unique conversion ID

**Request Body:**
```json
{
  "input_file": "/path/to/video.mp4"
}
```

### Get Conversion Status
```
GET /hls/status/:id
```

**Path Parameters:**
- `id`: Conversion ID

**Response:**
```json
{
  "ok": true,
  "id": "video_123",
  "status": "converting",
  "segments_count": 145,
  "playlist_url": "http://127.0.0.1:8080/hls/playlist/video_123",
  "segment_duration": 1.0,
  "is_complete": false,
  "total_duration": 145.0,
  "duration": 145.5
}
```

### Get HLS Info
```
GET /hls/info/:id
```

**Path Parameters:**
- `id`: Conversion ID

### Serve M3U8 Playlist
```
GET /hls/playlist/:id
```

**Path Parameters:**
- `id`: Conversion ID

### Serve HLS Segment
```
GET /hls/segments/:id/:segment
```

**Path Parameters:**
- `id`: Conversion ID
- `segment`: Segment filename (e.g., `segment_001.ts`)

### Stop Conversion
```
POST /hls/stop/:id
```

**Path Parameters:**
- `id`: Conversion ID

### Resume Conversion
```
POST /hls/resume/:id
```

**Path Parameters:**
- `id`: Conversion ID

### Delete Cache
```
DELETE /hls/delete/:id
```

**Path Parameters:**
- `id`: Conversion ID

## Stream Management

### Get All Streams
```
GET /streams/:id
```

**Path Parameters:**
- `id`: Media file ID

**Response:**
```json
{
  "ok": true,
  "id": "video_123",
  "video_streams": [...],
  "audio_streams": [...],
  "subtitle_streams": [...]
}
```

### Get All Subtitles
```
GET /streams/subs/:id
```

**Path Parameters:**
- `id`: Media file ID

### Get Subtitles by Language
```
GET /streams/subs/:id/:lang
```

**Path Parameters:**
- `id`: Media file ID
- `lang`: Language code (e.g., `pt-BR`, `en`)

### Extract Subtitles
```
POST /streams/extract/:id
```

**Path Parameters:**
- `id`: Media file ID

**Request Body:**
```json
{
  "input_file": "/path/to/video.mkv",
  "languages": ["pt-BR", "en"]
}
```

## Sources Management

### List All Sources
```
GET /sources
```

**Response:**
```json
{
  "ok": true,
  "count": 3,
  "statistics": {
    "total": 3,
    "enabled": 2,
    "disabled": 1,
    "by_type": {
      "anime": 2,
      "torrent": 1,
      "streaming": 0
    }
  },
  "data": [...]
}
```

### Get Single Source
```
GET /sources/:id
```

**Path Parameters:**
- `id`: Source ID

### Get Source Statistics
```
GET /sources/stats
```

### List Enabled Sources
```
GET /sources/enabled
```

### List by Type
```
GET /sources/type/:type
```

**Path Parameters:**
- `type`: Source type (`anime`, `torrent`, `streaming`)

### List by Priority
```
GET /sources/priority
```

Orders sources by priority (highest first).

### Search across Multiple Sources
```
GET /sources/search?query=<query>&sources=<id1>,<id2>&limit=<count>
```

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `query` | string | Yes | Search query |
| `sources` | string | No | Comma-separated source IDs to search |
| `limit` | integer | No | Max results per source (default: 10) |
| `timeout` | integer | No | Search timeout in seconds (default: 30) |

**Response:**
```json
{
  "ok": true,
  "query": "One Piece",
  "sources_queried": ["animefire", "anitsu"],
  "results": {
    "animefire": {
      "status": "success",
      "latency_ms": 245,
      "count": 5,
      "data": [...]
    },
    "anitsu": {
      "status": "success",
      "latency_ms": 512,
      "count": 3,
      "data": [...]
    }
  }
}
```

### Create Custom Source
```
POST /sources
```

**Request Body:**
```json
{
  "id": "custom",
  "name": "Custom Source",
  "description": "My custom source",
  "source_type": "anime",
  "priority": 50,
  "endpoints": ["https://..."],
  "icon_url": "https://...",
  "country": "BR",
  "language": ["pt-BR"]
}
```

### Enable Source
```
POST /sources/:id/enable
```

**Path Parameters:**
- `id`: Source ID

### Disable Source
```
POST /sources/:id/disable
```

**Path Parameters:**
- `id`: Source ID

### Update Source
```
PATCH /sources/:id
```

**Path Parameters:**
- `id`: Source ID

**Request Body:**
```json
{
  "priority": 75,
  "enabled": true,
  "status": "active"
}
```

### Delete Source
```
DELETE /sources/:id
```

**Path Parameters:**
- `id`: Source ID

## Torrent providers

`nekoBT` is the primary provider. When enabled, recoverable nekoBT failures use
Nyaa.si as a basic fallback. Selecting Nyaa.si explicitly never calls nekoBT.

### Search torrents
```
GET /torrent/search?q=<query>
```

Supported structured filters mirror the documented nekoBT API: `limit`,
`offset`, `sortBy`, `category`, `mediaId`, `tvdbid`, `tmdbid`, `episodeIds`,
`episodeMatchAny`, `levels`, `videoCodec`, `videoType`, `audioLang`,
`fansubLang`, `subLang`, `hardsub`, `batch`, `otl`, `mtl`, `upgraded`,
`groupId`, `uploaderId`, `before`, and `after`. Comma-separated fields remain
comma-separated at the provider boundary.

The response includes `requestedProvider`, the provider that actually returned
the result, a fallback report, provider capabilities, and normalized torrent
metadata. Nyaa.si fields unavailable from its feed are null or empty.

`GET /nyaa?q=<query>` remains as a compatibility route and always uses Nyaa.si.

### Torrent details
```
GET /torrent/details/:provider/:id
```

Only providers advertising `torrentDetails` support this endpoint. nekoBT
details include heavy optional metadata such as files, MediaInfo, AnimeTosho,
screenshots, activity, health, and upgrade information. Search does not call
this endpoint per result.

### Provider configuration
```
GET   /torrent/provider/config
PATCH /torrent/provider/config
POST  /torrent/provider/test
```

Configuration responses expose only `apiKeyConfigured`; the key itself is
never returned.

## Error Responses

All errors follow this format:

```json
{
  "ok": false,
  "error": "Error description"
}
```

**HTTP Status Codes:**
- `200` OK
- `400` Bad Request
- `404` Not Found
- `500` Internal Server Error
- `502` Bad Gateway (External API error)

## Rate Limiting

External API limits:
- **AniList:** ~90 requests/minute
- **AniZip:** ~200 requests/minute
- **nekoBT:** API and Cloudflare limits are handled as HTTP 429 with Nyaa.si fallback when enabled

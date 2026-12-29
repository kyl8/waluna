-- Resilient L2 metadata cache + persistent image cache with pin protection & LRU eviction

CREATE TABLE IF NOT EXISTS metadata_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    kind TEXT NOT NULL,
    anilist_id INTEGER,
    payload_json TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    fetched_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    last_accessed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_metadata_cache_anilist
    ON metadata_cache(anilist_id);
CREATE INDEX IF NOT EXISTS idx_metadata_cache_provider_kind
    ON metadata_cache(provider, kind);
CREATE INDEX IF NOT EXISTS idx_metadata_cache_pinned_accessed
    ON metadata_cache(pinned, last_accessed_at ASC);
CREATE INDEX IF NOT EXISTS idx_metadata_cache_expires
    ON metadata_cache(expires_at);

CREATE TABLE IF NOT EXISTS image_cache (
    url_hash TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    file_path TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    anilist_id INTEGER,
    pinned INTEGER NOT NULL DEFAULT 0,
    fetched_at INTEGER NOT NULL,
    last_accessed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_image_cache_anilist
    ON image_cache(anilist_id);
CREATE INDEX IF NOT EXISTS idx_image_cache_pinned_lru
    ON image_cache(pinned, last_accessed_at ASC);

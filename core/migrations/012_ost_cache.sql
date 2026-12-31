-- Anime Soundtracks (kara.moe) metadata cache + on-demand LRU media cache

CREATE TABLE IF NOT EXISTS ost_anime_cache (
    anime_id INTEGER PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'kara.moe',
    tracks_json TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ost_media_cache (
    kid TEXT PRIMARY KEY,
    file_path TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT 'video/mp4',
    size_bytes INTEGER NOT NULL DEFAULT 0,
    last_played_at INTEGER NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_ost_media_cache_lru
    ON ost_media_cache(completed, last_played_at ASC);

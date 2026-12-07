-- Waluna SQLite Schema v1
PRAGMA foreign_keys = ON;

-- Profiles
CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    avatar TEXT,
    accent_color TEXT,
    preferences_json TEXT NOT NULL DEFAULT '{}',
    playback_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

-- Library items (per profile)
CREATE TABLE IF NOT EXISTS library_items (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    anilist_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    poster TEXT,
    banner TEXT,
    total_episodes INTEGER,
    source_id TEXT,
    status TEXT NOT NULL DEFAULT 'watching',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    progress_json TEXT NOT NULL DEFAULT '{}',
    added_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
    UNIQUE(profile_id, anilist_id)
);
CREATE INDEX IF NOT EXISTS idx_library_profile ON library_items(profile_id);
CREATE INDEX IF NOT EXISTS idx_library_anilist ON library_items(anilist_id);
CREATE INDEX IF NOT EXISTS idx_library_status ON library_items(profile_id, status);
CREATE INDEX IF NOT EXISTS idx_library_updated ON library_items(updated_at);
CREATE INDEX IF NOT EXISTS idx_library_profile_status_updated ON library_items(profile_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_library_profile_favorite_updated ON library_items(profile_id, is_favorite, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_library_profile_status_cursor ON library_items(profile_id, status, updated_at DESC, anilist_id DESC);
CREATE INDEX IF NOT EXISTS idx_library_profile_favorite_cursor ON library_items(profile_id, is_favorite, updated_at DESC, anilist_id DESC);

-- Watch progress
CREATE TABLE IF NOT EXISTS watch_progress (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    anilist_id INTEGER NOT NULL,
    episode_number REAL NOT NULL,
    episode_title TEXT,
    current_time REAL NOT NULL DEFAULT 0,
    duration REAL,
    progress_percent REAL,
    completed INTEGER NOT NULL DEFAULT 0,
    source_id TEXT,
    watched_at INTEGER NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
    UNIQUE(profile_id, anilist_id, episode_number)
);
CREATE INDEX IF NOT EXISTS idx_progress_profile ON watch_progress(profile_id);
CREATE INDEX IF NOT EXISTS idx_progress_anilist ON watch_progress(profile_id, anilist_id);
CREATE INDEX IF NOT EXISTS idx_progress_watched ON watch_progress(watched_at);
CREATE INDEX IF NOT EXISTS idx_progress_profile_watched ON watch_progress(profile_id, watched_at DESC);
CREATE INDEX IF NOT EXISTS idx_progress_profile_watched_cursor ON watch_progress(profile_id, watched_at DESC, id DESC);

-- Source matches (fuzzy match persistence)
CREATE TABLE IF NOT EXISTS source_matches (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL,
    anilist_id INTEGER NOT NULL,
    source_anime_id TEXT NOT NULL,
    source_title TEXT,
    matched_title TEXT,
    confidence REAL,
    verified INTEGER NOT NULL DEFAULT 0,
    source_payload_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(source_id, anilist_id)
);
CREATE INDEX IF NOT EXISTS idx_matches_source ON source_matches(source_id);
CREATE INDEX IF NOT EXISTS idx_matches_anilist ON source_matches(anilist_id);

-- Source auth
CREATE TABLE IF NOT EXISTS source_auth (
    source_id TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    has_auth INTEGER NOT NULL DEFAULT 0,
    auth_type TEXT,
    payload_json TEXT,
    expires_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (source_id, profile_id),
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

-- Settings (key-value)
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

-- Generic API/enrichment cache. Used by desktop to keep expensive metadata
-- lookups close to waluna.db while preserving file-cache fallback paths.
CREATE TABLE IF NOT EXISTS app_cache (
    namespace TEXT NOT NULL,
    cache_key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    ttl_seconds INTEGER NOT NULL,
    PRIMARY KEY (namespace, cache_key)
);
CREATE INDEX IF NOT EXISTS idx_app_cache_updated ON app_cache(namespace, updated_at);

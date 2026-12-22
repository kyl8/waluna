-- Waluna SQLite Schema v8: Rich Profiles v2, Collections, Reviews, Trackers & Periodic AniList Sync

CREATE TABLE IF NOT EXISTS profile_trackers (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    username TEXT,
    access_token TEXT,
    refresh_token TEXT,
    expires_at INTEGER,
    config_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, provider)
);

CREATE TABLE IF NOT EXISTS profile_collections (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profile_collections_profile
    ON profile_collections(profile_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS profile_collection_items (
    collection_id TEXT NOT NULL REFERENCES profile_collections(id) ON DELETE CASCADE,
    anime_id TEXT NOT NULL,
    title TEXT,
    cover_url TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (collection_id, anime_id)
);

CREATE INDEX IF NOT EXISTS idx_profile_collection_items_order
    ON profile_collection_items(collection_id, position ASC, added_at ASC);

CREATE TABLE IF NOT EXISTS profile_reviews (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    anime_id TEXT NOT NULL,
    title TEXT,
    cover_url TEXT,
    score INTEGER NOT NULL CHECK(score >= 1 AND score <= 10),
    note TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, anime_id)
);

CREATE INDEX IF NOT EXISTS idx_profile_reviews_profile_updated
    ON profile_reviews(profile_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS profile_anilist_sync (
    profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    anilist_username TEXT NOT NULL,
    anilist_user_id INTEGER,
    anilist_avatar_url TEXT,
    anilist_site_url TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    interval_hours INTEGER NOT NULL DEFAULT 24,
    merge_mode TEXT NOT NULL DEFAULT 'merge' CHECK(merge_mode IN ('merge', 'overwrite')),
    last_synced_at INTEGER,
    next_sync_at INTEGER,
    last_status TEXT NOT NULL DEFAULT 'idle' CHECK(last_status IN ('idle', 'syncing', 'ok', 'error', 'rate_limited')),
    last_error TEXT,
    last_summary_json TEXT,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_anilist_sync_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    synced_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    added INTEGER NOT NULL DEFAULT 0,
    updated INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    error TEXT
);

CREATE INDEX IF NOT EXISTS idx_profile_anilist_sync_logs_profile
    ON profile_anilist_sync_logs(profile_id, synced_at DESC, id DESC);

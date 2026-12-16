-- Waluna SQLite Schema v6: Normalized Library v2 + Separate Watch History

CREATE TABLE IF NOT EXISTS library_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    anilist_id INTEGER,
    mal_id INTEGER,
    title TEXT NOT NULL,
    cover_url TEXT,
    banner_url TEXT,
    source_id TEXT,
    status TEXT NOT NULL DEFAULT 'PLANNING' CHECK(status IN ('WATCHING','COMPLETED','PLANNING','PAUSED','DROPPED')),
    progress INTEGER NOT NULL DEFAULT 0,
    total_episodes INTEGER,
    score REAL NOT NULL DEFAULT 0.0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    rewatch_count INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    current_episode INTEGER NOT NULL DEFAULT 0,
    episode_title TEXT,
    source_episode TEXT,
    last_position_ms INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER,
    completed_at INTEGER,
    added_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(profile_id, anilist_id),
    UNIQUE(profile_id, mal_id)
);

CREATE INDEX IF NOT EXISTS idx_library_entries_profile_status_updated
    ON library_entries(profile_id, status, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_library_entries_profile_favorite_updated
    ON library_entries(profile_id, is_favorite, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_library_entries_profile_updated
    ON library_entries(profile_id, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_library_entries_profile_score
    ON library_entries(profile_id, score DESC, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS watch_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    entry_id INTEGER NOT NULL REFERENCES library_entries(id) ON DELETE CASCADE,
    episode INTEGER NOT NULL,
    episode_title TEXT,
    position_ms INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    watched_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_watch_history_profile_watched
    ON watch_history(profile_id, watched_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_watch_history_entry_watched
    ON watch_history(entry_id, watched_at DESC, id DESC);

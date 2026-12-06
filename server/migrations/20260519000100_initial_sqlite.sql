CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    avatar_path TEXT,
    accent_color TEXT,
    preferences_json TEXT NOT NULL DEFAULT '{}',
    playback_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS anime (
    anilist_id INTEGER PRIMARY KEY,
    title_romaji TEXT,
    title_english TEXT,
    title_native TEXT,
    description TEXT,
    cover_image TEXT,
    banner_image TEXT,
    episodes INTEGER,
    season TEXT,
    season_year INTEGER,
    format TEXT,
    status TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS episodes (
    id TEXT PRIMARY KEY,
    anilist_id INTEGER NOT NULL,
    episode_number REAL NOT NULL,
    title TEXT,
    description TEXT,
    thumbnail TEXT,
    duration_seconds INTEGER,
    air_date TEXT,
    source TEXT,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (anilist_id) REFERENCES anime(anilist_id) ON DELETE CASCADE,
    UNIQUE(anilist_id, episode_number, source)
);

CREATE TABLE IF NOT EXISTS library_items (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    anilist_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
    FOREIGN KEY (anilist_id) REFERENCES anime(anilist_id) ON DELETE CASCADE,
    UNIQUE(profile_id, anilist_id)
);

CREATE TABLE IF NOT EXISTS watch_progress (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    anilist_id INTEGER NOT NULL,
    episode_number REAL NOT NULL,
    episode_title TEXT,
    source_id TEXT,
    position_seconds REAL NOT NULL DEFAULT 0,
    duration_seconds REAL,
    percentage REAL,
    completed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
    FOREIGN KEY (anilist_id) REFERENCES anime(anilist_id) ON DELETE CASCADE,
    UNIQUE(profile_id, anilist_id, episode_number)
);

CREATE TABLE IF NOT EXISTS downloads (
    id TEXT PRIMARY KEY,
    anilist_id INTEGER,
    episode_number REAL,
    torrent_hash TEXT,
    magnet TEXT,
    name TEXT,
    status TEXT NOT NULL,
    file_path TEXT,
    hls_path TEXT,
    subtitle_path TEXT,
    progress REAL NOT NULL DEFAULT 0,
    download_speed REAL,
    upload_speed REAL,
    peers INTEGER,
    eta_seconds INTEGER,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (anilist_id) REFERENCES anime(anilist_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS torrent_sessions (
    torrent_hash TEXT PRIMARY KEY,
    name TEXT,
    save_path TEXT,
    total_size INTEGER,
    completed_size INTEGER,
    selected_files_json TEXT,
    trackers_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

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
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (anilist_id) REFERENCES anime(anilist_id) ON DELETE CASCADE,
    UNIQUE(source_id, anilist_id)
);

CREATE TABLE IF NOT EXISTS source_auth (
    profile_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    has_auth INTEGER NOT NULL DEFAULT 0,
    auth_type TEXT,
    encrypted_payload TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
    PRIMARY KEY(profile_id, source_id)
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profiles_updated_at ON profiles(updated_at);

CREATE INDEX IF NOT EXISTS idx_anime_updated_at ON anime(updated_at);
CREATE INDEX IF NOT EXISTS idx_anime_status ON anime(status);
CREATE INDEX IF NOT EXISTS idx_anime_season_year ON anime(season_year);

CREATE INDEX IF NOT EXISTS idx_episodes_anilist_id ON episodes(anilist_id);
CREATE INDEX IF NOT EXISTS idx_episodes_updated_at ON episodes(updated_at);
CREATE INDEX IF NOT EXISTS idx_episodes_source ON episodes(source);

CREATE INDEX IF NOT EXISTS idx_library_profile_id ON library_items(profile_id);
CREATE INDEX IF NOT EXISTS idx_library_anilist_id ON library_items(anilist_id);
CREATE INDEX IF NOT EXISTS idx_library_status ON library_items(status);
CREATE INDEX IF NOT EXISTS idx_library_updated_at ON library_items(updated_at);

CREATE INDEX IF NOT EXISTS idx_watch_progress_profile_id ON watch_progress(profile_id);
CREATE INDEX IF NOT EXISTS idx_watch_progress_anilist_id ON watch_progress(anilist_id);
CREATE INDEX IF NOT EXISTS idx_watch_progress_updated_at ON watch_progress(updated_at);
CREATE INDEX IF NOT EXISTS idx_watch_progress_completed ON watch_progress(completed);

CREATE INDEX IF NOT EXISTS idx_downloads_anilist_id ON downloads(anilist_id);
CREATE INDEX IF NOT EXISTS idx_downloads_torrent_hash ON downloads(torrent_hash);
CREATE INDEX IF NOT EXISTS idx_downloads_status ON downloads(status);
CREATE INDEX IF NOT EXISTS idx_downloads_updated_at ON downloads(updated_at);

CREATE INDEX IF NOT EXISTS idx_source_matches_source_id ON source_matches(source_id);
CREATE INDEX IF NOT EXISTS idx_source_matches_anilist_id ON source_matches(anilist_id);
CREATE INDEX IF NOT EXISTS idx_source_matches_verified ON source_matches(verified);
CREATE INDEX IF NOT EXISTS idx_source_matches_updated_at ON source_matches(updated_at);

CREATE INDEX IF NOT EXISTS idx_source_auth_profile_id ON source_auth(profile_id);
CREATE INDEX IF NOT EXISTS idx_source_auth_source_id ON source_auth(source_id);
CREATE INDEX IF NOT EXISTS idx_source_auth_updated_at ON source_auth(updated_at);

-- Waluna SQLite Schema v9: Bidirectional AniList Sync, OAuth Auth, Outbox & Conflicts

CREATE TABLE IF NOT EXISTS profile_anilist_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    anilist_id INTEGER NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('upsert', 'delete')),
    payload_json TEXT NOT NULL DEFAULT '{}',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    updated_at INTEGER NOT NULL,
    UNIQUE(profile_id, anilist_id)
);

CREATE INDEX IF NOT EXISTS idx_profile_anilist_outbox_due
    ON profile_anilist_outbox(next_attempt_at ASC, profile_id);

CREATE TABLE IF NOT EXISTS profile_anilist_conflicts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    anilist_id INTEGER NOT NULL,
    anime_title TEXT NOT NULL,
    cover_url TEXT,
    local_json TEXT NOT NULL,
    remote_json TEXT NOT NULL,
    diff_fields_json TEXT NOT NULL DEFAULT '[]',
    detected_at INTEGER NOT NULL,
    UNIQUE(profile_id, anilist_id)
);

CREATE INDEX IF NOT EXISTS idx_profile_anilist_conflicts_profile
    ON profile_anilist_conflicts(profile_id, detected_at DESC, id DESC);

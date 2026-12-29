-- Native Profile Cosmetics & Avatar Decorations
-- Packs are fetched from external pack.json catalogs and cached locally on disk.

CREATE TABLE IF NOT EXISTS cosmetic_packs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    source_url TEXT NOT NULL UNIQUE,
    etag TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_synced_at INTEGER,
    raw_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cosmetic_packs_enabled
    ON cosmetic_packs(enabled);

CREATE TABLE IF NOT EXISTS profile_cosmetics (
    profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    decoration_pack_id TEXT,
    decoration_item_id TEXT,
    custom_decoration_path TEXT,
    animated_avatar_path TEXT,
    animated_banner_path TEXT
);

-- Waluna SDK v2 + Marketplace tables (idempotent)

CREATE TABLE IF NOT EXISTS source_settings (
    source_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    is_secret INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (source_id, key)
);

CREATE TABLE IF NOT EXISTS source_store (
    source_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (source_id, key)
);

CREATE TABLE IF NOT EXISTS cf_clearance_cache (
    domain TEXT PRIMARY KEY,
    cookies_json TEXT NOT NULL,
    user_agent TEXT,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS id_mappings_cache (
    cache_key TEXT PRIMARY KEY,
    anilist_id INTEGER,
    mal_id INTEGER,
    tmdb_id INTEGER,
    anidb_id INTEGER,
    payload_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_id_mappings_anilist ON id_mappings_cache(anilist_id);
CREATE INDEX IF NOT EXISTS idx_id_mappings_mal ON id_mappings_cache(mal_id);
CREATE INDEX IF NOT EXISTS idx_id_mappings_tmdb ON id_mappings_cache(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_id_mappings_anidb ON id_mappings_cache(anidb_id);

CREATE TABLE IF NOT EXISTS plugin_approvals (
    plugin_id TEXT PRIMARY KEY,
    permissions_hash TEXT NOT NULL,
    approved_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS marketplace_repos (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL UNIQUE,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_fetched_at INTEGER,
    last_error TEXT,
    added_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS marketplace_installed (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    repo_id TEXT,
    version TEXT NOT NULL,
    sha256 TEXT,
    manifest_url TEXT,
    payload_url TEXT,
    permissions_json TEXT NOT NULL DEFAULT '[]',
    allow_json TEXT NOT NULL DEFAULT '{}',
    unsafe_flags_json TEXT NOT NULL DEFAULT '[]',
    auto_update INTEGER NOT NULL DEFAULT 0,
    update_available TEXT,
    update_sha256 TEXT,
    update_payload_url TEXT,
    update_manifest_url TEXT,
    installed_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (kind, id)
);

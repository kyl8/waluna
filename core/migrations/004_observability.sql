CREATE TABLE IF NOT EXISTS observability_task_stats (
    category TEXT PRIMARY KEY,
    samples INTEGER NOT NULL,
    average_ms REAL NOT NULL,
    ema_ms REAL NOT NULL,
    min_ms INTEGER NOT NULL,
    max_ms INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS observability_sessions (
    session_id TEXT PRIMARY KEY,
    started_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    version TEXT NOT NULL,
    platform TEXT NOT NULL,
    architecture TEXT NOT NULL,
    startup_ms INTEGER,
    ttff_ms INTEGER,
    peak_private_bytes INTEGER,
    peak_cpu_percent REAL,
    error_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_observability_sessions_started
ON observability_sessions(started_at DESC);

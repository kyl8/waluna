use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tracing::{debug, info, warn};

use super::client::OstTrackGroups;

pub const OST_METADATA_TTL_SECS: i64 = 7 * 24 * 60 * 60; // 7 days
pub const MAX_SINGLE_OST_CACHE_BYTES: u64 = 180 * 1024 * 1024; // 180 MB safety cap

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OstCacheStats {
    pub total_bytes: u64,
    pub track_count: u64,
    pub max_mb: u64,
}

#[derive(Debug, Clone)]
pub struct CachedAnimeTracks {
    pub groups: OstTrackGroups,
    pub fetched_at: i64,
    pub expires_at: i64,
}

impl CachedAnimeTracks {
    pub fn is_fresh(&self, now_secs: i64) -> bool {
        now_secs < self.expires_at
    }
}

#[derive(Debug, Clone)]
pub struct CachedMediaRow {
    pub kid: String,
    pub file_path: String,
    pub content_type: String,
    pub size_bytes: u64,
    pub last_played_at: i64,
    pub completed: bool,
}

#[derive(sqlx::FromRow)]
struct OstAnimeCacheDbRow {
    tracks_json: String,
    fetched_at: i64,
    expires_at: i64,
}

#[derive(sqlx::FromRow)]
struct OstMediaCacheDbRow {
    kid: String,
    file_path: String,
    content_type: String,
    size_bytes: i64,
    last_played_at: i64,
    completed: i64,
}

/// Strictly validates a kara.moe `kid` (UUID / alphanumeric + dash/underscore, max 80 chars).
pub fn is_valid_kid(kid: &str) -> bool {
    !kid.is_empty()
        && kid.len() <= 80
        && kid
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn ost_cache_dir(cache_dir: &Path) -> PathBuf {
    cache_dir.join("ost")
}

pub async fn get_cached_anime_tracks(
    pool: &SqlitePool,
    anime_id: i64,
) -> Option<CachedAnimeTracks> {
    let row = sqlx::query_as::<_, OstAnimeCacheDbRow>(
        "SELECT tracks_json, fetched_at, expires_at FROM ost_anime_cache WHERE anime_id = ?",
    )
    .bind(anime_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()?;

    let groups = serde_json::from_str::<OstTrackGroups>(&row.tracks_json).ok()?;
    Some(CachedAnimeTracks {
        groups,
        fetched_at: row.fetched_at,
        expires_at: row.expires_at,
    })
}

pub async fn put_cached_anime_tracks(
    pool: &SqlitePool,
    anime_id: i64,
    groups: &OstTrackGroups,
) -> Result<(), sqlx::Error> {
    let now = Utc::now().timestamp();
    let expires_at = now + OST_METADATA_TTL_SECS;
    let json = serde_json::to_string(groups).unwrap_or_else(|_| "{}".to_string());
    sqlx::query(
        "INSERT INTO ost_anime_cache (anime_id, source, tracks_json, fetched_at, expires_at)
         VALUES (?, 'kara.moe', ?, ?, ?)
         ON CONFLICT(anime_id) DO UPDATE SET
           tracks_json = excluded.tracks_json,
           fetched_at = excluded.fetched_at,
           expires_at = excluded.expires_at",
    )
    .bind(anime_id)
    .bind(&json)
    .bind(now)
    .bind(expires_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn find_media_hint_in_db(
    pool: &SqlitePool,
    kid: &str,
) -> Option<super::client::MediaHint> {
    let pattern = format!("%\"{kid}\"%");
    let rows: Vec<(String,)> = sqlx::query_as(
        "SELECT tracks_json FROM ost_anime_cache WHERE tracks_json LIKE ? LIMIT 5",
    )
    .bind(pattern)
    .fetch_all(pool)
    .await
    .ok()?;

    for (raw,) in rows {
        if let Ok(groups) = serde_json::from_str::<OstTrackGroups>(&raw) {
            for track in groups.all_tracks() {
                if track.kid == kid {
                    return Some(super::client::MediaHint {
                        mediafile: track.mediafile.clone(),
                        hardsub_file: track.hardsub_file.clone(),
                    });
                }
            }
        }
    }
    None
}

pub async fn get_completed_media_kids(pool: &SqlitePool) -> HashSet<String> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT kid, file_path FROM ost_media_cache WHERE completed = 1",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    let mut set = HashSet::with_capacity(rows.len());
    for (kid, path) in rows {
        if std::path::Path::new(&path).exists() {
            set.insert(kid);
        }
    }
    set
}

pub async fn get_cached_media(pool: &SqlitePool, cache_key: &str) -> Option<CachedMediaRow> {
    let row = sqlx::query_as::<_, OstMediaCacheDbRow>(
        "SELECT kid, file_path, content_type, size_bytes, last_played_at, completed
         FROM ost_media_cache
         WHERE kid = ? AND completed = 1",
    )
    .bind(cache_key)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()?;

    Some(CachedMediaRow {
        kid: row.kid,
        file_path: row.file_path,
        content_type: row.content_type,
        size_bytes: row.size_bytes.max(0) as u64,
        last_played_at: row.last_played_at,
        completed: row.completed != 0,
    })
}

pub async fn touch_media_last_played(pool: &SqlitePool, cache_key: &str) {
    let now = Utc::now().timestamp();
    let _ = sqlx::query("UPDATE ost_media_cache SET last_played_at = ? WHERE kid = ?")
        .bind(now)
        .bind(cache_key)
        .execute(pool)
        .await;
}

pub async fn commit_cached_media(
    pool: &SqlitePool,
    cache_key: &str,
    part_path: &Path,
    final_path: &Path,
    content_type: &str,
    size_bytes: u64,
    max_mb: u64,
) -> std::io::Result<()> {
    if cfg!(windows) && tokio::fs::try_exists(final_path).await.unwrap_or(false) {
        let _ = tokio::fs::remove_file(final_path).await;
    }
    tokio::fs::rename(part_path, final_path).await?;

    let now = Utc::now().timestamp();
    let path_str = final_path.to_string_lossy().to_string();
    if let Err(err) = sqlx::query(
        "INSERT INTO ost_media_cache (kid, file_path, content_type, size_bytes, last_played_at, completed)
         VALUES (?, ?, ?, ?, ?, 1)
         ON CONFLICT(kid) DO UPDATE SET
           file_path = excluded.file_path,
           content_type = excluded.content_type,
           size_bytes = excluded.size_bytes,
           last_played_at = excluded.last_played_at,
           completed = 1",
    )
    .bind(cache_key)
    .bind(&path_str)
    .bind(content_type)
    .bind(size_bytes as i64)
    .bind(now)
    .execute(pool)
    .await
    {
        warn!(%err, kid = %cache_key, "Failed to persist ost_media_cache row");
    }

    let max_bytes = max_mb.saturating_mul(1024 * 1024);
    if max_bytes > 0 {
        if let Err(err) = enforce_ost_lru_limit(pool, max_bytes).await {
            warn!(%err, "OST LRU eviction failed");
        }
    }

    Ok(())
}

/// Evicts least-recently-played OST files (`ORDER BY last_played_at ASC`) until
/// total cached bytes are `<= max_bytes`.
pub async fn enforce_ost_lru_limit(
    pool: &SqlitePool,
    max_bytes: u64,
) -> Result<u64, sqlx::Error> {
    let mut total_bytes: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(size_bytes), 0) FROM ost_media_cache WHERE completed = 1",
    )
    .fetch_one(pool)
    .await?;

    let limit = max_bytes as i64;
    if total_bytes <= limit {
        return Ok(0);
    }

    let victims: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT kid, file_path, size_bytes
         FROM ost_media_cache
         WHERE completed = 1
         ORDER BY last_played_at ASC",
    )
    .fetch_all(pool)
    .await?;

    let mut evicted: u64 = 0;
    for (kid, file_path, size_bytes) in victims {
        if total_bytes <= limit {
            break;
        }
        let deleted = sqlx::query("DELETE FROM ost_media_cache WHERE kid = ?")
            .bind(&kid)
            .execute(pool)
            .await?;
        if deleted.rows_affected() > 0 {
            let _ = tokio::fs::remove_file(&file_path).await;
            total_bytes = total_bytes.saturating_sub(size_bytes);
            evicted += 1;
        }
    }

    if evicted > 0 {
        info!(
            evicted,
            remaining_bytes = total_bytes.max(0),
            max_bytes,
            "Evicted OST media files by LRU"
        );
    }
    Ok(evicted)
}

pub async fn get_ost_cache_stats(pool: &SqlitePool, max_mb: u64) -> OstCacheStats {
    let row: (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM ost_media_cache WHERE completed = 1",
    )
    .fetch_one(pool)
    .await
    .unwrap_or((0, 0));

    OstCacheStats {
        track_count: row.0.max(0) as u64,
        total_bytes: row.1.max(0) as u64,
        max_mb,
    }
}

pub async fn clear_ost_cache(
    pool: &SqlitePool,
    cache_dir: &Path,
) -> Result<(u64, u64), sqlx::Error> {
    let rows: Vec<(String, String, i64)> =
        sqlx::query_as("SELECT kid, file_path, size_bytes FROM ost_media_cache")
            .fetch_all(pool)
            .await?;

    let mut removed_tracks: u64 = 0;
    let mut freed_bytes: u64 = 0;
    for (_, file_path, size_bytes) in &rows {
        let _ = tokio::fs::remove_file(file_path).await;
        removed_tracks += 1;
        freed_bytes = freed_bytes.saturating_add((*size_bytes).max(0) as u64);
    }

    sqlx::query("DELETE FROM ost_media_cache")
        .execute(pool)
        .await?;

    // Also remove any lingering .part or orphaned files in `<cache_dir>/ost/`
    let ost_dir = ost_cache_dir(cache_dir);
    if let Ok(mut rd) = tokio::fs::read_dir(&ost_dir).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let path = entry.path();
            if path.is_file() {
                let _ = tokio::fs::remove_file(&path).await;
            }
        }
    }

    debug!(removed_tracks, freed_bytes, "Cleared OST disk cache");
    Ok((removed_tracks, freed_bytes))
}

pub fn unique_part_path(ost_dir: &Path, cache_key: &str) -> PathBuf {
    static SEQ: AtomicU64 = AtomicU64::new(1);
    let n = SEQ.fetch_add(1, Ordering::Relaxed);
    ost_dir.join(format!("{cache_key}.{}.{n}.part", std::process::id()))
}

/// Parses an HTTP `Range: bytes=start-end` header against `total_len`.
pub fn parse_byte_range(header_value: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let trimmed = header_value.trim();
    let spec = trimmed.strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;

    if start_str.is_empty() {
        let suffix = end_str.trim().parse::<u64>().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }

    let start = start_str.trim().parse::<u64>().ok()?;
    if start >= total_len {
        return None;
    }

    let end = if end_str.trim().is_empty() {
        total_len - 1
    } else {
        end_str.trim().parse::<u64>().ok()?.min(total_len - 1)
    };

    if end < start {
        return None;
    }
    Some((start, end))
}

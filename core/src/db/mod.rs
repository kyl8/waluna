pub mod repositories;

use std::time::{Duration, Instant};

use anyhow::Result;
use serde::Serialize;
use serde_json::Value;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::SqlitePool;

pub type DbPool = SqlitePool;

pub async fn init_pool(path: &std::path::Path) -> Result<DbPool> {
    let options = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
        .busy_timeout(Duration::from_secs(30));

    let pool = SqlitePoolOptions::new()
        .max_connections(4)
        .connect_with(options)
        .await?;

    run_migrations(&pool).await?;
    Ok(pool)
}

async fn run_migrations(pool: &SqlitePool) -> Result<()> {
    let schema = include_str!("../../migrations/001_initial_schema.sql")
        .lines()
        .filter(|line| !line.trim_start().starts_with("--"))
        .collect::<Vec<_>>()
        .join("\n");
    for statement in schema.split(';') {
        let trimmed = statement.trim();
        if trimmed.is_empty() {
            continue;
        }
        sqlx::query(trimmed).execute(pool).await?;
    }
    // Incremental migrations (safe to re-run due to IF NOT EXISTS / ADD COLUMN idempotency)
    let m002 = "ALTER TABLE watch_progress ADD COLUMN source_episode TEXT";
    let _ = sqlx::query(m002).execute(pool).await; // ignore if column already exists
    let m003 = "ALTER TABLE source_matches ADD COLUMN source_payload_json TEXT";
    let _ = sqlx::query(m003).execute(pool).await; // ignore if column already exists
    sqlx::raw_sql(include_str!("../../migrations/004_observability.sql"))
        .execute(pool)
        .await?;
    let m005 = include_str!("../../migrations/005_observability_runtime_kind.sql").trim();
    let _ = sqlx::query(m005).execute(pool).await;
    Ok(())
}

pub async fn load_observability_history(
    pool: &SqlitePool,
) -> Result<(
    Vec<(String, crate::observability::DurationStatsSnapshot)>,
    Vec<crate::observability::SessionSummary>,
)> {
    let duration_rows = sqlx::query_as::<_, ObservabilityDurationRow>(
        "SELECT category, samples, average_ms, ema_ms, min_ms, max_ms
         FROM observability_task_stats",
    )
    .fetch_all(pool)
    .await?;
    let sessions = sqlx::query_as::<_, ObservabilitySessionRow>(
        "SELECT session_id, started_at, last_seen_at, version, platform, architecture, desktop,
                startup_ms, ttff_ms, peak_private_bytes, peak_cpu_percent, error_count
         FROM observability_sessions ORDER BY started_at DESC LIMIT 30",
    )
    .fetch_all(pool)
    .await?;
    Ok((
        duration_rows
            .into_iter()
            .map(|row| {
                (
                    row.category,
                    crate::observability::DurationStatsSnapshot {
                        samples: row.samples.max(0) as u64,
                        average_ms: row.average_ms,
                        ema_ms: row.ema_ms,
                        min_ms: row.min_ms.max(0) as u64,
                        max_ms: row.max_ms.max(0) as u64,
                    },
                )
            })
            .collect(),
        sessions
            .into_iter()
            .map(|row| crate::observability::SessionSummary {
                session_id: row.session_id,
                started_at: chrono::DateTime::from_timestamp_millis(row.started_at)
                    .unwrap_or_default(),
                last_seen_at: chrono::DateTime::from_timestamp_millis(row.last_seen_at)
                    .unwrap_or_default(),
                version: row.version,
                platform: row.platform,
                architecture: row.architecture,
                desktop: row.desktop != 0,
                startup_ms: row.startup_ms.map(|value| value.max(0) as u64),
                ttff_ms: row.ttff_ms.map(|value| value.max(0) as u64),
                peak_private_bytes: row.peak_private_bytes.map(|value| value.max(0) as u64),
                peak_cpu_percent: row.peak_cpu_percent,
                error_count: row.error_count.max(0) as u64,
            })
            .collect(),
    ))
}

pub async fn persist_observability_snapshot(
    pool: &SqlitePool,
    snapshot: &crate::observability::ObservabilitySnapshot,
) -> Result<()> {
    let mut transaction = pool.begin().await?;
    let now = chrono::Utc::now().timestamp_millis();
    for (category, stats) in &snapshot.task_durations {
        sqlx::query(
            "INSERT INTO observability_task_stats
             (category, samples, average_ms, ema_ms, min_ms, max_ms, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(category) DO UPDATE SET
               samples = excluded.samples,
               average_ms = excluded.average_ms,
               ema_ms = excluded.ema_ms,
               min_ms = excluded.min_ms,
               max_ms = excluded.max_ms,
               updated_at = excluded.updated_at",
        )
        .bind(category)
        .bind(stats.samples as i64)
        .bind(stats.average_ms)
        .bind(stats.ema_ms)
        .bind(stats.min_ms as i64)
        .bind(stats.max_ms as i64)
        .bind(now)
        .execute(&mut *transaction)
        .await?;
    }

    let startup_ms = latest_completed_duration(snapshot, "startup.core");
    let ttff_ms = latest_completed_duration(snapshot, "player.open");
    let peak_private_bytes = snapshot
        .resources
        .iter()
        .map(|sample| {
            let process_total = sample
                .processes
                .iter()
                .filter_map(|process| process.private_bytes)
                .sum::<u64>();
            if process_total > 0 {
                process_total
            } else {
                sample.private_bytes.unwrap_or(0)
            }
        })
        .max();
    let peak_cpu_percent = snapshot
        .resources
        .iter()
        .filter_map(|sample| sample.cpu_percent)
        .reduce(f64::max);
    sqlx::query(
        "INSERT INTO observability_sessions
         (session_id, started_at, last_seen_at, version, platform, architecture, desktop,
          startup_ms, ttff_ms, peak_private_bytes, peak_cpu_percent, error_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           last_seen_at = excluded.last_seen_at,
           desktop = excluded.desktop,
           startup_ms = excluded.startup_ms,
           ttff_ms = excluded.ttff_ms,
           peak_private_bytes = excluded.peak_private_bytes,
           peak_cpu_percent = excluded.peak_cpu_percent,
           error_count = excluded.error_count",
    )
    .bind(&snapshot.session_id)
    .bind(snapshot.started_at.timestamp_millis())
    .bind(now)
    .bind(env!("CARGO_PKG_VERSION"))
    .bind(std::env::consts::OS)
    .bind(std::env::consts::ARCH)
    .bind(snapshot.desktop)
    .bind(startup_ms.map(|value| value as i64))
    .bind(ttff_ms.map(|value| value as i64))
    .bind(peak_private_bytes.map(|value| value as i64))
    .bind(peak_cpu_percent)
    .bind(snapshot.errors.len() as i64)
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "DELETE FROM observability_sessions
         WHERE session_id NOT IN (
           SELECT session_id FROM observability_sessions ORDER BY started_at DESC LIMIT 30
         )",
    )
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(())
}

fn latest_completed_duration(
    snapshot: &crate::observability::ObservabilitySnapshot,
    category: &str,
) -> Option<u64> {
    snapshot
        .tasks
        .iter()
        .rev()
        .find(|task| {
            task.category == category && task.status == crate::observability::TaskStatus::Completed
        })
        .and_then(|task| task.duration_ms)
}

#[derive(sqlx::FromRow)]
struct ObservabilityDurationRow {
    category: String,
    samples: i64,
    average_ms: f64,
    ema_ms: f64,
    min_ms: i64,
    max_ms: i64,
}

#[derive(sqlx::FromRow)]
struct ObservabilitySessionRow {
    session_id: String,
    started_at: i64,
    last_seen_at: i64,
    version: String,
    platform: String,
    architecture: String,
    desktop: i64,
    startup_ms: Option<i64>,
    ttff_ms: Option<i64>,
    peak_private_bytes: Option<i64>,
    peak_cpu_percent: Option<f64>,
    error_count: i64,
}

pub async fn cache_get_json(
    namespace: &str,
    cache_key: &str,
    max_age: Option<Duration>,
) -> Option<Value> {
    let started = Instant::now();
    let pool = get_global_pool()?;
    let query = sqlx::query_as::<_, CacheRow>(
        "SELECT value_json, updated_at, ttl_seconds FROM app_cache WHERE namespace = ? AND cache_key = ?",
    )
    .bind(namespace)
    .bind(cache_key)
    .fetch_optional(pool)
    .await;
    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(false, duration_ms, duration_ms >= 50);
    let row = match query {
        Ok(Some(row)) => row,
        _ => {
            crate::observability::manager().record_cache(false, duration_ms);
            return None;
        }
    };

    let now = chrono::Utc::now().timestamp();
    let age = now - row.updated_at;
    let expired_by_row_ttl = row.ttl_seconds > 0 && age > row.ttl_seconds;
    let expired_by_max_age = max_age.is_some_and(|m| age > m.as_secs() as i64);
    if expired_by_row_ttl || expired_by_max_age {
        crate::observability::manager().record_cache(false, duration_ms);
        return None;
    }
    let value = serde_json::from_str(&row.value_json).ok();
    crate::observability::manager().record_cache(value.is_some(), duration_ms);
    value
}

pub async fn cache_get_json_stale_within(
    namespace: &str,
    cache_key: &str,
    max_age: Option<Duration>,
) -> Option<Value> {
    let started = Instant::now();
    let pool = get_global_pool()?;
    let query = sqlx::query_as::<_, CacheRow>(
        "SELECT value_json, updated_at, ttl_seconds FROM app_cache WHERE namespace = ? AND cache_key = ?",
    )
    .bind(namespace)
    .bind(cache_key)
    .fetch_optional(pool)
    .await;
    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(false, duration_ms, duration_ms >= 50);
    let row = match query {
        Ok(Some(row)) => row,
        _ => {
            crate::observability::manager().record_cache(false, duration_ms);
            return None;
        }
    };

    if let Some(max_age) = max_age {
        let age = chrono::Utc::now()
            .timestamp()
            .saturating_sub(row.updated_at);
        if age > max_age.as_secs() as i64 {
            crate::observability::manager().record_cache(false, duration_ms);
            return None;
        }
    }
    let value = serde_json::from_str(&row.value_json).ok();
    crate::observability::manager().record_cache(value.is_some(), duration_ms);
    value
}

pub async fn cache_set_json(
    namespace: &str,
    cache_key: &str,
    value: &Value,
    ttl: Duration,
) -> Result<()> {
    let pool = get_global_pool().ok_or_else(|| anyhow::anyhow!("DB pool not initialized"))?;
    let json = serde_json::to_string(value)?;
    let now = chrono::Utc::now().timestamp();
    let ttl_secs = ttl.as_secs() as i64;

    let started = Instant::now();
    let result = sqlx::query(
        "INSERT INTO app_cache (namespace, cache_key, value_json, updated_at, ttl_seconds)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(namespace, cache_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, ttl_seconds = excluded.ttl_seconds",
    )
    .bind(namespace)
    .bind(cache_key)
    .bind(&json)
    .bind(now)
    .bind(ttl_secs)
    .execute(pool)
    .await;

    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(true, duration_ms, duration_ms >= 50);
    result?;
    crate::observability::manager().record_cache_write(duration_ms);

    Ok(())
}

pub async fn cache_delete(namespace: &str, cache_key: &str) -> Result<u64> {
    let started = Instant::now();
    let pool = get_global_pool().ok_or_else(|| anyhow::anyhow!("DB pool not initialized"))?;
    let result = sqlx::query("DELETE FROM app_cache WHERE namespace = ? AND cache_key = ?")
        .bind(namespace)
        .bind(cache_key)
        .execute(pool)
        .await;
    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(true, duration_ms, duration_ms >= 50);
    let result = result?;
    let rows = result.rows_affected();
    crate::observability::manager().record_cache_invalidation(rows, duration_ms);
    Ok(rows)
}

pub async fn cache_delete_prefix(namespace: &str, prefix: &str) -> Result<u64> {
    let started = Instant::now();
    let pool = get_global_pool().ok_or_else(|| anyhow::anyhow!("DB pool not initialized"))?;
    let escaped = prefix
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    let pattern = format!("{}%", escaped);
    let result =
        sqlx::query("DELETE FROM app_cache WHERE namespace = ? AND cache_key LIKE ? ESCAPE '\\'")
            .bind(namespace)
            .bind(pattern)
            .execute(pool)
            .await;
    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(true, duration_ms, duration_ms >= 50);
    let result = result?;
    let rows = result.rows_affected();
    crate::observability::manager().record_cache_invalidation(rows, duration_ms);
    Ok(rows)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheEntryStat {
    pub key: String,
    pub age_seconds: i64,
    pub ttl_seconds: i64,
    pub valid: bool,
}

pub async fn cache_namespace_stats(namespace: &str) -> Result<Vec<CacheEntryStat>> {
    let started = Instant::now();
    let pool = get_global_pool().ok_or_else(|| anyhow::anyhow!("DB pool not initialized"))?;
    let rows = sqlx::query_as::<_, CacheStatRow>(
        "SELECT cache_key, updated_at, ttl_seconds FROM app_cache WHERE namespace = ? ORDER BY updated_at DESC",
    )
    .bind(namespace)
    .fetch_all(pool)
    .await;
    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(false, duration_ms, duration_ms >= 50);
    let rows = rows?;
    let now = chrono::Utc::now().timestamp();
    Ok(rows
        .into_iter()
        .map(|row| {
            let age_seconds = now.saturating_sub(row.updated_at);
            CacheEntryStat {
                key: row.cache_key,
                age_seconds,
                ttl_seconds: row.ttl_seconds,
                valid: row.ttl_seconds <= 0 || age_seconds <= row.ttl_seconds,
            }
        })
        .collect())
}

pub async fn cache_prune_older_than(max_age: Duration) -> Result<u64> {
    let started = Instant::now();
    let pool = get_global_pool().ok_or_else(|| anyhow::anyhow!("DB pool not initialized"))?;
    let cutoff = chrono::Utc::now()
        .timestamp()
        .saturating_sub(max_age.as_secs() as i64);
    let result = sqlx::query("DELETE FROM app_cache WHERE updated_at < ?")
        .bind(cutoff)
        .execute(pool)
        .await;
    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(true, duration_ms, duration_ms >= 50);
    let result = result?;
    let rows = result.rows_affected();
    crate::observability::manager().record_cache_eviction(rows, duration_ms);
    Ok(rows)
}

#[derive(sqlx::FromRow)]
struct CacheRow {
    value_json: String,
    updated_at: i64,
    ttl_seconds: i64,
}

#[derive(sqlx::FromRow)]
struct CacheStatRow {
    cache_key: String,
    updated_at: i64,
    ttl_seconds: i64,
}

// Global pool singleton for cache functions that don't receive pool as parameter
static GLOBAL_POOL: std::sync::OnceLock<SqlitePool> = std::sync::OnceLock::new();

pub fn set_global_pool(pool: SqlitePool) {
    let _ = GLOBAL_POOL.set(pool);
}

fn get_global_pool() -> Option<&'static SqlitePool> {
    GLOBAL_POOL.get()
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use crate::infra::external::metadata_cache as metadata;

    use super::*;

    async fn ensure_test_pool() {
        if get_global_pool().is_some() {
            return;
        }
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        run_migrations(&pool).await.unwrap();
        set_global_pool(pool);
    }

    #[tokio::test]
    async fn fresh_hit_bypasses_loader_and_expired_data_remains_bounded_stale() {
        ensure_test_pool().await;
        let namespace = "metadata-cache-test";
        let key = "v1:anime:merged:21:pt-BR";
        cache_set_json(
            namespace,
            key,
            &serde_json::json!({"title": "One Piece"}),
            Duration::from_secs(60),
        )
        .await
        .unwrap();

        let provider_calls = AtomicUsize::new(0);
        let value = match cache_get_json(namespace, key, Some(Duration::from_secs(60))).await {
            Some(value) => value,
            None => {
                provider_calls.fetch_add(1, Ordering::Relaxed);
                serde_json::Value::Null
            }
        };
        assert_eq!(value["title"], "One Piece");
        assert_eq!(provider_calls.load(Ordering::Relaxed), 0);

        sqlx::query("UPDATE app_cache SET updated_at = ? WHERE namespace = ? AND cache_key = ?")
            .bind(chrono::Utc::now().timestamp() - 120)
            .bind(namespace)
            .bind(key)
            .execute(get_global_pool().unwrap())
            .await
            .unwrap();

        assert!(
            cache_get_json(namespace, key, Some(Duration::from_secs(60)))
                .await
                .is_none()
        );
        provider_calls.fetch_add(1, Ordering::Relaxed);
        assert_eq!(provider_calls.load(Ordering::Relaxed), 1);
        assert!(
            cache_get_json_stale_within(namespace, key, Some(Duration::from_secs(180)))
                .await
                .is_some()
        );
        assert!(
            cache_get_json_stale_within(namespace, key, Some(Duration::from_secs(30)))
                .await
                .is_none()
        );

        let merged_key =
            crate::infra::external::metadata_cache::merged_anime_cache_key(21, "pt-BR");
        crate::infra::external::metadata_cache::set(
            &merged_key,
            &serde_json::json!({"title": "derived"}),
            Duration::from_secs(60),
        )
        .await;
        assert!(
            crate::infra::external::metadata_cache::get::<serde_json::Value>(
                &merged_key,
                Duration::from_secs(60)
            )
            .await
            .is_some()
        );
        crate::infra::external::metadata_cache::invalidate_merged(21, Some("pt-BR")).await;
        assert!(
            crate::infra::external::metadata_cache::get::<serde_json::Value>(
                &merged_key,
                Duration::from_secs(60)
            )
            .await
            .is_none()
        );

        let anilist_key = metadata::anilist_cache_key(42);
        let tmdb_key = metadata::tmdb_cache_key("tv", "4242", "pt-BR");
        let merged_key = metadata::merged_anime_cache_key(42, "pt-BR");
        let trending_key = metadata::response_cache_key(&["trending", "waluna_v8", "auto", "1"]);
        let calendar_key = metadata::response_cache_key(&["calendar", "v2", "SUMMER", "2026"]);

        metadata::set(
            &anilist_key,
            &serde_json::json!({"id": 42}),
            Duration::from_secs(60),
        )
        .await;
        metadata::set(
            &tmdb_key,
            &serde_json::json!({"title": "Localizado"}),
            Duration::from_secs(60),
        )
        .await;
        metadata::set(
            &merged_key,
            &serde_json::json!({"title": "Localizado"}),
            Duration::from_secs(60),
        )
        .await;
        cache_set_json(
            metadata::RESPONSE_NAMESPACE,
            &trending_key,
            &serde_json::json!({"ok": true}),
            Duration::from_secs(60),
        )
        .await
        .unwrap();
        cache_set_json(
            metadata::RESPONSE_NAMESPACE,
            &calendar_key,
            &serde_json::json!({"ok": true}),
            Duration::from_secs(60),
        )
        .await
        .unwrap();

        metadata::invalidate_tmdb_dependent().await.unwrap();

        assert!(
            metadata::get::<Value>(&anilist_key, Duration::from_secs(60))
                .await
                .is_some()
        );
        assert!(metadata::get::<Value>(&tmdb_key, Duration::from_secs(60))
            .await
            .is_none());
        assert!(metadata::get::<Value>(&merged_key, Duration::from_secs(60))
            .await
            .is_none());
        assert!(
            cache_get_json(metadata::RESPONSE_NAMESPACE, &trending_key, None)
                .await
                .is_none()
        );
        assert!(
            cache_get_json(metadata::RESPONSE_NAMESPACE, &calendar_key, None)
                .await
                .is_some()
        );
    }
}

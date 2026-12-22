use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{Row, SqlitePool};
use tracing::{debug, info, warn};

use super::backup::{self, AnilistFetchError, ImportMode};
use super::types::now_ms;

pub const MANUAL_COOLDOWN_SECS: i64 = 15 * 60;
pub const ALLOWED_INTERVAL_HOURS: &[i64] = &[6, 12, 24, 72];
pub const DEFAULT_INTERVAL_HOURS: i64 = 24;
const WORKER_POLL_SECS: u64 = 10 * 60;
const MAX_LOGS_PER_PROFILE: i64 = 10;

static ACTIVE_SYNC_LOCKS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

fn active_locks() -> &'static Mutex<HashSet<String>> {
    ACTIVE_SYNC_LOCKS.get_or_init(|| Mutex::new(HashSet::new()))
}

struct SyncProfileGuard {
    profile_id: String,
}

impl SyncProfileGuard {
    fn try_acquire(profile_id: &str) -> Option<Self> {
        let mut set = active_locks()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if set.contains(profile_id) {
            return None;
        }
        set.insert(profile_id.to_string());
        Some(Self {
            profile_id: profile_id.to_string(),
        })
    }
}

impl Drop for SyncProfileGuard {
    fn drop(&mut self) {
        let mut set = active_locks()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        set.remove(&self.profile_id);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AnilistSyncSummary {
    pub added: usize,
    pub updated: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnilistSyncLogEntry {
    pub id: i64,
    pub synced_at: i64,
    pub status: String,
    pub added: i64,
    pub updated: i64,
    pub total: i64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnilistSyncStatus {
    pub linked: bool,
    pub profile_id: String,
    pub anilist_username: Option<String>,
    pub anilist_user_id: Option<i64>,
    pub anilist_avatar_url: Option<String>,
    pub anilist_site_url: Option<String>,
    pub enabled: bool,
    pub interval_hours: i64,
    pub merge_mode: String,
    pub last_synced_at: Option<i64>,
    pub next_sync_at: Option<i64>,
    pub last_status: String,
    pub last_error: Option<String>,
    pub last_summary: Option<AnilistSyncSummary>,
    pub cooldown_remaining_secs: i64,
    pub logs: Vec<AnilistSyncLogEntry>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertAnilistSyncRequest {
    pub username: String,
    #[serde(default)]
    pub enabled: Option<bool>,
    #[serde(default)]
    pub interval_hours: Option<i64>,
    #[serde(default)]
    pub merge_mode: Option<String>,
    #[serde(default)]
    pub anilist_user_id: Option<i64>,
    #[serde(default)]
    pub anilist_avatar_url: Option<String>,
    #[serde(default)]
    pub anilist_site_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunAnilistSyncResponse {
    pub ran: bool,
    pub rate_limited: bool,
    pub cooldown_remaining_secs: i64,
    pub summary: Option<AnilistSyncSummary>,
    pub status: AnilistSyncStatus,
}

pub fn normalize_interval_hours(hours: Option<i64>) -> i64 {
    match hours {
        Some(h) if ALLOWED_INTERVAL_HOURS.contains(&h) => h,
        Some(h) if h < 6 => 6,
        Some(h) if h < 12 => 6,
        Some(h) if h < 24 => 12,
        Some(h) if h < 72 => 24,
        Some(_) => 72,
        None => DEFAULT_INTERVAL_HOURS,
    }
}

pub fn normalize_merge_mode(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("overwrite") => "overwrite",
        _ => "merge",
    }
}

pub fn compute_next_sync_at(now_ms_val: i64, enabled: bool, interval_hours: i64) -> Option<i64> {
    if !enabled {
        return None;
    }
    let hours = normalize_interval_hours(Some(interval_hours));
    Some(now_ms_val.saturating_add(hours * 3600 * 1000))
}

pub fn compute_cooldown_remaining_secs(now_ms_val: i64, last_synced_at: Option<i64>) -> i64 {
    let Some(last) = last_synced_at else {
        return 0;
    };
    let elapsed_secs = now_ms_val.saturating_sub(last) / 1000;
    (MANUAL_COOLDOWN_SECS - elapsed_secs).max(0)
}

pub fn compute_rate_limit_next_sync_at(now_ms_val: i64, retry_after_secs: u64) -> i64 {
    let backoff_secs = retry_after_secs.max(120) as i64;
    now_ms_val.saturating_add(backoff_secs * 1000)
}

async fn load_sync_logs(pool: &SqlitePool, profile_id: &str) -> Result<Vec<AnilistSyncLogEntry>> {
    let rows = sqlx::query(
        r#"
        SELECT id, synced_at, status, added, updated, total, error
        FROM profile_anilist_sync_logs
        WHERE profile_id = ?
        ORDER BY synced_at DESC, id DESC
        LIMIT ?
        "#,
    )
    .bind(profile_id)
    .bind(MAX_LOGS_PER_PROFILE)
    .fetch_all(pool)
    .await?;

    Ok(rows
        .into_iter()
        .map(|row| AnilistSyncLogEntry {
            id: row.get("id"),
            synced_at: row.get("synced_at"),
            status: row.get("status"),
            added: row.get("added"),
            updated: row.get("updated"),
            total: row.get("total"),
            error: row.get("error"),
        })
        .collect())
}

async fn append_sync_log(
    pool: &SqlitePool,
    profile_id: &str,
    synced_at: i64,
    status: &str,
    added: usize,
    updated: usize,
    total: usize,
    error: Option<&str>,
) -> Result<()> {
    sqlx::query(
        r#"
        INSERT INTO profile_anilist_sync_logs (profile_id, synced_at, status, added, updated, total, error)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        "#,
    )
    .bind(profile_id)
    .bind(synced_at)
    .bind(status)
    .bind(added as i64)
    .bind(updated as i64)
    .bind(total as i64)
    .bind(error)
    .execute(pool)
    .await?;

    sqlx::query(
        r#"
        DELETE FROM profile_anilist_sync_logs
        WHERE profile_id = ?
          AND id NOT IN (
              SELECT id FROM profile_anilist_sync_logs
              WHERE profile_id = ?
              ORDER BY synced_at DESC, id DESC
              LIMIT ?
          )
        "#,
    )
    .bind(profile_id)
    .bind(profile_id)
    .bind(MAX_LOGS_PER_PROFILE)
    .execute(pool)
    .await?;

    Ok(())
}

pub async fn get_sync_status(pool: &SqlitePool, profile_id: &str) -> Result<AnilistSyncStatus> {
    let row = sqlx::query(
        r#"
        SELECT profile_id, anilist_username, anilist_user_id, anilist_avatar_url, anilist_site_url,
               enabled, interval_hours, merge_mode, last_synced_at, next_sync_at,
               last_status, last_error, last_summary_json
        FROM profile_anilist_sync
        WHERE profile_id = ?
        "#,
    )
    .bind(profile_id)
    .fetch_optional(pool)
    .await?;

    let logs = load_sync_logs(pool, profile_id).await.unwrap_or_default();
    let Some(row) = row else {
        return Ok(AnilistSyncStatus {
            linked: false,
            profile_id: profile_id.to_string(),
            anilist_username: None,
            anilist_user_id: None,
            anilist_avatar_url: None,
            anilist_site_url: None,
            enabled: false,
            interval_hours: DEFAULT_INTERVAL_HOURS,
            merge_mode: "merge".to_string(),
            last_synced_at: None,
            next_sync_at: None,
            last_status: "idle".to_string(),
            last_error: None,
            last_summary: None,
            cooldown_remaining_secs: 0,
            logs,
        });
    };

    let last_synced_at: Option<i64> = row.get("last_synced_at");
    let last_status: String = row.get("last_status");
    let last_summary_json: Option<String> = row.get("last_summary_json");
    let last_summary = last_summary_json
        .as_deref()
        .and_then(|raw| serde_json::from_str::<AnilistSyncSummary>(raw).ok());
    let cooldown_remaining_secs = if last_status == "ok" {
        compute_cooldown_remaining_secs(now_ms(), last_synced_at)
    } else {
        0
    };

    Ok(AnilistSyncStatus {
        linked: true,
        profile_id: row.get("profile_id"),
        anilist_username: Some(row.get("anilist_username")),
        anilist_user_id: row.get("anilist_user_id"),
        anilist_avatar_url: row.get("anilist_avatar_url"),
        anilist_site_url: row.get("anilist_site_url"),
        enabled: row.get::<i64, _>("enabled") != 0,
        interval_hours: row.get("interval_hours"),
        merge_mode: row.get("merge_mode"),
        last_synced_at,
        next_sync_at: row.get("next_sync_at"),
        last_status,
        last_error: row.get("last_error"),
        last_summary,
        cooldown_remaining_secs,
        logs,
    })
}

pub async fn upsert_sync_config(
    pool: &SqlitePool,
    profile_id: &str,
    req: UpsertAnilistSyncRequest,
) -> Result<AnilistSyncStatus> {
    let trimmed_username = req.username.trim();
    if trimmed_username.is_empty() || trimmed_username.len() > 64 {
        return Err(anyhow!("Nome de usuário AniList inválido"));
    }

    let existing = get_sync_status(pool, profile_id).await?;
    let username_changed = existing
        .anilist_username
        .as_deref()
        .map(|u| !u.eq_ignore_ascii_case(trimmed_username))
        .unwrap_or(true);

    let (resolved_name, resolved_id, resolved_avatar, resolved_site_url) = if !username_changed
        && existing.anilist_avatar_url.is_some()
        && req.anilist_avatar_url.is_none()
    {
        (
            existing
                .anilist_username
                .unwrap_or_else(|| trimmed_username.to_string()),
            existing.anilist_user_id,
            existing.anilist_avatar_url,
            existing.anilist_site_url,
        )
    } else if req.anilist_avatar_url.is_some() || req.anilist_user_id.is_some() {
        let name = trimmed_username.to_string();
        (
            name.clone(),
            req.anilist_user_id,
            req.anilist_avatar_url,
            req.anilist_site_url
                .or_else(|| Some(format!("https://anilist.co/user/{name}"))),
        )
    } else {
        match backup::fetch_anilist_user_profile(trimmed_username).await {
            Ok(user) => (user.name, user.id, user.avatar_url, user.site_url),
            Err(AnilistFetchError::RateLimited { message, .. }) => return Err(anyhow!("{message}")),
            Err(AnilistFetchError::Other(err)) => return Err(err),
        }
    };

    let now = now_ms();
    let enabled = req.enabled.unwrap_or(if existing.linked {
        existing.enabled
    } else {
        true
    });
    let interval_hours = normalize_interval_hours(req.interval_hours.or(if existing.linked {
        Some(existing.interval_hours)
    } else {
        None
    }));
    let merge_mode = normalize_merge_mode(req.merge_mode.as_deref().or(if existing.linked {
        Some(existing.merge_mode.as_str())
    } else {
        None
    }));

    let next_sync_at = if !enabled {
        None
    } else if let Some(last_at) = existing.last_synced_at.filter(|_| !username_changed) {
        Some(last_at.saturating_add(interval_hours * 3600 * 1000))
    } else {
        compute_next_sync_at(now, true, interval_hours)
    };

    sqlx::query(
        r#"
        INSERT INTO profile_anilist_sync (
            profile_id, anilist_username, anilist_user_id, anilist_avatar_url, anilist_site_url,
            enabled, interval_hours, merge_mode, last_synced_at, next_sync_at,
            last_status, last_error, last_summary_json, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', NULL, NULL, ?)
        ON CONFLICT(profile_id) DO UPDATE SET
            anilist_username = excluded.anilist_username,
            anilist_user_id = excluded.anilist_user_id,
            anilist_avatar_url = excluded.anilist_avatar_url,
            anilist_site_url = excluded.anilist_site_url,
            enabled = excluded.enabled,
            interval_hours = excluded.interval_hours,
            merge_mode = excluded.merge_mode,
            next_sync_at = excluded.next_sync_at,
            updated_at = excluded.updated_at
        "#,
    )
    .bind(profile_id)
    .bind(&resolved_name)
    .bind(resolved_id)
    .bind(&resolved_avatar)
    .bind(&resolved_site_url)
    .bind(if enabled { 1_i64 } else { 0_i64 })
    .bind(interval_hours)
    .bind(merge_mode)
    .bind(if username_changed {
        None
    } else {
        existing.last_synced_at
    })
    .bind(next_sync_at)
    .bind(now)
    .execute(pool)
    .await?;

    let status = get_sync_status(pool, profile_id).await?;
    emit_sync_updated(&status);
    Ok(status)
}

pub async fn delete_sync_config(pool: &SqlitePool, profile_id: &str) -> Result<bool> {
    let res = sqlx::query("DELETE FROM profile_anilist_sync WHERE profile_id = ?")
        .bind(profile_id)
        .execute(pool)
        .await?;
    let status = get_sync_status(pool, profile_id).await?;
    emit_sync_updated(&status);
    Ok(res.rows_affected() > 0)
}

pub async fn run_sync_now(
    pool: &SqlitePool,
    profile_id: &str,
    from_scheduler: bool,
) -> Result<RunAnilistSyncResponse> {
    let current = get_sync_status(pool, profile_id).await?;
    let Some(username) = current.anilist_username.clone() else {
        return Err(anyhow!("Nenhuma conta AniList vinculada a este perfil"));
    };

    let now = now_ms();
    if !from_scheduler && current.last_status == "ok" {
        let remaining = compute_cooldown_remaining_secs(now, current.last_synced_at);
        if remaining > 0 {
            return Ok(RunAnilistSyncResponse {
                ran: false,
                rate_limited: false,
                cooldown_remaining_secs: remaining,
                summary: current.last_summary.clone(),
                status: current,
            });
        }
    }

    let Some(_guard) = SyncProfileGuard::try_acquire(profile_id) else {
        return Ok(RunAnilistSyncResponse {
            ran: false,
            rate_limited: false,
            cooldown_remaining_secs: 0,
            summary: current.last_summary.clone(),
            status: current,
        });
    };

    sqlx::query(
        "UPDATE profile_anilist_sync SET last_status = 'syncing', last_error = NULL, updated_at = ? WHERE profile_id = ?",
    )
    .bind(now)
    .bind(profile_id)
    .execute(pool)
    .await?;
    if let Ok(syncing_status) = get_sync_status(pool, profile_id).await {
        emit_sync_updated(&syncing_status);
    }

    let mode = if current.merge_mode == "overwrite" {
        ImportMode::Overwrite
    } else {
        ImportMode::Merge
    };

    match backup::fetch_anilist_user_list_for_sync(&username).await {
        Ok((user, bundle)) => {
            let finished_at = now_ms();
            match backup::apply_import_bundle(pool, profile_id, bundle, mode).await {
                Ok(report) => {
                    let summary = AnilistSyncSummary {
                        added: report.imported,
                        updated: report.updated,
                        total: report.total,
                    };
                    let summary_json = serde_json::to_string(&summary).ok();
                    let next_sync_at = compute_next_sync_at(
                        finished_at,
                        current.enabled,
                        current.interval_hours,
                    );

                    sqlx::query(
                        r#"
                        UPDATE profile_anilist_sync
                        SET anilist_username = ?,
                            anilist_user_id = COALESCE(?, anilist_user_id),
                            anilist_avatar_url = COALESCE(?, anilist_avatar_url),
                            anilist_site_url = COALESCE(?, anilist_site_url),
                            last_synced_at = ?,
                            next_sync_at = ?,
                            last_status = 'ok',
                            last_error = NULL,
                            last_summary_json = ?,
                            updated_at = ?
                        WHERE profile_id = ?
                        "#,
                    )
                    .bind(&user.name)
                    .bind(user.id)
                    .bind(&user.avatar_url)
                    .bind(&user.site_url)
                    .bind(finished_at)
                    .bind(next_sync_at)
                    .bind(&summary_json)
                    .bind(finished_at)
                    .bind(profile_id)
                    .execute(pool)
                    .await?;

                    let _ = append_sync_log(
                        pool,
                        profile_id,
                        finished_at,
                        "ok",
                        summary.added,
                        summary.updated,
                        summary.total,
                        None,
                    )
                    .await;

                    let status = get_sync_status(pool, profile_id).await?;
                    emit_sync_updated(&status);
                    Ok(RunAnilistSyncResponse {
                        ran: true,
                        rate_limited: false,
                        cooldown_remaining_secs: status.cooldown_remaining_secs,
                        summary: Some(summary),
                        status,
                    })
                }
                Err(err) => {
                    let msg = err.to_string();
                    let next_sync_at =
                        compute_next_sync_at(finished_at, current.enabled, current.interval_hours);
                    sqlx::query(
                        r#"
                        UPDATE profile_anilist_sync
                        SET last_status = 'error',
                            last_error = ?,
                            next_sync_at = ?,
                            updated_at = ?
                        WHERE profile_id = ?
                        "#,
                    )
                    .bind(&msg)
                    .bind(next_sync_at)
                    .bind(finished_at)
                    .bind(profile_id)
                    .execute(pool)
                    .await?;
                    let _ =
                        append_sync_log(pool, profile_id, finished_at, "error", 0, 0, 0, Some(&msg))
                            .await;
                    let status = get_sync_status(pool, profile_id).await?;
                    emit_sync_updated(&status);
                    Err(anyhow!("{msg}"))
                }
            }
        }
        Err(AnilistFetchError::RateLimited {
            retry_after_secs,
            message,
        }) => {
            let finished_at = now_ms();
            let backoff_next = compute_rate_limit_next_sync_at(finished_at, retry_after_secs);
            sqlx::query(
                r#"
                UPDATE profile_anilist_sync
                SET last_status = 'rate_limited',
                    last_error = ?,
                    next_sync_at = ?,
                    updated_at = ?
                WHERE profile_id = ?
                "#,
            )
            .bind(&message)
            .bind(backoff_next)
            .bind(finished_at)
            .bind(profile_id)
            .execute(pool)
            .await?;
            let _ = append_sync_log(
                pool,
                profile_id,
                finished_at,
                "rate_limited",
                0,
                0,
                0,
                Some(&message),
            )
            .await;

            let status = get_sync_status(pool, profile_id).await?;
            emit_sync_updated(&status);
            Ok(RunAnilistSyncResponse {
                ran: false,
                rate_limited: true,
                cooldown_remaining_secs: retry_after_secs as i64,
                summary: None,
                status,
            })
        }
        Err(AnilistFetchError::Other(err)) => {
            let finished_at = now_ms();
            let msg = err.to_string();
            let next_sync_at = if current.enabled {
                Some(finished_at.saturating_add(30 * 60 * 1000))
            } else {
                None
            };
            sqlx::query(
                r#"
                UPDATE profile_anilist_sync
                SET last_status = 'error',
                    last_error = ?,
                    next_sync_at = ?,
                    updated_at = ?
                WHERE profile_id = ?
                "#,
            )
            .bind(&msg)
            .bind(next_sync_at)
            .bind(finished_at)
            .bind(profile_id)
            .execute(pool)
            .await?;
            let _ =
                append_sync_log(pool, profile_id, finished_at, "error", 0, 0, 0, Some(&msg)).await;

            let status = get_sync_status(pool, profile_id).await?;
            emit_sync_updated(&status);
            Err(anyhow!("{msg}"))
        }
    }
}

fn emit_sync_updated(status: &AnilistSyncStatus) {
    crate::api::handlers::ws::socket_hub().emit(
        "anilist_sync_updated",
        Some(status.profile_id.clone()),
        json!({
            "profileId": status.profile_id,
            "sync": status,
        }),
    );
}

pub fn spawn_anilist_sync_worker(pool: SqlitePool) {
    tokio::spawn(async move {
        // Initial gentle delay so app startup stays snappy
        tokio::time::sleep(Duration::from_secs(90)).await;
        let mut ticker = tokio::time::interval(Duration::from_secs(WORKER_POLL_SECS));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

        loop {
            ticker.tick().await;
            let now = now_ms();
            let due_profiles = sqlx::query_scalar::<_, String>(
                r#"
                SELECT profile_id
                FROM profile_anilist_sync
                WHERE enabled = 1
                  AND next_sync_at IS NOT NULL
                  AND next_sync_at <= ?
                ORDER BY next_sync_at ASC
                "#,
            )
            .bind(now)
            .fetch_all(&pool)
            .await;

            let Ok(profile_ids) = due_profiles else {
                continue;
            };
            if profile_ids.is_empty() {
                continue;
            }

            for (idx, profile_id) in profile_ids.into_iter().enumerate() {
                if idx > 0 {
                    // Gentle spacing between profiles to stay well below AniList rate limits
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
                debug!(profile_id = %profile_id, "Running scheduled AniList sync");
                match run_sync_now(&pool, &profile_id, true).await {
                    Ok(res) if res.rate_limited => {
                        warn!(profile_id = %profile_id, "AniList scheduled sync hit rate limit; backing off");
                        break;
                    }
                    Ok(res) if res.ran => {
                        info!(profile_id = %profile_id, summary = ?res.summary, "AniList scheduled sync completed");
                    }
                    Ok(_) => {}
                    Err(err) => {
                        warn!(profile_id = %profile_id, error = %err, "AniList scheduled sync failed");
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    use super::*;

    async fn test_pool() -> SqlitePool {
        let options = SqliteConnectOptions::new()
            .filename(":memory:")
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/001_initial_schema.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/006_library_v2.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!(
            "../../../migrations/008_profiles_v2_and_anilist_sync.sql"
        ))
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1', 'Alice', 1, 1), ('p2', 'Bob', 1, 1)",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    #[test]
    fn computes_schedule_cooldown_and_rate_limit_backoff() {
        let now = 1_700_000_000_000_i64;
        assert_eq!(
            compute_next_sync_at(now, true, 24),
            Some(now + 24 * 3600 * 1000)
        );
        assert_eq!(compute_next_sync_at(now, false, 24), None);
        assert_eq!(normalize_interval_hours(Some(6)), 6);
        assert_eq!(normalize_interval_hours(Some(999)), 72);

        // Cooldown is 15 minutes
        assert_eq!(
            compute_cooldown_remaining_secs(now, Some(now - 5 * 60 * 1000)),
            10 * 60
        );
        assert_eq!(
            compute_cooldown_remaining_secs(now, Some(now - 20 * 60 * 1000)),
            0
        );

        // 429 Retry-After backoff respects minimum 120s
        assert_eq!(
            compute_rate_limit_next_sync_at(now, 30),
            now + 120 * 1000
        );
        assert_eq!(
            compute_rate_limit_next_sync_at(now, 300),
            now + 300 * 1000
        );
    }

    #[tokio::test]
    async fn sync_config_is_isolated_per_profile() {
        let pool = test_pool().await;

        let p1 = upsert_sync_config(
            &pool,
            "p1",
            UpsertAnilistSyncRequest {
                username: "alice_al".to_string(),
                enabled: Some(true),
                interval_hours: Some(12),
                merge_mode: Some("merge".to_string()),
                anilist_user_id: Some(101),
                anilist_avatar_url: Some("https://img/alice.png".to_string()),
                anilist_site_url: Some("https://anilist.co/user/alice_al".to_string()),
            },
        )
        .await
        .unwrap();

        assert!(p1.linked);
        assert_eq!(p1.anilist_username.as_deref(), Some("alice_al"));
        assert_eq!(p1.interval_hours, 12);
        assert!(p1.next_sync_at.is_some());

        let p2 = get_sync_status(&pool, "p2").await.unwrap();
        assert!(!p2.linked);
        assert!(p2.anilist_username.is_none());

        assert!(delete_sync_config(&pool, "p1").await.unwrap());
        let p1_after = get_sync_status(&pool, "p1").await.unwrap();
        assert!(!p1_after.linked);
    }
}

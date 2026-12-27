use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{Row, SqlitePool};
use tracing::{debug, info, warn};

use crate::config::AppConfig;
use crate::db::repositories::library as lib_repo;

use super::backup::{self, AnilistFetchError, ImportMode, ImportedEntry, ParsedImportBundle};
use super::types::now_ms;

pub const MANUAL_COOLDOWN_SECS: i64 = 0;
pub const ALLOWED_INTERVAL_MINUTES: &[i64] = &[15, 30, 60, 360];
pub const DEFAULT_INTERVAL_MINUTES: i64 = 60;
pub const ALLOWED_INTERVAL_HOURS: &[i64] = &[6, 12, 24, 72];
pub const DEFAULT_INTERVAL_HOURS: i64 = 1;
pub const OUTBOX_DEBOUNCE_MS: i64 = 0;
const WORKER_POLL_SECS: u64 = 60;
const OUTBOX_WORKER_POLL_SECS: u64 = 2;
const MAX_LOGS_PER_PROFILE: i64 = 10;

static OUTBOX_NOTIFY: OnceLock<tokio::sync::Notify> = OnceLock::new();

fn outbox_notify() -> &'static tokio::sync::Notify {
    OUTBOX_NOTIFY.get_or_init(tokio::sync::Notify::new)
}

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

// ============================================================================
// Public DTOs (access_token is NEVER included in any serialized struct)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncDirection {
    None,
    Pull,
    Push,
    Both,
}

impl SyncDirection {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Pull => "pull",
            Self::Push => "push",
            Self::Both => "both",
        }
    }

    pub fn parse(raw: Option<&str>) -> Self {
        match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("none") | Some("off") | Some("disabled") => Self::None,
            Some("push") => Self::Push,
            Some("both") | Some("bidirectional") => Self::Both,
            _ => Self::Pull,
        }
    }

    pub fn allows_pull(self) -> bool {
        matches!(self, Self::Pull | Self::Both)
    }

    pub fn allows_push(self) -> bool {
        matches!(self, Self::Push | Self::Both)
    }

    pub fn requires_auth(self) -> bool {
        matches!(self, Self::Push | Self::Both)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConflictPolicy {
    Ask,
    NewestWins,
    WalunaWins,
    AnilistWins,
    HighestProgress,
}

impl ConflictPolicy {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ask => "ask",
            Self::NewestWins => "newest_wins",
            Self::WalunaWins => "waluna_wins",
            Self::AnilistWins => "anilist_wins",
            Self::HighestProgress => "highest_progress",
        }
    }

    pub fn parse(raw: Option<&str>) -> Self {
        match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("newest_wins") => Self::NewestWins,
            Some("waluna_wins") => Self::WalunaWins,
            Some("anilist_wins") => Self::AnilistWins,
            Some("highest_progress") => Self::HighestProgress,
            _ => Self::Ask,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct AnilistSyncSummary {
    pub added: usize,
    pub updated: usize,
    pub total: usize,
    #[serde(default)]
    pub pulled: usize,
    #[serde(default)]
    pub pushed: usize,
    #[serde(default)]
    pub conflicts: usize,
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
    #[serde(default)]
    pub pulled: i64,
    #[serde(default)]
    pub pushed: i64,
    pub error: Option<String>,
}

pub const ANILIST_CLIENT_ID_SETTINGS_KEY: &str = "anilist_oauth_client_id";

pub async fn resolve_oauth_client_id(pool: &SqlitePool) -> Option<String> {
    if let Some(id) = AppConfig::active().anilist.resolved_client_id() {
        return Some(id);
    }
    sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = ?")
        .bind(ANILIST_CLIENT_ID_SETTINGS_KEY)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

pub async fn save_oauth_client_id(pool: &SqlitePool, client_id: &str) -> Result<Option<String>> {
    let trimmed = client_id.trim();
    if trimmed.is_empty() {
        sqlx::query("DELETE FROM settings WHERE key = ?")
            .bind(ANILIST_CLIENT_ID_SETTINGS_KEY)
            .execute(pool)
            .await?;
        return Ok(None);
    }
    if trimmed.len() > 32 || !trimmed.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(anyhow!("Client ID do AniList inválido"));
    }
    sqlx::query(
        r#"
        INSERT INTO settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        "#,
    )
    .bind(ANILIST_CLIENT_ID_SETTINGS_KEY)
    .bind(trimmed)
    .bind(now_ms())
    .execute(pool)
    .await?;
    Ok(Some(trimmed.to_string()))
}

pub fn oauth_callback_url() -> String {
    "https://anilist.co/api/v2/oauth/pin".to_string()
}

pub fn build_oauth_authorize_url(client_id: &str) -> String {
    format!("https://anilist.co/api/v2/oauth/authorize?client_id={client_id}&response_type=token")
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAnilistClientIdRequest {
    pub client_id: String,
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
    pub has_auth_token: bool,
    pub token_expires_at: Option<i64>,
    pub oauth_authorize_url: Option<String>,
    pub oauth_callback_url: String,
    pub sync_direction: String,
    pub conflict_policy: String,
    pub enabled: bool,
    pub interval_hours: i64,
    pub interval_minutes: i64,
    pub merge_mode: String,
    pub last_synced_at: Option<i64>,
    pub next_sync_at: Option<i64>,
    pub last_status: String,
    pub last_error: Option<String>,
    pub last_summary: Option<AnilistSyncSummary>,
    pub pending_push_count: i64,
    pub pending_conflict_count: i64,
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
    pub interval_minutes: Option<i64>,
    #[serde(default)]
    pub merge_mode: Option<String>,
    #[serde(default)]
    pub sync_direction: Option<String>,
    #[serde(default)]
    pub conflict_policy: Option<String>,
    #[serde(default)]
    pub anilist_user_id: Option<i64>,
    #[serde(default)]
    pub anilist_avatar_url: Option<String>,
    #[serde(default)]
    pub anilist_site_url: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectAnilistAuthRequest {
    pub access_token: String,
    #[serde(default)]
    pub token_expires_at: Option<i64>,
    #[serde(default)]
    pub sync_direction: Option<String>,
    #[serde(default)]
    pub conflict_policy: Option<String>,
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OutboxPayload {
    pub status: String,
    pub progress: i64,
    pub score: f64,
    #[serde(default)]
    pub rewatch_count: i64,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub started_at: Option<i64>,
    #[serde(default)]
    pub completed_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConflictSideSnapshot {
    pub status: String,
    pub progress: i64,
    pub score: f64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnilistConflictItem {
    pub id: i64,
    pub profile_id: String,
    pub anilist_id: i64,
    pub anime_title: String,
    pub cover_url: Option<String>,
    pub local: ConflictSideSnapshot,
    pub remote: ConflictSideSnapshot,
    pub diff_fields: Vec<String>,
    pub detected_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomConflictPayload {
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub progress: Option<i64>,
    #[serde(default)]
    pub score: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveConflictsRequest {
    pub conflict_ids: Vec<i64>,
    pub resolution: String,
    #[serde(default)]
    pub custom_payload: Option<CustomConflictPayload>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveConflictsResponse {
    pub resolved: usize,
    pub status: AnilistSyncStatus,
}

// Internal auth record (never serialized or logged)
#[derive(Debug, Clone)]
struct SyncAuthRow {
    anilist_username: String,
    anilist_user_id: Option<i64>,
    access_token: Option<String>,
    sync_direction: SyncDirection,
    last_status: String,
}

// ============================================================================
// Pure scheduling / normalization / conflict helpers
// ============================================================================

pub fn normalize_interval_minutes(minutes: Option<i64>, fallback_hours: Option<i64>) -> i64 {
    let raw = minutes.or_else(|| fallback_hours.map(|h| h * 60));
    match raw {
        Some(m) if ALLOWED_INTERVAL_MINUTES.contains(&m) => m,
        Some(m) if m <= 15 => 15,
        Some(m) if m <= 30 => 30,
        Some(m) if m <= 60 => 60,
        Some(_) => 360,
        None => DEFAULT_INTERVAL_MINUTES,
    }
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

pub fn compute_next_sync_at_minutes(
    now_ms_val: i64,
    enabled: bool,
    interval_minutes: i64,
) -> Option<i64> {
    if !enabled {
        return None;
    }
    let mins = normalize_interval_minutes(Some(interval_minutes), None);
    Some(now_ms_val.saturating_add(mins * 60 * 1000))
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

pub fn compute_outbox_backoff_ms(attempts: i64, retry_after_secs: Option<u64>) -> i64 {
    let exp_secs: u64 = 30_u64.saturating_mul(1_u64 << attempts.clamp(0, 6) as u32);
    let secs = retry_after_secs.unwrap_or(0).max(exp_secs).min(3600);
    (secs as i64).saturating_mul(1000)
}

fn scores_differ(a: f64, b: f64) -> bool {
    ((a * 10.0).round() as i64) != ((b * 10.0).round() as i64)
}

pub fn compute_diff_fields(
    local: &ConflictSideSnapshot,
    remote: &ConflictSideSnapshot,
) -> Vec<String> {
    let mut diffs = Vec::new();
    if local.status != remote.status {
        diffs.push("status".to_string());
    }
    if local.progress != remote.progress {
        diffs.push("progress".to_string());
    }
    if scores_differ(local.score, remote.score) {
        diffs.push("score".to_string());
    }
    diffs
}

#[derive(Debug, Clone, PartialEq)]
pub enum ReconcileDecision {
    NoChange,
    ApplyRemote(ConflictSideSnapshot),
    PushLocal(ConflictSideSnapshot),
    ApplyBoth(ConflictSideSnapshot),
    AskConflict(Vec<String>),
}

/// Pure reconciliation decision between a local Waluna entry and a remote AniList entry.
pub fn resolve_bidirectional_entry(
    policy: ConflictPolicy,
    local: &ConflictSideSnapshot,
    remote: &ConflictSideSnapshot,
    last_synced_at: Option<i64>,
) -> ReconcileDecision {
    let diffs = compute_diff_fields(local, remote);
    if diffs.is_empty() {
        return ReconcileDecision::NoChange;
    }

    // If we have a previous successful sync timestamp and ONLY one side changed since then,
    // fast-forward without raising a false conflict (unless policy forces one side).
    if let Some(last_sync) = last_synced_at {
        let local_changed = local.updated_at > last_sync;
        let remote_changed = remote.updated_at > last_sync;
        if policy == ConflictPolicy::Ask || policy == ConflictPolicy::NewestWins {
            if local_changed && !remote_changed {
                return ReconcileDecision::PushLocal(local.clone());
            }
            if remote_changed && !local_changed {
                return ReconcileDecision::ApplyRemote(remote.clone());
            }
        }
    }

    match policy {
        ConflictPolicy::Ask => ReconcileDecision::AskConflict(diffs),
        ConflictPolicy::WalunaWins => ReconcileDecision::PushLocal(local.clone()),
        ConflictPolicy::AnilistWins => ReconcileDecision::ApplyRemote(remote.clone()),
        ConflictPolicy::NewestWins => {
            if local.updated_at > remote.updated_at {
                ReconcileDecision::PushLocal(local.clone())
            } else if remote.updated_at > local.updated_at {
                ReconcileDecision::ApplyRemote(remote.clone())
            } else if local.progress >= remote.progress {
                ReconcileDecision::PushLocal(local.clone())
            } else {
                ReconcileDecision::ApplyRemote(remote.clone())
            }
        }
        ConflictPolicy::HighestProgress => {
            let progress = local.progress.max(remote.progress);
            let prefer_local = local.updated_at >= remote.updated_at;
            let merged = ConflictSideSnapshot {
                status: if prefer_local {
                    local.status.clone()
                } else {
                    remote.status.clone()
                },
                progress,
                score: if prefer_local {
                    local.score
                } else {
                    remote.score
                },
                updated_at: local.updated_at.max(remote.updated_at),
            };
            let matches_local = compute_diff_fields(&merged, local).is_empty();
            let matches_remote = compute_diff_fields(&merged, remote).is_empty();
            if matches_local && !matches_remote {
                ReconcileDecision::PushLocal(merged)
            } else if matches_remote && !matches_local {
                ReconcileDecision::ApplyRemote(merged)
            } else {
                ReconcileDecision::ApplyBoth(merged)
            }
        }
    }
}

// ============================================================================
// Database Queries (Logs, Status, Auth, Outbox, Conflicts)
// ============================================================================

async fn load_sync_logs(pool: &SqlitePool, profile_id: &str) -> Result<Vec<AnilistSyncLogEntry>> {
    let rows = sqlx::query(
        r#"
        SELECT id, synced_at, status, added, updated, total, pulled, pushed, error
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
            pulled: row.try_get("pulled").unwrap_or(0),
            pushed: row.try_get("pushed").unwrap_or(0),
            error: row.get("error"),
        })
        .collect())
}

#[allow(clippy::too_many_arguments)]
async fn append_sync_log(
    pool: &SqlitePool,
    profile_id: &str,
    synced_at: i64,
    status: &str,
    added: usize,
    updated: usize,
    total: usize,
    pulled: usize,
    pushed: usize,
    error: Option<&str>,
) -> Result<()> {
    sqlx::query(
        r#"
        INSERT INTO profile_anilist_sync_logs
            (profile_id, synced_at, status, added, updated, total, pulled, pushed, error)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        "#,
    )
    .bind(profile_id)
    .bind(synced_at)
    .bind(status)
    .bind(added as i64)
    .bind(updated as i64)
    .bind(total as i64)
    .bind(pulled as i64)
    .bind(pushed as i64)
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

async fn load_sync_auth_row(pool: &SqlitePool, profile_id: &str) -> Result<Option<SyncAuthRow>> {
    let row = sqlx::query(
        r#"
        SELECT anilist_username, anilist_user_id, access_token, sync_direction, last_status
        FROM profile_anilist_sync
        WHERE profile_id = ?
        "#,
    )
    .bind(profile_id)
    .fetch_optional(pool)
    .await?;

    Ok(row.map(|r| SyncAuthRow {
        anilist_username: r.get("anilist_username"),
        anilist_user_id: r.get("anilist_user_id"),
        access_token: r
            .get::<Option<String>, _>("access_token")
            .filter(|t| !t.trim().is_empty()),
        sync_direction: SyncDirection::parse(r.get::<Option<String>, _>("sync_direction").as_deref()),
        last_status: r.get("last_status"),
    }))
}

pub async fn get_sync_status(pool: &SqlitePool, profile_id: &str) -> Result<AnilistSyncStatus> {
    let row = sqlx::query(
        r#"
        SELECT profile_id, anilist_username, anilist_user_id, anilist_avatar_url, anilist_site_url,
               access_token IS NOT NULL AND LENGTH(TRIM(access_token)) > 0 AS has_auth_token,
               token_expires_at, sync_direction, conflict_policy,
               enabled, interval_hours, interval_minutes, merge_mode, last_synced_at, next_sync_at,
               last_status, last_error, last_summary_json
        FROM profile_anilist_sync
        WHERE profile_id = ?
        "#,
    )
    .bind(profile_id)
    .fetch_optional(pool)
    .await?;

    let logs = load_sync_logs(pool, profile_id).await.unwrap_or_default();
    let pending_push_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM profile_anilist_outbox WHERE profile_id = ?",
    )
    .bind(profile_id)
    .fetch_one(pool)
    .await
    .unwrap_or(0);
    let pending_conflict_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM profile_anilist_conflicts WHERE profile_id = ?",
    )
    .bind(profile_id)
    .fetch_one(pool)
    .await
    .unwrap_or(0);
    let oauth_authorize_url = resolve_oauth_client_id(pool)
        .await
        .map(|id| build_oauth_authorize_url(&id));
    let oauth_callback_url = oauth_callback_url();

    let Some(row) = row else {
        return Ok(AnilistSyncStatus {
            linked: false,
            profile_id: profile_id.to_string(),
            anilist_username: None,
            anilist_user_id: None,
            anilist_avatar_url: None,
            anilist_site_url: None,
            has_auth_token: false,
            token_expires_at: None,
            oauth_authorize_url,
            oauth_callback_url,
            sync_direction: SyncDirection::None.as_str().to_string(),
            conflict_policy: ConflictPolicy::Ask.as_str().to_string(),
            enabled: false,
            interval_hours: DEFAULT_INTERVAL_HOURS,
            interval_minutes: DEFAULT_INTERVAL_MINUTES,
            merge_mode: "merge".to_string(),
            last_synced_at: None,
            next_sync_at: None,
            last_status: "idle".to_string(),
            last_error: None,
            last_summary: None,
            pending_push_count,
            pending_conflict_count,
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
    let cooldown_remaining_secs = 0;
    let raw_hours: i64 = row.get("interval_hours");
    let raw_minutes: Option<i64> = row.get("interval_minutes");
    let interval_minutes = normalize_interval_minutes(raw_minutes, Some(raw_hours));

    Ok(AnilistSyncStatus {
        linked: true,
        profile_id: row.get("profile_id"),
        anilist_username: Some(row.get("anilist_username")),
        anilist_user_id: row.get("anilist_user_id"),
        anilist_avatar_url: row.get("anilist_avatar_url"),
        anilist_site_url: row.get("anilist_site_url"),
        has_auth_token: row.get::<i64, _>("has_auth_token") != 0,
        token_expires_at: row.get("token_expires_at"),
        oauth_authorize_url,
        oauth_callback_url,
        sync_direction: row.get("sync_direction"),
        conflict_policy: row.get("conflict_policy"),
        enabled: row.get::<i64, _>("enabled") != 0,
        interval_hours: raw_hours,
        interval_minutes,
        merge_mode: row.get("merge_mode"),
        last_synced_at,
        next_sync_at: row.get("next_sync_at"),
        last_status,
        last_error: row.get("last_error"),
        last_summary,
        pending_push_count,
        pending_conflict_count,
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
    let existing_auth = load_sync_auth_row(pool, profile_id).await?;
    let has_token = existing_auth
        .as_ref()
        .and_then(|a| a.access_token.as_ref())
        .is_some();

    let requested_direction = match req.sync_direction.as_deref() {
        Some(raw) => SyncDirection::parse(Some(raw)),
        None if existing.linked => SyncDirection::parse(Some(&existing.sync_direction)),
        None => {
            if req.enabled == Some(false) {
                SyncDirection::None
            } else {
                SyncDirection::Pull
            }
        }
    };

    if requested_direction.requires_auth() && !has_token {
        return Err(anyhow!(
            "Conecte sua conta AniList (OAuth) antes de ativar o modo de envio ou bidirecional"
        ));
    }

    let conflict_policy = match req.conflict_policy.as_deref() {
        Some(raw) => ConflictPolicy::parse(Some(raw)),
        None if existing.linked => ConflictPolicy::parse(Some(&existing.conflict_policy)),
        None => ConflictPolicy::Ask,
    };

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
            Err(AnilistFetchError::Unauthorized { message }) => return Err(anyhow!("{message}")),
            Err(AnilistFetchError::Other(err)) => return Err(err),
        }
    };

    let now = now_ms();
    let enabled = if requested_direction == SyncDirection::None {
        false
    } else {
        req.enabled.unwrap_or(if existing.linked {
            existing.enabled || requested_direction != SyncDirection::None
        } else {
            true
        })
    };
    let final_direction = if !enabled && req.sync_direction.is_none() {
        existing_auth
            .as_ref()
            .map(|a| a.sync_direction)
            .unwrap_or(requested_direction)
    } else {
        requested_direction
    };

    let interval_minutes = if req.interval_minutes.is_some() || req.interval_hours.is_some() {
        normalize_interval_minutes(req.interval_minutes, req.interval_hours)
    } else if existing.linked {
        existing.interval_minutes
    } else {
        DEFAULT_INTERVAL_MINUTES
    };
    let interval_hours = ((interval_minutes + 59) / 60).max(1);
    let merge_mode = normalize_merge_mode(req.merge_mode.as_deref().or(if existing.linked {
        Some(existing.merge_mode.as_str())
    } else {
        None
    }));

    let next_sync_at = if !enabled || final_direction == SyncDirection::None {
        None
    } else if let Some(last_at) = existing.last_synced_at.filter(|_| !username_changed) {
        Some(last_at.saturating_add(interval_minutes * 60 * 1000))
    } else {
        compute_next_sync_at_minutes(now, true, interval_minutes)
    };

    sqlx::query(
        r#"
        INSERT INTO profile_anilist_sync (
            profile_id, anilist_username, anilist_user_id, anilist_avatar_url, anilist_site_url,
            sync_direction, conflict_policy,
            enabled, interval_hours, interval_minutes, merge_mode, last_synced_at, next_sync_at,
            last_status, last_error, last_summary_json, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', NULL, NULL, ?)
        ON CONFLICT(profile_id) DO UPDATE SET
            anilist_username = excluded.anilist_username,
            anilist_user_id = excluded.anilist_user_id,
            anilist_avatar_url = excluded.anilist_avatar_url,
            anilist_site_url = excluded.anilist_site_url,
            sync_direction = excluded.sync_direction,
            conflict_policy = excluded.conflict_policy,
            enabled = excluded.enabled,
            interval_hours = excluded.interval_hours,
            interval_minutes = excluded.interval_minutes,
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
    .bind(final_direction.as_str())
    .bind(conflict_policy.as_str())
    .bind(if enabled { 1_i64 } else { 0_i64 })
    .bind(interval_hours)
    .bind(interval_minutes)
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

/// Connects OAuth token by validating against AniList `Viewer` GraphQL query.
pub async fn connect_anilist_auth(
    pool: &SqlitePool,
    profile_id: &str,
    req: ConnectAnilistAuthRequest,
) -> Result<AnilistSyncStatus> {
    let token = req.access_token.trim();
    if token.is_empty() {
        return Err(anyhow!("Informe um token OAuth válido do AniList"));
    }

    let viewer = backup::fetch_anilist_viewer(token)
        .await
        .map_err(|err| anyhow!("{err}"))?;

    save_validated_auth(
        pool,
        profile_id,
        token,
        req.token_expires_at,
        viewer,
        req.sync_direction.as_deref(),
        req.conflict_policy.as_deref(),
    )
    .await
}

async fn save_validated_auth(
    pool: &SqlitePool,
    profile_id: &str,
    access_token: &str,
    token_expires_at: Option<i64>,
    viewer: backup::AnilistUserSummary,
    requested_direction: Option<&str>,
    requested_policy: Option<&str>,
) -> Result<AnilistSyncStatus> {
    let existing = get_sync_status(pool, profile_id).await?;
    let now = now_ms();
    let direction = match requested_direction {
        Some(raw) => SyncDirection::parse(Some(raw)),
        None if existing.linked => {
            let prev = SyncDirection::parse(Some(&existing.sync_direction));
            if prev == SyncDirection::None {
                SyncDirection::Both
            } else {
                prev
            }
        }
        None => SyncDirection::Both,
    };
    let conflict_policy = match requested_policy {
        Some(raw) => ConflictPolicy::parse(Some(raw)),
        None if existing.linked => ConflictPolicy::parse(Some(&existing.conflict_policy)),
        None => ConflictPolicy::Ask,
    };
    let enabled = direction != SyncDirection::None;
    let interval_minutes = if existing.linked {
        existing.interval_minutes
    } else {
        DEFAULT_INTERVAL_MINUTES
    };
    let interval_hours = ((interval_minutes + 59) / 60).max(1);
    let merge_mode = if existing.linked {
        existing.merge_mode.clone()
    } else {
        "merge".to_string()
    };
    let next_sync_at = compute_next_sync_at_minutes(now, enabled, interval_minutes);

    sqlx::query(
        r#"
        INSERT INTO profile_anilist_sync (
            profile_id, anilist_username, anilist_user_id, anilist_avatar_url, anilist_site_url,
            access_token, token_expires_at, sync_direction, conflict_policy,
            enabled, interval_hours, interval_minutes, merge_mode, last_synced_at, next_sync_at,
            last_status, last_error, last_summary_json, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'idle', NULL, NULL, ?)
        ON CONFLICT(profile_id) DO UPDATE SET
            anilist_username = excluded.anilist_username,
            anilist_user_id = COALESCE(excluded.anilist_user_id, profile_anilist_sync.anilist_user_id),
            anilist_avatar_url = COALESCE(excluded.anilist_avatar_url, profile_anilist_sync.anilist_avatar_url),
            anilist_site_url = COALESCE(excluded.anilist_site_url, profile_anilist_sync.anilist_site_url),
            access_token = excluded.access_token,
            token_expires_at = excluded.token_expires_at,
            sync_direction = excluded.sync_direction,
            conflict_policy = excluded.conflict_policy,
            enabled = excluded.enabled,
            next_sync_at = excluded.next_sync_at,
            last_status = CASE WHEN profile_anilist_sync.last_status = 'auth_expired' THEN 'idle' ELSE profile_anilist_sync.last_status END,
            last_error = CASE WHEN profile_anilist_sync.last_status = 'auth_expired' THEN NULL ELSE profile_anilist_sync.last_error END,
            updated_at = excluded.updated_at
        "#,
    )
    .bind(profile_id)
    .bind(&viewer.name)
    .bind(viewer.id)
    .bind(&viewer.avatar_url)
    .bind(&viewer.site_url)
    .bind(access_token)
    .bind(token_expires_at)
    .bind(direction.as_str())
    .bind(conflict_policy.as_str())
    .bind(if enabled { 1_i64 } else { 0_i64 })
    .bind(interval_hours)
    .bind(interval_minutes)
    .bind(&merge_mode)
    .bind(next_sync_at)
    .bind(now)
    .execute(pool)
    .await?;

    let status = get_sync_status(pool, profile_id).await?;
    emit_sync_updated(&status);
    Ok(status)
}

/// Removes OAuth token without deleting local library.
/// Automatically falls back `push`/`both` to `pull` if username is linked.
pub async fn disconnect_anilist_auth(
    pool: &SqlitePool,
    profile_id: &str,
) -> Result<AnilistSyncStatus> {
    let now = now_ms();
    if let Some(auth) = load_sync_auth_row(pool, profile_id).await? {
        let fallback_direction = if auth.sync_direction.requires_auth() {
            if !auth.anilist_username.trim().is_empty() {
                SyncDirection::Pull
            } else {
                SyncDirection::None
            }
        } else {
            auth.sync_direction
        };

        sqlx::query(
            r#"
            UPDATE profile_anilist_sync
            SET access_token = NULL,
                token_expires_at = NULL,
                sync_direction = ?,
                last_status = CASE WHEN last_status = 'auth_expired' THEN 'idle' ELSE last_status END,
                last_error = CASE WHEN last_status = 'auth_expired' THEN NULL ELSE last_error END,
                updated_at = ?
            WHERE profile_id = ?
            "#,
        )
        .bind(fallback_direction.as_str())
        .bind(now)
        .bind(profile_id)
        .execute(pool)
        .await?;
    }

    sqlx::query("DELETE FROM profile_anilist_outbox WHERE profile_id = ?")
        .bind(profile_id)
        .execute(pool)
        .await?;

    let status = get_sync_status(pool, profile_id).await?;
    emit_sync_updated(&status);
    Ok(status)
}

pub async fn delete_sync_config(pool: &SqlitePool, profile_id: &str) -> Result<bool> {
    let _ = sqlx::query("DELETE FROM profile_anilist_outbox WHERE profile_id = ?")
        .bind(profile_id)
        .execute(pool)
        .await;
    let _ = sqlx::query("DELETE FROM profile_anilist_conflicts WHERE profile_id = ?")
        .bind(profile_id)
        .execute(pool)
        .await;
    let res = sqlx::query("DELETE FROM profile_anilist_sync WHERE profile_id = ?")
        .bind(profile_id)
        .execute(pool)
        .await?;
    let status = get_sync_status(pool, profile_id).await?;
    emit_sync_updated(&status);
    Ok(res.rows_affected() > 0)
}

// ============================================================================
// Outbox Queue (Local-first -> Debounced Background Push)
// ============================================================================

/// Enqueues a local library change into `profile_anilist_outbox` with coalesce/dedup
/// on `(profile_id, anilist_id)`. No-op unless direction is `push` or `both` with a valid token.
pub async fn enqueue_library_change(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_id: i64,
    action: &str,
    payload: Option<OutboxPayload>,
) -> Result<bool> {
    if anilist_id <= 0 {
        return Ok(false);
    }
    let Some(auth) = load_sync_auth_row(pool, profile_id).await? else {
        return Ok(false);
    };
    if !auth.sync_direction.allows_push()
        || auth.access_token.is_none()
        || auth.last_status == "auth_expired"
    {
        return Ok(false);
    }

    let normalized_action = if action == "delete" { "delete" } else { "upsert" };
    let payload_json = match payload {
        Some(p) => serde_json::to_string(&p).unwrap_or_else(|_| "{}".to_string()),
        None => "{}".to_string(),
    };
    let now = now_ms();
    let next_attempt_at = now.saturating_add(OUTBOX_DEBOUNCE_MS);

    sqlx::query(
        r#"
        INSERT INTO profile_anilist_outbox
            (profile_id, anilist_id, action, payload_json, attempts, next_attempt_at, last_error, updated_at)
        VALUES (?, ?, ?, ?, 0, ?, NULL, ?)
        ON CONFLICT(profile_id, anilist_id) DO UPDATE SET
            action = excluded.action,
            payload_json = excluded.payload_json,
            attempts = 0,
            next_attempt_at = excluded.next_attempt_at,
            last_error = NULL,
            updated_at = excluded.updated_at
        "#,
    )
    .bind(profile_id)
    .bind(anilist_id)
    .bind(normalized_action)
    .bind(&payload_json)
    .bind(next_attempt_at)
    .bind(now)
    .execute(pool)
    .await?;

    if let Ok(status) = get_sync_status(pool, profile_id).await {
        emit_sync_updated(&status);
    }
    // Wake the background outbox worker immediately so local saves push without waiting.
    outbox_notify().notify_one();
    Ok(true)
}

#[derive(Debug, Clone)]
struct OutboxRow {
    id: i64,
    anilist_id: i64,
    action: String,
    payload_json: String,
    attempts: i64,
}

#[derive(Debug, Clone, Default)]
pub struct OutboxFlushResult {
    pub pushed: usize,
    pub rate_limited: bool,
    pub retry_after_secs: u64,
    pub auth_expired: bool,
}

#[async_trait::async_trait]
pub trait AnilistPushTransport: Send + Sync {
    async fn upsert_entry(
        &self,
        access_token: &str,
        anilist_id: i64,
        payload: &OutboxPayload,
    ) -> std::result::Result<(), AnilistFetchError>;

    async fn delete_entry(
        &self,
        access_token: &str,
        user_id: i64,
        anilist_id: i64,
    ) -> std::result::Result<(), AnilistFetchError>;
}

struct LiveAnilistPushTransport;

#[async_trait::async_trait]
impl AnilistPushTransport for LiveAnilistPushTransport {
    async fn upsert_entry(
        &self,
        access_token: &str,
        anilist_id: i64,
        payload: &OutboxPayload,
    ) -> std::result::Result<(), AnilistFetchError> {
        backup::save_anilist_media_list_entry(
            access_token,
            anilist_id,
            &payload.status,
            payload.progress,
            payload.score,
            payload.rewatch_count,
            payload.notes.as_deref(),
            payload.started_at,
            payload.completed_at,
        )
        .await
    }

    async fn delete_entry(
        &self,
        access_token: &str,
        user_id: i64,
        anilist_id: i64,
    ) -> std::result::Result<(), AnilistFetchError> {
        backup::delete_anilist_media_list_entry(access_token, user_id, anilist_id).await
    }
}

pub async fn flush_outbox_for_profile(
    pool: &SqlitePool,
    profile_id: &str,
    force_now: bool,
) -> Result<OutboxFlushResult> {
    flush_outbox_with_transport(pool, profile_id, force_now, &LiveAnilistPushTransport).await
}

pub async fn flush_outbox_with_transport(
    pool: &SqlitePool,
    profile_id: &str,
    force_now: bool,
    transport: &dyn AnilistPushTransport,
) -> Result<OutboxFlushResult> {
    let Some(auth) = load_sync_auth_row(pool, profile_id).await? else {
        return Ok(OutboxFlushResult::default());
    };
    if !auth.sync_direction.allows_push() || auth.last_status == "auth_expired" {
        return Ok(OutboxFlushResult::default());
    }
    let Some(token) = auth.access_token.as_deref() else {
        return Ok(OutboxFlushResult::default());
    };

    let now = now_ms();
    let rows = if force_now {
        sqlx::query(
            r#"
            SELECT id, anilist_id, action, payload_json, attempts
            FROM profile_anilist_outbox
            WHERE profile_id = ?
            ORDER BY updated_at ASC, id ASC
            LIMIT 25
            "#,
        )
        .bind(profile_id)
        .fetch_all(pool)
        .await?
    } else {
        sqlx::query(
            r#"
            SELECT id, anilist_id, action, payload_json, attempts
            FROM profile_anilist_outbox
            WHERE profile_id = ? AND next_attempt_at <= ?
            ORDER BY next_attempt_at ASC, id ASC
            LIMIT 25
            "#,
        )
        .bind(profile_id)
        .bind(now)
        .fetch_all(pool)
        .await?
    };

    if rows.is_empty() {
        return Ok(OutboxFlushResult::default());
    }

    let items: Vec<OutboxRow> = rows
        .into_iter()
        .map(|r| OutboxRow {
            id: r.get("id"),
            anilist_id: r.get("anilist_id"),
            action: r.get("action"),
            payload_json: r.get("payload_json"),
            attempts: r.get("attempts"),
        })
        .collect();

    let mut result = OutboxFlushResult::default();
    for item in items {
        let send_res = if item.action == "delete" {
            if let Some(uid) = auth.anilist_user_id {
                transport.delete_entry(token, uid, item.anilist_id).await
            } else {
                Ok(())
            }
        } else {
            let payload: OutboxPayload =
                serde_json::from_str(&item.payload_json).unwrap_or(OutboxPayload {
                    status: "WATCHING".to_string(),
                    progress: 0,
                    score: 0.0,
                    rewatch_count: 0,
                    notes: None,
                    started_at: None,
                    completed_at: None,
                });
            transport
                .upsert_entry(token, item.anilist_id, &payload)
                .await
        };

        match send_res {
            Ok(()) => {
                sqlx::query("DELETE FROM profile_anilist_outbox WHERE id = ?")
                    .bind(item.id)
                    .execute(pool)
                    .await?;
                result.pushed += 1;
                info!(
                    profile_id = %profile_id,
                    anilist_id = item.anilist_id,
                    action = %item.action,
                    "AniList outbox item pushed"
                );
            }
            Err(AnilistFetchError::Unauthorized { message }) => {
                let ts = now_ms();
                sqlx::query(
                    r#"
                    UPDATE profile_anilist_sync
                    SET last_status = 'auth_expired',
                        last_error = ?,
                        updated_at = ?
                    WHERE profile_id = ?
                    "#,
                )
                .bind(&message)
                .bind(ts)
                .bind(profile_id)
                .execute(pool)
                .await?;
                result.auth_expired = true;
                break;
            }
            Err(AnilistFetchError::RateLimited {
                retry_after_secs,
                message,
            }) => {
                let ts = now_ms();
                let backoff_ms = compute_outbox_backoff_ms(item.attempts, Some(retry_after_secs));
                let next_at = ts.saturating_add(backoff_ms);
                sqlx::query(
                    r#"
                    UPDATE profile_anilist_outbox
                    SET attempts = attempts + 1,
                        next_attempt_at = ?,
                        last_error = ?,
                        updated_at = ?
                    WHERE id = ?
                    "#,
                )
                .bind(next_at)
                .bind(&message)
                .bind(ts)
                .bind(item.id)
                .execute(pool)
                .await?;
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
                .bind(next_at)
                .bind(ts)
                .bind(profile_id)
                .execute(pool)
                .await?;
                result.rate_limited = true;
                result.retry_after_secs = (backoff_ms / 1000) as u64;
                break;
            }
            Err(AnilistFetchError::Other(err)) => {
                let ts = now_ms();
                let msg = err.to_string();
                warn!(
                    profile_id = %profile_id,
                    anilist_id = item.anilist_id,
                    error = %msg,
                    "AniList outbox push failed; will retry"
                );
                let backoff_ms = compute_outbox_backoff_ms(item.attempts, None);
                sqlx::query(
                    r#"
                    UPDATE profile_anilist_outbox
                    SET attempts = attempts + 1,
                        next_attempt_at = ?,
                        last_error = ?,
                        updated_at = ?
                    WHERE id = ?
                    "#,
                )
                .bind(ts.saturating_add(backoff_ms))
                .bind(&msg)
                .bind(ts)
                .bind(item.id)
                .execute(pool)
                .await?;
                // Keep item in outbox for retry when back online
            }
        }
    }

    if result.pushed > 0 || result.rate_limited || result.auth_expired {
        if let Ok(status) = get_sync_status(pool, profile_id).await {
            emit_sync_updated(&status);
        }
    }
    Ok(result)
}

// ============================================================================
// Conflicts API (List & Resolve single/batch)
// ============================================================================

pub async fn list_conflicts(
    pool: &SqlitePool,
    profile_id: &str,
) -> Result<Vec<AnilistConflictItem>> {
    let rows = sqlx::query(
        r#"
        SELECT id, profile_id, anilist_id, anime_title, cover_url,
               local_json, remote_json, diff_fields_json, detected_at
        FROM profile_anilist_conflicts
        WHERE profile_id = ?
        ORDER BY detected_at DESC, id DESC
        "#,
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let local_raw: String = row.get("local_json");
        let remote_raw: String = row.get("remote_json");
        let diff_raw: String = row.get("diff_fields_json");
        let Ok(local) = serde_json::from_str::<ConflictSideSnapshot>(&local_raw) else {
            continue;
        };
        let Ok(remote) = serde_json::from_str::<ConflictSideSnapshot>(&remote_raw) else {
            continue;
        };
        let diff_fields = serde_json::from_str::<Vec<String>>(&diff_raw).unwrap_or_default();
        out.push(AnilistConflictItem {
            id: row.get("id"),
            profile_id: row.get("profile_id"),
            anilist_id: row.get("anilist_id"),
            anime_title: row.get("anime_title"),
            cover_url: row.get("cover_url"),
            local,
            remote,
            diff_fields,
            detected_at: row.get("detected_at"),
        });
    }
    Ok(out)
}

async fn upsert_conflict_row(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_id: i64,
    anime_title: &str,
    cover_url: Option<&str>,
    local: &ConflictSideSnapshot,
    remote: &ConflictSideSnapshot,
    diff_fields: &[String],
    detected_at: i64,
) -> Result<()> {
    let local_json = serde_json::to_string(local)?;
    let remote_json = serde_json::to_string(remote)?;
    let diff_json = serde_json::to_string(diff_fields)?;

    sqlx::query(
        r#"
        INSERT INTO profile_anilist_conflicts
            (profile_id, anilist_id, anime_title, cover_url, local_json, remote_json, diff_fields_json, detected_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(profile_id, anilist_id) DO UPDATE SET
            anime_title = excluded.anime_title,
            cover_url = COALESCE(excluded.cover_url, profile_anilist_conflicts.cover_url),
            local_json = excluded.local_json,
            remote_json = excluded.remote_json,
            diff_fields_json = excluded.diff_fields_json,
            detected_at = excluded.detected_at
        "#,
    )
    .bind(profile_id)
    .bind(anilist_id)
    .bind(anime_title)
    .bind(cover_url)
    .bind(&local_json)
    .bind(&remote_json)
    .bind(&diff_json)
    .bind(detected_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn resolve_conflicts(
    pool: &SqlitePool,
    profile_id: &str,
    req: ResolveConflictsRequest,
) -> Result<ResolveConflictsResponse> {
    if req.conflict_ids.is_empty() {
        let status = get_sync_status(pool, profile_id).await?;
        return Ok(ResolveConflictsResponse {
            resolved: 0,
            status,
        });
    }

    let resolution = req.resolution.trim().to_ascii_lowercase();
    if !matches!(
        resolution.as_str(),
        "keep_waluna" | "keep_anilist" | "merge_highest" | "custom"
    ) {
        return Err(anyhow!("Resolução inválida: {}", req.resolution));
    }

    let conflicts = list_conflicts(pool, profile_id).await?;
    let id_set: HashSet<i64> = req.conflict_ids.into_iter().collect();
    let targets: Vec<AnilistConflictItem> = conflicts
        .into_iter()
        .filter(|c| id_set.contains(&c.id))
        .collect();

    let now = now_ms();
    let mut resolved = 0usize;

    for conflict in targets {
        match resolution.as_str() {
            "keep_waluna" => {
                let existing = lib_repo::get_item(pool, profile_id, conflict.anilist_id).await?;
                let payload = OutboxPayload {
                    status: existing
                        .as_ref()
                        .map(|e| e.status.clone())
                        .unwrap_or_else(|| conflict.local.status.clone()),
                    progress: existing
                        .as_ref()
                        .map(|e| e.progress)
                        .unwrap_or(conflict.local.progress),
                    score: existing
                        .as_ref()
                        .map(|e| e.score)
                        .unwrap_or(conflict.local.score),
                    rewatch_count: existing.as_ref().map(|e| e.rewatch_count).unwrap_or(0),
                    notes: existing.as_ref().and_then(|e| e.notes.clone()),
                    started_at: existing.as_ref().and_then(|e| e.started_at),
                    completed_at: existing.as_ref().and_then(|e| e.completed_at),
                };
                let _ = enqueue_library_change(
                    pool,
                    profile_id,
                    conflict.anilist_id,
                    "upsert",
                    Some(payload),
                )
                .await?;
            }
            "keep_anilist" => {
                apply_snapshot_to_local(
                    pool,
                    profile_id,
                    conflict.anilist_id,
                    &conflict.remote,
                    now,
                )
                .await?;
                // Drop any queued push for this item so remote wins cleanly
                let _ = sqlx::query(
                    "DELETE FROM profile_anilist_outbox WHERE profile_id = ? AND anilist_id = ?",
                )
                .bind(profile_id)
                .bind(conflict.anilist_id)
                .execute(pool)
                .await;
            }
            "merge_highest" => {
                let prefer_local = conflict.local.updated_at >= conflict.remote.updated_at;
                let merged = ConflictSideSnapshot {
                    status: if prefer_local {
                        conflict.local.status.clone()
                    } else {
                        conflict.remote.status.clone()
                    },
                    progress: conflict.local.progress.max(conflict.remote.progress),
                    score: if prefer_local {
                        conflict.local.score
                    } else {
                        conflict.remote.score
                    },
                    updated_at: now,
                };
                apply_snapshot_to_local(pool, profile_id, conflict.anilist_id, &merged, now)
                    .await?;
                let existing = lib_repo::get_item(pool, profile_id, conflict.anilist_id).await?;
                let _ = enqueue_library_change(
                    pool,
                    profile_id,
                    conflict.anilist_id,
                    "upsert",
                    Some(OutboxPayload {
                        status: merged.status,
                        progress: merged.progress,
                        score: merged.score,
                        rewatch_count: existing.as_ref().map(|e| e.rewatch_count).unwrap_or(0),
                        notes: existing.as_ref().and_then(|e| e.notes.clone()),
                        started_at: existing.as_ref().and_then(|e| e.started_at),
                        completed_at: existing.as_ref().and_then(|e| e.completed_at),
                    }),
                )
                .await?;
            }
            "custom" => {
                let custom = req.custom_payload.as_ref();
                let next = ConflictSideSnapshot {
                    status: custom
                        .and_then(|c| c.status.clone())
                        .unwrap_or_else(|| conflict.local.status.clone()),
                    progress: custom
                        .and_then(|c| c.progress)
                        .unwrap_or(conflict.local.progress)
                        .max(0),
                    score: custom
                        .and_then(|c| c.score)
                        .unwrap_or(conflict.local.score)
                        .clamp(0.0, 10.0),
                    updated_at: now,
                };
                apply_snapshot_to_local(pool, profile_id, conflict.anilist_id, &next, now).await?;
                let existing = lib_repo::get_item(pool, profile_id, conflict.anilist_id).await?;
                let _ = enqueue_library_change(
                    pool,
                    profile_id,
                    conflict.anilist_id,
                    "upsert",
                    Some(OutboxPayload {
                        status: next.status,
                        progress: next.progress,
                        score: next.score,
                        rewatch_count: existing.as_ref().map(|e| e.rewatch_count).unwrap_or(0),
                        notes: existing.as_ref().and_then(|e| e.notes.clone()),
                        started_at: existing.as_ref().and_then(|e| e.started_at),
                        completed_at: existing.as_ref().and_then(|e| e.completed_at),
                    }),
                )
                .await?;
            }
            _ => {}
        }

        sqlx::query("DELETE FROM profile_anilist_conflicts WHERE id = ? AND profile_id = ?")
            .bind(conflict.id)
            .bind(profile_id)
            .execute(pool)
            .await?;
        resolved += 1;
    }

    let status = get_sync_status(pool, profile_id).await?;
    emit_sync_updated(&status);
    Ok(ResolveConflictsResponse { resolved, status })
}

async fn apply_snapshot_to_local(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_id: i64,
    snapshot: &ConflictSideSnapshot,
    now: i64,
) -> Result<()> {
    apply_snapshot_and_details_to_local(pool, profile_id, anilist_id, snapshot, None, None, None, false, now).await
}

#[allow(clippy::too_many_arguments)]
async fn apply_snapshot_and_details_to_local(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_id: i64,
    snapshot: &ConflictSideSnapshot,
    notes: Option<&str>,
    started_at: Option<i64>,
    completed_at: Option<i64>,
    apply_details: bool,
    now: i64,
) -> Result<()> {
    let Some(mut row) = lib_repo::get_item(pool, profile_id, anilist_id).await? else {
        return Ok(());
    };
    let prev_progress = row.progress;
    row.status = snapshot.status.clone();
    row.progress = snapshot.progress.max(0);
    row.current_episode = row.current_episode.max(row.progress);
    row.score = ((snapshot.score.clamp(0.0, 10.0) * 10.0).round()) / 10.0;
    if apply_details {
        row.notes = notes
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        row.started_at = started_at;
        row.completed_at = completed_at;
    }
    if row.status == "COMPLETED" && row.completed_at.is_none() {
        row.completed_at = Some(now);
    }
    row.updated_at = now;
    let mut tx = pool.begin().await?;
    let saved = lib_repo::save_entry_tx(&mut tx, &row).await?;
    if saved.progress > prev_progress {
        let _ = super::manager::record_progress_delta_history_tx(
            &mut tx,
            profile_id,
            saved.id,
            prev_progress,
            saved.progress,
            saved.duration_ms,
            now,
        )
        .await;
    }
    tx.commit().await?;
    Ok(())
}

fn normalized_note(note: Option<&str>) -> Option<&str> {
    note.map(str::trim).filter(|s| !s.is_empty())
}

fn details_differ(local: &lib_repo::LibraryEntryRow, remote: &ImportedEntry) -> bool {
    normalized_note(local.notes.as_deref()) != normalized_note(remote.notes.as_deref())
        || backup::epoch_ms_to_ymd(local.started_at) != backup::epoch_ms_to_ymd(remote.started_at)
        || backup::epoch_ms_to_ymd(local.completed_at)
            != backup::epoch_ms_to_ymd(remote.completed_at)
}

// ============================================================================
// Bidirectional Reconciliation Engine (Pull / Push / Both)
// ============================================================================

/// Applies bidirectional reconciliation for `both` mode using a fetched remote list.
/// Separated from HTTP fetching so it is directly unit-testable across all 5 policies.
pub async fn reconcile_bidirectional_bundle(
    pool: &SqlitePool,
    profile_id: &str,
    remote_entries: Vec<ImportedEntry>,
    policy: ConflictPolicy,
    last_synced_at: Option<i64>,
) -> Result<AnilistSyncSummary> {
    let now = now_ms();
    let local_rows = lib_repo::get_by_profile(pool, profile_id).await?;
    let mut local_by_aid: HashMap<i64, lib_repo::LibraryEntryRow> = HashMap::new();
    for row in local_rows {
        if let Some(aid) = row.anilist_id.filter(|&v| v > 0) {
            local_by_aid.insert(aid, row);
        }
    }

    let pending_deletes: HashSet<i64> = sqlx::query_scalar(
        "SELECT anilist_id FROM profile_anilist_outbox WHERE profile_id = ? AND action = 'delete'",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default()
    .into_iter()
    .collect();

    let mut seen_remote: HashSet<i64> = HashSet::new();
    let mut added = 0usize;
    let mut updated = 0usize;
    let mut pulled = 0usize;
    let mut queued_pushes = 0usize;
    let mut conflicts_detected = 0usize;
    let total = remote_entries.len();

    for remote in remote_entries {
        let Some(aid) = remote.anilist_id.filter(|&v| v > 0) else {
            continue;
        };
        seen_remote.insert(aid);

        // If user explicitly deleted locally and delete is queued in outbox, don't re-pull it
        if pending_deletes.contains(&aid) {
            continue;
        }

        let remote_snap = ConflictSideSnapshot {
            status: remote.status.clone(),
            progress: remote.progress,
            score: remote.score,
            updated_at: remote.updated_at,
        };

        if let Some(local) = local_by_aid.get(&aid) {
            let local_snap = ConflictSideSnapshot {
                status: local.status.clone(),
                progress: local.progress,
                score: local.score,
                updated_at: local.updated_at,
            };

            match resolve_bidirectional_entry(policy, &local_snap, &remote_snap, last_synced_at) {
                ReconcileDecision::NoChange => {
                    // Clear stale conflict if they now match
                    let _ = sqlx::query(
                        "DELETE FROM profile_anilist_conflicts WHERE profile_id = ? AND anilist_id = ?",
                    )
                    .bind(profile_id)
                    .bind(aid)
                    .execute(pool)
                    .await;

                    // Still synchronize notes, start date, and finish date when they diverge
                    if details_differ(local, &remote) {
                        let prefer_local = match policy {
                            ConflictPolicy::WalunaWins => true,
                            ConflictPolicy::AnilistWins => false,
                            _ => {
                                let local_changed =
                                    last_synced_at.map(|ts| local.updated_at > ts).unwrap_or(false);
                                let remote_changed =
                                    last_synced_at.map(|ts| remote.updated_at > ts).unwrap_or(false);
                                if local_changed && !remote_changed {
                                    true
                                } else if remote_changed && !local_changed {
                                    false
                                } else {
                                    local.updated_at >= remote.updated_at
                                        && (normalized_note(local.notes.as_deref()).is_some()
                                            || local.started_at.is_some()
                                            || local.completed_at.is_some())
                                }
                            }
                        };

                        if prefer_local {
                            let enqueued = enqueue_library_change(
                                pool,
                                profile_id,
                                aid,
                                "upsert",
                                Some(OutboxPayload {
                                    status: local.status.clone(),
                                    progress: local.progress,
                                    score: local.score,
                                    rewatch_count: local.rewatch_count,
                                    notes: local.notes.clone(),
                                    started_at: local.started_at,
                                    completed_at: local.completed_at,
                                }),
                            )
                            .await?;
                            if enqueued {
                                queued_pushes += 1;
                            }
                        } else {
                            apply_snapshot_and_details_to_local(
                                pool,
                                profile_id,
                                aid,
                                &local_snap,
                                remote.notes.as_deref(),
                                remote.started_at.or(local.started_at),
                                remote.completed_at.or(local.completed_at),
                                true,
                                now,
                            )
                            .await?;
                            updated += 1;
                            pulled += 1;
                        }
                    }
                }
                ReconcileDecision::ApplyRemote(snap) => {
                    apply_snapshot_and_details_to_local(
                        pool,
                        profile_id,
                        aid,
                        &snap,
                        remote.notes.as_deref().or(local.notes.as_deref()),
                        remote.started_at.or(local.started_at),
                        remote.completed_at.or(local.completed_at),
                        true,
                        now,
                    )
                    .await?;
                    let _ = sqlx::query(
                        "DELETE FROM profile_anilist_conflicts WHERE profile_id = ? AND anilist_id = ?",
                    )
                    .bind(profile_id)
                    .bind(aid)
                    .execute(pool)
                    .await;
                    updated += 1;
                    pulled += 1;
                }
                ReconcileDecision::PushLocal(snap) => {
                    let enqueued = enqueue_library_change(
                        pool,
                        profile_id,
                        aid,
                        "upsert",
                        Some(OutboxPayload {
                            status: snap.status,
                            progress: snap.progress,
                            score: snap.score,
                            rewatch_count: local.rewatch_count,
                            notes: local.notes.clone(),
                            started_at: local.started_at,
                            completed_at: local.completed_at,
                        }),
                    )
                    .await?;
                    if enqueued {
                        queued_pushes += 1;
                    }
                    let _ = sqlx::query(
                        "DELETE FROM profile_anilist_conflicts WHERE profile_id = ? AND anilist_id = ?",
                    )
                    .bind(profile_id)
                    .bind(aid)
                    .execute(pool)
                    .await;
                }
                ReconcileDecision::ApplyBoth(snap) => {
                    let merged_notes = local.notes.clone().or(remote.notes.clone());
                    let merged_started = local.started_at.or(remote.started_at);
                    let merged_completed = local.completed_at.or(remote.completed_at);
                    apply_snapshot_and_details_to_local(
                        pool,
                        profile_id,
                        aid,
                        &snap,
                        merged_notes.as_deref(),
                        merged_started,
                        merged_completed,
                        true,
                        now,
                    )
                    .await?;
                    updated += 1;
                    pulled += 1;
                    let enqueued = enqueue_library_change(
                        pool,
                        profile_id,
                        aid,
                        "upsert",
                        Some(OutboxPayload {
                            status: snap.status,
                            progress: snap.progress,
                            score: snap.score,
                            rewatch_count: local.rewatch_count,
                            notes: merged_notes,
                            started_at: merged_started,
                            completed_at: merged_completed,
                        }),
                    )
                    .await?;
                    if enqueued {
                        queued_pushes += 1;
                    }
                    let _ = sqlx::query(
                        "DELETE FROM profile_anilist_conflicts WHERE profile_id = ? AND anilist_id = ?",
                    )
                    .bind(profile_id)
                    .bind(aid)
                    .execute(pool)
                    .await;
                }
                ReconcileDecision::AskConflict(diff_fields) => {
                    upsert_conflict_row(
                        pool,
                        profile_id,
                        aid,
                        &local.title,
                        local.cover_url.as_deref().or(remote.cover_url.as_deref()),
                        &local_snap,
                        &remote_snap,
                        &diff_fields,
                        now,
                    )
                    .await?;
                    conflicts_detected += 1;
                }
            }
        } else {
            // Only exists on AniList -> pull safely into local library
            let bundle = ParsedImportBundle {
                source_label: "anilist:sync".to_string(),
                entries: vec![remote],
                history: Vec::new(),
            };
            let rep = backup::apply_import_bundle(pool, profile_id, bundle, ImportMode::Merge).await?;
            added += rep.imported;
            updated += rep.updated;
            pulled += rep.imported + rep.updated;
        }
    }

    // Local-only entries (have anilist_id, not present on remote yet):
    // Only enqueue if they have been added/updated locally (never push brand-new empty Continue Watching
    // before scrobble: require progress > 0 or status != WATCHING or explicit non-zero score).
    for (aid, local) in local_by_aid {
        if seen_remote.contains(&aid) {
            continue;
        }
        let is_unscrobbled_continue =
            local.status == "WATCHING" && local.progress == 0 && local.score <= 0.0;
        if is_unscrobbled_continue {
            continue;
        }
        let changed_since_last = last_synced_at.map(|ts| local.updated_at > ts).unwrap_or(true);
        if changed_since_last {
            let enqueued = enqueue_library_change(
                pool,
                profile_id,
                aid,
                "upsert",
                Some(OutboxPayload {
                    status: local.status,
                    progress: local.progress,
                    score: local.score,
                    rewatch_count: local.rewatch_count,
                    notes: local.notes,
                    started_at: local.started_at,
                    completed_at: local.completed_at,
                }),
            )
            .await?;
            if enqueued {
                queued_pushes += 1;
            }
        }
    }

    Ok(AnilistSyncSummary {
        added,
        updated,
        total,
        pulled,
        pushed: queued_pushes,
        conflicts: conflicts_detected,
    })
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

    let direction = SyncDirection::parse(Some(&current.sync_direction));
    if direction == SyncDirection::None {
        return Err(anyhow!(
            "Sincronização desligada. Escolha uma direção para sincronizar."
        ));
    }
    if direction.requires_auth() && !current.has_auth_token {
        return Err(anyhow!(
            "Conecte sua conta AniList (OAuth) para sincronizar neste modo"
        ));
    }

    let now = now_ms();
    // Manual sync runs immediately (still protected by per-profile SyncProfileGuard & HTTP 429 backoff).
    let _ = from_scheduler;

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

    // ---- PUSH-ONLY MODE: never reads/overwrites local library with AniList ----
    if direction == SyncDirection::Push {
        let flush = flush_outbox_for_profile(pool, profile_id, true).await?;
        let finished_at = now_ms();
        if flush.auth_expired {
            let status = get_sync_status(pool, profile_id).await?;
            let _ = append_sync_log(
                pool,
                profile_id,
                finished_at,
                "auth_expired",
                0,
                0,
                0,
                0,
                flush.pushed,
                status.last_error.as_deref(),
            )
            .await;
            return Ok(RunAnilistSyncResponse {
                ran: false,
                rate_limited: false,
                cooldown_remaining_secs: 0,
                summary: None,
                status,
            });
        }
        if flush.rate_limited {
            let status = get_sync_status(pool, profile_id).await?;
            let _ = append_sync_log(
                pool,
                profile_id,
                finished_at,
                "rate_limited",
                0,
                0,
                0,
                0,
                flush.pushed,
                status.last_error.as_deref(),
            )
            .await;
            return Ok(RunAnilistSyncResponse {
                ran: false,
                rate_limited: true,
                cooldown_remaining_secs: flush.retry_after_secs as i64,
                summary: None,
                status,
            });
        }

        let summary = AnilistSyncSummary {
            added: 0,
            updated: 0,
            total: flush.pushed,
            pulled: 0,
            pushed: flush.pushed,
            conflicts: 0,
        };
        let summary_json = serde_json::to_string(&summary).ok();
        let next_sync_at =
            compute_next_sync_at_minutes(finished_at, current.enabled, current.interval_minutes);
        sqlx::query(
            r#"
            UPDATE profile_anilist_sync
            SET last_synced_at = ?,
                next_sync_at = ?,
                last_status = 'ok',
                last_error = NULL,
                last_summary_json = ?,
                updated_at = ?
            WHERE profile_id = ?
            "#,
        )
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
            0,
            0,
            flush.pushed,
            0,
            flush.pushed,
            None,
        )
        .await;
        let status = get_sync_status(pool, profile_id).await?;
        emit_sync_updated(&status);
        return Ok(RunAnilistSyncResponse {
            ran: true,
            rate_limited: false,
            cooldown_remaining_secs: 0,
            summary: Some(summary),
            status,
        });
    }

    // ---- PULL OR BOTH MODE ----
    let mode = if current.merge_mode == "overwrite" && direction == SyncDirection::Pull {
        ImportMode::Overwrite
    } else {
        ImportMode::Merge
    };
    let conflict_policy = ConflictPolicy::parse(Some(&current.conflict_policy));

    match backup::fetch_anilist_user_list_for_sync(&username).await {
        Ok((user, bundle)) => {
            let finished_at = now_ms();
            let outcome: Result<AnilistSyncSummary> = if direction == SyncDirection::Both {
                match reconcile_bidirectional_bundle(
                    pool,
                    profile_id,
                    bundle.entries,
                    conflict_policy,
                    current.last_synced_at,
                )
                .await
                {
                    Ok(mut summary) => {
                        let flush = flush_outbox_for_profile(pool, profile_id, true).await?;
                        summary.pushed = flush.pushed;
                        if flush.auth_expired {
                            let status = get_sync_status(pool, profile_id).await?;
                            return Ok(RunAnilistSyncResponse {
                                ran: false,
                                rate_limited: false,
                                cooldown_remaining_secs: 0,
                                summary: Some(summary),
                                status,
                            });
                        }
                        if flush.rate_limited {
                            let status = get_sync_status(pool, profile_id).await?;
                            return Ok(RunAnilistSyncResponse {
                                ran: false,
                                rate_limited: true,
                                cooldown_remaining_secs: flush.retry_after_secs as i64,
                                summary: Some(summary),
                                status,
                            });
                        }
                        Ok(summary)
                    }
                    Err(e) => Err(e),
                }
            } else {
                backup::apply_import_bundle(pool, profile_id, bundle, mode).await.map(|report| {
                    AnilistSyncSummary {
                        added: report.imported,
                        updated: report.updated,
                        total: report.total,
                        pulled: report.imported + report.updated,
                        pushed: 0,
                        conflicts: 0,
                    }
                })
            };

            match outcome {
                Ok(summary) => {
                    let summary_json = serde_json::to_string(&summary).ok();
                    let next_sync_at =
                        compute_next_sync_at_minutes(finished_at, current.enabled, current.interval_minutes);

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
                        summary.pulled,
                        summary.pushed,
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
                        compute_next_sync_at_minutes(finished_at, current.enabled, current.interval_minutes);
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
                    let _ = append_sync_log(
                        pool,
                        profile_id,
                        finished_at,
                        "error",
                        0,
                        0,
                        0,
                        0,
                        0,
                        Some(&msg),
                    )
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
        Err(AnilistFetchError::Unauthorized { message }) => {
            let finished_at = now_ms();
            sqlx::query(
                r#"
                UPDATE profile_anilist_sync
                SET last_status = 'auth_expired',
                    last_error = ?,
                    updated_at = ?
                WHERE profile_id = ?
                "#,
            )
            .bind(&message)
            .bind(finished_at)
            .bind(profile_id)
            .execute(pool)
            .await?;
            let _ = append_sync_log(
                pool,
                profile_id,
                finished_at,
                "auth_expired",
                0,
                0,
                0,
                0,
                0,
                Some(&message),
            )
            .await;
            let status = get_sync_status(pool, profile_id).await?;
            emit_sync_updated(&status);
            Err(anyhow!("{message}"))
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
            let _ = append_sync_log(
                pool,
                profile_id,
                finished_at,
                "error",
                0,
                0,
                0,
                0,
                0,
                Some(&msg),
            )
            .await;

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
    // 1. Periodic full pull / bidirectional worker
    let periodic_pool = pool.clone();
    tokio::spawn(async move {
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
                  AND sync_direction != 'none'
                  AND next_sync_at IS NOT NULL
                  AND next_sync_at <= ?
                ORDER BY next_sync_at ASC
                "#,
            )
            .bind(now)
            .fetch_all(&periodic_pool)
            .await;

            let Ok(profile_ids) = due_profiles else {
                continue;
            };
            if profile_ids.is_empty() {
                continue;
            }

            for (idx, profile_id) in profile_ids.into_iter().enumerate() {
                if idx > 0 {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
                debug!(profile_id = %profile_id, "Running scheduled AniList sync");
                match run_sync_now(&periodic_pool, &profile_id, true).await {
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

    // 2. Immediate event-driven outbox push worker (wakes via Notify on save, 2s fallback poll)
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(2)).await;
        let mut ticker = tokio::time::interval(Duration::from_secs(OUTBOX_WORKER_POLL_SECS));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            tokio::select! {
                _ = ticker.tick() => {},
                _ = outbox_notify().notified() => {},
            }
            let now = now_ms();
            let due_profiles = sqlx::query_scalar::<_, String>(
                r#"
                SELECT DISTINCT o.profile_id
                FROM profile_anilist_outbox o
                INNER JOIN profile_anilist_sync s ON s.profile_id = o.profile_id
                WHERE o.next_attempt_at <= ?
                  AND s.sync_direction IN ('push', 'both')
                  AND s.access_token IS NOT NULL
                  AND s.last_status != 'auth_expired'
                "#,
            )
            .bind(now)
            .fetch_all(&pool)
            .await;

            let Ok(profile_ids) = due_profiles else {
                continue;
            };
            for profile_id in profile_ids {
                match flush_outbox_for_profile(&pool, &profile_id, false).await {
                    Ok(res) if res.pushed > 0 => {
                        info!(profile_id = %profile_id, pushed = res.pushed, "AniList outbox flushed");
                    }
                    Ok(res) if res.rate_limited => {
                        warn!(profile_id = %profile_id, "AniList outbox hit rate limit; pausing batch");
                        break;
                    }
                    Ok(_) => {}
                    Err(err) => {
                        debug!(profile_id = %profile_id, error = %err, "AniList outbox flush failed");
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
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
        crate::db::run_migrations(&pool).await.unwrap();
        sqlx::query(
            "INSERT OR IGNORE INTO profiles (id, name, created_at, updated_at) VALUES ('p1', 'Alice', 1, 1), ('p2', 'Bob', 1, 1)",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    async fn seed_local_anime(
        pool: &SqlitePool,
        profile_id: &str,
        anilist_id: i64,
        title: &str,
        status: &str,
        progress: i64,
        score: f64,
        updated_at: i64,
    ) {
        let mut tx = pool.begin().await.unwrap();
        let row = lib_repo::LibraryEntryRow {
            id: 0,
            profile_id: profile_id.to_string(),
            anilist_id: Some(anilist_id),
            mal_id: None,
            title: title.to_string(),
            cover_url: Some("https://img.example/cover.jpg".to_string()),
            banner_url: None,
            source_id: None,
            status: status.to_string(),
            progress,
            total_episodes: Some(24),
            score,
            is_favorite: 0,
            rewatch_count: 0,
            notes: None,
            current_episode: progress,
            episode_title: None,
            source_episode: None,
            last_position_ms: 0,
            duration_ms: 0,
            started_at: Some(1),
            completed_at: None,
            added_at: 1,
            updated_at,
        };
        let _ = lib_repo::save_entry_tx(&mut tx, &row).await.unwrap();
        tx.commit().await.unwrap();
    }

    fn remote_entry(
        anilist_id: i64,
        title: &str,
        status: &str,
        progress: i64,
        score: f64,
        updated_at: i64,
    ) -> ImportedEntry {
        ImportedEntry {
            anilist_id: Some(anilist_id),
            mal_id: None,
            title: title.to_string(),
            cover_url: Some("https://img.example/remote.jpg".to_string()),
            banner_url: None,
            source_id: None,
            status: status.to_string(),
            progress,
            total_episodes: Some(24),
            score,
            is_favorite: false,
            rewatch_count: 0,
            notes: None,
            started_at: None,
            completed_at: None,
            updated_at,
        }
    }

    struct MockTransport {
        mode: MockMode,
        calls: AtomicUsize,
    }

    #[derive(Clone, Copy)]
    enum MockMode {
        Ok,
        RateLimit(u64),
        Unauthorized,
    }

    #[async_trait::async_trait]
    impl AnilistPushTransport for MockTransport {
        async fn upsert_entry(
            &self,
            _access_token: &str,
            _anilist_id: i64,
            _payload: &OutboxPayload,
        ) -> std::result::Result<(), AnilistFetchError> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            match self.mode {
                MockMode::Ok => Ok(()),
                MockMode::RateLimit(secs) => Err(AnilistFetchError::RateLimited {
                    retry_after_secs: secs,
                    message: "429 rate limited".to_string(),
                }),
                MockMode::Unauthorized => Err(AnilistFetchError::Unauthorized {
                    message: "401 unauthorized".to_string(),
                }),
            }
        }

        async fn delete_entry(
            &self,
            _access_token: &str,
            _user_id: i64,
            _anilist_id: i64,
        ) -> std::result::Result<(), AnilistFetchError> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            match self.mode {
                MockMode::Ok => Ok(()),
                MockMode::RateLimit(secs) => Err(AnilistFetchError::RateLimited {
                    retry_after_secs: secs,
                    message: "429 rate limited".to_string(),
                }),
                MockMode::Unauthorized => Err(AnilistFetchError::Unauthorized {
                    message: "401 unauthorized".to_string(),
                }),
            }
        }
    }

    #[test]
    fn computes_schedule_cooldown_and_rate_limit_backoff() {
        let now = 1_700_000_000_000_i64;
        assert_eq!(
            compute_next_sync_at_minutes(now, true, 30),
            Some(now + 30 * 60 * 1000)
        );
        assert_eq!(compute_next_sync_at_minutes(now, false, 30), None);
        assert_eq!(normalize_interval_minutes(Some(15), None), 15);
        assert_eq!(normalize_interval_minutes(Some(999), None), 360);
        assert_eq!(normalize_interval_hours(Some(6)), 6);
        assert_eq!(normalize_interval_hours(Some(999)), 72);
        assert_eq!(
            compute_cooldown_remaining_secs(now, Some(now - 5 * 60 * 1000)),
            0
        );
        assert_eq!(compute_rate_limit_next_sync_at(now, 30), now + 120 * 1000);
        assert_eq!(compute_rate_limit_next_sync_at(now, 300), now + 300 * 1000);
    }

    #[test]
    fn resolves_all_five_conflict_policies_deterministically() {
        let local = ConflictSideSnapshot {
            status: "WATCHING".to_string(),
            progress: 8,
            score: 8.5,
            updated_at: 2_000,
        };
        let remote = ConflictSideSnapshot {
            status: "COMPLETED".to_string(),
            progress: 12,
            score: 9.0,
            updated_at: 1_500,
        };

        assert!(matches!(
            resolve_bidirectional_entry(ConflictPolicy::Ask, &local, &remote, Some(1_000)),
            ReconcileDecision::AskConflict(fields) if fields.len() == 3
        ));
        assert_eq!(
            resolve_bidirectional_entry(ConflictPolicy::NewestWins, &local, &remote, Some(1_000)),
            ReconcileDecision::PushLocal(local.clone())
        );
        assert_eq!(
            resolve_bidirectional_entry(ConflictPolicy::WalunaWins, &local, &remote, Some(1_000)),
            ReconcileDecision::PushLocal(local.clone())
        );
        assert_eq!(
            resolve_bidirectional_entry(ConflictPolicy::AnilistWins, &local, &remote, Some(1_000)),
            ReconcileDecision::ApplyRemote(remote.clone())
        );
        // highest_progress takes remote.progress (12) + local's newer status/score
        assert_eq!(
            resolve_bidirectional_entry(ConflictPolicy::HighestProgress, &local, &remote, Some(1_000)),
            ReconcileDecision::ApplyBoth(ConflictSideSnapshot {
                status: "WATCHING".to_string(),
                progress: 12,
                score: 8.5,
                updated_at: 2_000,
            })
        );
    }

    #[tokio::test]
    async fn pull_mode_never_enqueues_outbox_and_push_mode_coalesces_by_profile_and_anilist_id() {
        let pool = test_pool().await;

        // Pull mode without OAuth token
        let pull = upsert_sync_config(
            &pool,
            "p1",
            UpsertAnilistSyncRequest {
                username: "alice_al".to_string(),
                enabled: Some(true),
                interval_hours: Some(24),
                interval_minutes: None,
                merge_mode: Some("merge".to_string()),
                sync_direction: Some("pull".to_string()),
                conflict_policy: None,
                anilist_user_id: Some(10),
                anilist_avatar_url: Some("https://img.example/a.png".to_string()),
                anilist_site_url: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(pull.sync_direction, "pull");
        assert!(!pull.has_auth_token);

        // Enqueue in pull mode must be ignored
        let queued = enqueue_library_change(
            &pool,
            "p1",
            100,
            "upsert",
            Some(OutboxPayload {
                status: "WATCHING".to_string(),
                progress: 3,
                score: 8.0,
                rewatch_count: 0,
                notes: None,
                started_at: None,
                completed_at: None,
            }),
        )
        .await
        .unwrap();
        assert!(!queued);

        // Connect OAuth token in push mode
        let authed = save_validated_auth(
            &pool,
            "p1",
            "super-secret-oauth-token-12345",
            None,
            backup::AnilistUserSummary {
                id: Some(10),
                name: "alice_al".to_string(),
                avatar_url: Some("https://img.example/a.png".to_string()),
                banner_url: None,
                site_url: Some("https://anilist.co/user/alice_al".to_string()),
            },
            Some("push"),
            None,
        )
        .await
        .unwrap();
        assert!(authed.has_auth_token);
        assert_eq!(authed.sync_direction, "push");

        // Ensure access_token NEVER leaks in serialized AnilistSyncStatus JSON
        let serialized = serde_json::to_string(&authed).unwrap();
        assert!(!serialized.contains("super-secret-oauth-token-12345"));
        assert!(!serialized.contains("accessToken"));

        // Enqueue 3 rapid changes for same (p1, 100) -> must coalesce into 1 outbox row!
        for ep in 1..=3 {
            let ok = enqueue_library_change(
                &pool,
                "p1",
                100,
                "upsert",
                Some(OutboxPayload {
                    status: "WATCHING".to_string(),
                    progress: ep,
                    score: 8.5,
                    rewatch_count: 0,
                    notes: None,
                    started_at: None,
                    completed_at: None,
                }),
            )
            .await
            .unwrap();
            assert!(ok);
        }
        let status = get_sync_status(&pool, "p1").await.unwrap();
        assert_eq!(status.pending_push_count, 1);

        // Push-only run must NOT overwrite local entries (only flushes outbox)
        seed_local_anime(&pool, "p1", 100, "Frieren", "WATCHING", 3, 8.5, 5_000).await;
        let ok_transport = MockTransport {
            mode: MockMode::Ok,
            calls: AtomicUsize::new(0),
        };
        let flushed = flush_outbox_with_transport(&pool, "p1", true, &ok_transport)
            .await
            .unwrap();
        assert_eq!(flushed.pushed, 1);
        assert_eq!(ok_transport.calls.load(Ordering::SeqCst), 1);
        assert_eq!(get_sync_status(&pool, "p1").await.unwrap().pending_push_count, 0);
        let local_after = lib_repo::get_item(&pool, "p1", 100).await.unwrap().unwrap();
        assert_eq!(local_after.progress, 3);
    }

    #[tokio::test]
    async fn bidirectional_ask_creates_conflicts_and_manual_resolutions_work() {
        let pool = test_pool().await;
        save_validated_auth(
            &pool,
            "p1",
            "secret-token-xyz",
            None,
            backup::AnilistUserSummary {
                id: Some(77),
                name: "alice_al".to_string(),
                avatar_url: None,
                banner_url: None,
                site_url: None,
            },
            Some("both"),
            Some("ask"),
        )
        .await
        .unwrap();

        seed_local_anime(&pool, "p1", 101, "Anime A", "WATCHING", 5, 8.0, 2_000).await;
        seed_local_anime(&pool, "p1", 102, "Anime B", "WATCHING", 7, 7.0, 2_000).await;
        seed_local_anime(&pool, "p1", 103, "Anime C", "WATCHING", 4, 9.0, 2_500).await;
        seed_local_anime(&pool, "p1", 104, "Anime D", "WATCHING", 6, 8.0, 2_000).await;

        let remotes = vec![
            remote_entry(101, "Anime A", "COMPLETED", 12, 9.0, 2_100),
            remote_entry(102, "Anime B", "PAUSED", 9, 8.5, 2_100),
            remote_entry(103, "Anime C", "WATCHING", 10, 7.5, 2_100),
            remote_entry(104, "Anime D", "DROPPED", 3, 6.0, 2_100),
        ];

        let summary = reconcile_bidirectional_bundle(
            &pool,
            "p1",
            remotes,
            ConflictPolicy::Ask,
            Some(1_000),
        )
        .await
        .unwrap();
        assert_eq!(summary.conflicts, 4);

        // Ask policy must NOT overwrite local entries before user resolves
        assert_eq!(lib_repo::get_item(&pool, "p1", 101).await.unwrap().unwrap().progress, 5);
        let conflicts = list_conflicts(&pool, "p1").await.unwrap();
        assert_eq!(conflicts.len(), 4);

        let id_of = |aid: i64| conflicts.iter().find(|c| c.anilist_id == aid).unwrap().id;

        // 1. keep_waluna on 101
        resolve_conflicts(
            &pool,
            "p1",
            ResolveConflictsRequest {
                conflict_ids: vec![id_of(101)],
                resolution: "keep_waluna".to_string(),
                custom_payload: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(lib_repo::get_item(&pool, "p1", 101).await.unwrap().unwrap().progress, 5);

        // 2. keep_anilist on 102
        resolve_conflicts(
            &pool,
            "p1",
            ResolveConflictsRequest {
                conflict_ids: vec![id_of(102)],
                resolution: "keep_anilist".to_string(),
                custom_payload: None,
            },
        )
        .await
        .unwrap();
        let row102 = lib_repo::get_item(&pool, "p1", 102).await.unwrap().unwrap();
        assert_eq!(row102.progress, 9);
        assert_eq!(row102.status, "PAUSED");

        // 3. merge_highest on 103 (takes remote progress 10, keeps local newer score 9.0)
        resolve_conflicts(
            &pool,
            "p1",
            ResolveConflictsRequest {
                conflict_ids: vec![id_of(103)],
                resolution: "merge_highest".to_string(),
                custom_payload: None,
            },
        )
        .await
        .unwrap();
        let row103 = lib_repo::get_item(&pool, "p1", 103).await.unwrap().unwrap();
        assert_eq!(row103.progress, 10);
        assert_eq!(row103.score, 9.0);

        // 4. custom on 104 (local progress 6 + remote score 6.0 + COMPLETED)
        resolve_conflicts(
            &pool,
            "p1",
            ResolveConflictsRequest {
                conflict_ids: vec![id_of(104)],
                resolution: "custom".to_string(),
                custom_payload: Some(CustomConflictPayload {
                    status: Some("COMPLETED".to_string()),
                    progress: Some(6),
                    score: Some(6.0),
                }),
            },
        )
        .await
        .unwrap();
        let row104 = lib_repo::get_item(&pool, "p1", 104).await.unwrap().unwrap();
        assert_eq!(row104.status, "COMPLETED");
        assert_eq!(row104.progress, 6);
        assert_eq!(row104.score, 6.0);

        assert_eq!(list_conflicts(&pool, "p1").await.unwrap().len(), 0);
    }

    #[tokio::test]
    async fn handles_429_backoff_401_auth_expired_and_disconnect_fallback() {
        let pool = test_pool().await;
        save_validated_auth(
            &pool,
            "p1",
            "secret-token-999",
            None,
            backup::AnilistUserSummary {
                id: Some(77),
                name: "alice_al".to_string(),
                avatar_url: None,
                banner_url: None,
                site_url: None,
            },
            Some("both"),
            Some("ask"),
        )
        .await
        .unwrap();

        enqueue_library_change(
            &pool,
            "p1",
            200,
            "upsert",
            Some(OutboxPayload {
                status: "WATCHING".to_string(),
                progress: 2,
                score: 0.0,
                rewatch_count: 0,
                notes: None,
                started_at: None,
                completed_at: None,
            }),
        )
        .await
        .unwrap();

        // 429 rate-limit -> marks rate_limited and keeps item in outbox
        let rl_transport = MockTransport {
            mode: MockMode::RateLimit(180),
            calls: AtomicUsize::new(0),
        };
        let rl_res = flush_outbox_with_transport(&pool, "p1", true, &rl_transport)
            .await
            .unwrap();
        assert!(rl_res.rate_limited);
        assert!(rl_res.retry_after_secs >= 180);
        let st_rl = get_sync_status(&pool, "p1").await.unwrap();
        assert_eq!(st_rl.last_status, "rate_limited");
        assert_eq!(st_rl.pending_push_count, 1);

        // 401 unauthorized -> marks auth_expired and pauses push
        let auth_transport = MockTransport {
            mode: MockMode::Unauthorized,
            calls: AtomicUsize::new(0),
        };
        let auth_res = flush_outbox_with_transport(&pool, "p1", true, &auth_transport)
            .await
            .unwrap();
        assert!(auth_res.auth_expired);
        let st_auth = get_sync_status(&pool, "p1").await.unwrap();
        assert_eq!(st_auth.last_status, "auth_expired");

        // Disconnecting token falls back from `both` -> `pull` and clears outbox
        let disconnected = disconnect_anilist_auth(&pool, "p1").await.unwrap();
        assert!(!disconnected.has_auth_token);
        assert_eq!(disconnected.sync_direction, "pull");
        assert_eq!(disconnected.pending_push_count, 0);
    }

    #[tokio::test]
    async fn debug_sanitizer_redacts_anilist_access_token_keys() {
        let raw = json!({
            "anilist": {
                "access_token": "tok_live_secret_123",
                "accessToken": "tok_live_secret_456",
                "username": "alice_al"
            }
        });
        let sanitized = crate::debug_telemetry::sanitize_debug_value(&raw);
        let text = serde_json::to_string(&sanitized).unwrap();
        assert!(!text.contains("tok_live_secret_123"));
        assert!(!text.contains("tok_live_secret_456"));
        assert!(text.contains("alice_al"));
    }

    #[tokio::test]
    async fn bidirectional_reconcile_syncs_notes_start_and_finish_dates() {
        let pool = test_pool().await;
        save_validated_auth(
            &pool,
            "p1",
            "tok_dates",
            None,
            backup::AnilistUserSummary {
                id: Some(77),
                name: "alice_al".to_string(),
                avatar_url: None,
                banner_url: None,
                site_url: None,
            },
            Some("both"),
            Some("newest_wins"),
        )
        .await
        .unwrap();

        seed_local_anime(&pool, "p1", 301, "Frieren", "COMPLETED", 28, 9.5, 2_000).await;
        let start_ms = 1_704_067_200_000_i64; // 2024-01-01
        let finish_ms = 1_711_843_200_000_i64; // 2024-03-31
        let mut remote = remote_entry(301, "Frieren", "COMPLETED", 28, 9.5, 3_000);
        remote.notes = Some("Obra prima".to_string());
        remote.started_at = Some(start_ms);
        remote.completed_at = Some(finish_ms);

        let summary = reconcile_bidirectional_bundle(
            &pool,
            "p1",
            vec![remote],
            ConflictPolicy::NewestWins,
            Some(1_000),
        )
        .await
        .unwrap();
        assert_eq!(summary.pulled, 1);

        let row = lib_repo::get_item(&pool, "p1", 301).await.unwrap().unwrap();
        assert_eq!(row.notes.as_deref(), Some("Obra prima"));
        assert_eq!(row.started_at, Some(start_ms));
        assert_eq!(row.completed_at, Some(finish_ms));
    }
}

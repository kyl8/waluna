use axum::{
    extract::{Query, State},
    response::IntoResponse,
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::{Path, PathBuf};

use crate::{
    api::handlers::settings::{
        apply_browser_settings, load_settings_value, persist_settings_value,
    },
    config::{active_browser_config, AppConfig},
    core::CoreState,
    db,
};

const SETUP_STATE_KEY: &str = "waluna_setup_v1";
pub const RECOMMENDED_MIN_FREE_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GiB

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskSpaceQuery {
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiskSpaceInfo {
    pub path: String,
    pub available_bytes: u64,
    pub total_bytes: u64,
    pub meets_recommended_min: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SetupBrowserPayload {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub executable_path: String,
    #[serde(default)]
    pub cdp_url: String,
    #[serde(default)]
    pub flaresolverr_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SetupState {
    pub setup_completed: bool,
    pub download_dir: String,
    pub persist_torrent_files: bool,
    pub lan_access: bool,
    pub port: u16,
    #[serde(default)]
    pub browser: SetupBrowserPayload,
    #[serde(default)]
    pub completed_at: Option<i64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompleteSetupRequest {
    pub download_dir: Option<String>,
    pub persist_torrent_files: Option<bool>,
    pub lan_access: Option<bool>,
    pub port: Option<u16>,
    pub browser: Option<SetupBrowserPayload>,
}

pub async fn get_disk_space(
    State(state): State<CoreState>,
    Query(query): Query<DiskSpaceQuery>,
) -> impl IntoResponse {
    let raw_path = query
        .path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| default_download_dir(&state));

    if raw_path.contains('\0') {
        return Json(json!({
            "ok": false,
            "error": "Caminho inválido."
        }))
        .into_response();
    }

    let path_for_probe = raw_path.clone();
    let probed = tokio::task::spawn_blocking(move || probe_disk_space(Path::new(&path_for_probe)))
        .await
        .ok()
        .flatten();

    match probed {
        Some((available_bytes, total_bytes)) => {
            let info = DiskSpaceInfo {
                path: raw_path,
                available_bytes,
                total_bytes,
                meets_recommended_min: available_bytes >= RECOMMENDED_MIN_FREE_BYTES,
            };
            Json(json!({
                "ok": true,
                "path": info.path,
                "availableBytes": info.available_bytes,
                "totalBytes": info.total_bytes,
                "meetsRecommendedMin": info.meets_recommended_min,
                "data": info,
            }))
            .into_response()
        }
        None => Json(json!({
            "ok": false,
            "path": raw_path,
            "error": "Não foi possível verificar o espaço em disco para este caminho."
        }))
        .into_response(),
    }
}

pub async fn get_setup_status(State(state): State<CoreState>) -> impl IntoResponse {
    let status = load_setup_state(&state).await;
    Json(json!({
        "ok": true,
        "setupCompleted": status.setup_completed,
        "downloadDir": status.download_dir,
        "persistTorrentFiles": status.persist_torrent_files,
        "lanAccess": status.lan_access,
        "port": status.port,
        "browser": status.browser,
        "completedAt": status.completed_at,
        "data": status,
    }))
}

pub async fn complete_setup(
    State(state): State<CoreState>,
    Json(payload): Json<CompleteSetupRequest>,
) -> impl IntoResponse {
    let current = load_setup_state_from_pool(&state.db_pool, &default_download_dir(&state)).await;
    let next = match complete_setup_in_pool(
        &state.db_pool,
        &current,
        payload,
    )
    .await
    {
        Ok(state) => state,
        Err(msg) => {
            return Json(json!({
                "ok": false,
                "error": msg,
            }))
            .into_response();
        }
    };

    // Sync [browser] config into waluna_settings_v2 and active runtime override immediately.
    let mut settings = load_settings_value(&state).await;
    if let Some(root) = settings.as_object_mut() {
        root.insert(
            "browser".to_string(),
            json!({
                "enabled": next.browser.enabled,
                "executablePath": next.browser.executable_path,
                "cdpUrl": next.browser.cdp_url,
                "flaresolverrUrl": next.browser.flaresolverr_url,
            }),
        );
    }
    if let Err(err) = persist_settings_value(&state, &settings).await {
        tracing::warn!(%err, "failed to sync browser settings from setup wizard");
    } else {
        apply_browser_settings(&settings);
    }

    Json(json!({
        "ok": true,
        "setupCompleted": next.setup_completed,
        "downloadDir": next.download_dir,
        "persistTorrentFiles": next.persist_torrent_files,
        "lanAccess": next.lan_access,
        "port": next.port,
        "browser": next.browser,
        "completedAt": next.completed_at,
        "data": next,
    }))
    .into_response()
}

fn default_download_dir(state: &CoreState) -> String {
    let base = PathBuf::from(&state.paths.cache_dir);
    let downloads = base.join("downloads");
    downloads.to_string_lossy().to_string()
}

fn default_setup_state(download_dir: &str) -> SetupState {
    let cfg = AppConfig::active();
    let browser = active_browser_config();
    let lan_access = !matches!(
        cfg.server.host.trim(),
        "" | "127.0.0.1" | "localhost" | "::1"
    );
    SetupState {
        setup_completed: false,
        download_dir: download_dir.to_string(),
        persist_torrent_files: false,
        lan_access,
        port: cfg.server.port,
        browser: SetupBrowserPayload {
            enabled: browser.enabled,
            executable_path: browser.executable_path,
            cdp_url: browser.cdp_url,
            flaresolverr_url: browser.flaresolverr_url,
        },
        completed_at: None,
    }
}

pub(crate) async fn load_setup_state(state: &CoreState) -> SetupState {
    load_setup_state_from_pool(&state.db_pool, &default_download_dir(state)).await
}

/// Reads persisted setup state directly from an existing SQLite file prior to
/// HTTP listener binding so saved `port`, `lan_access` and `download_dir` take effect on boot.
pub(crate) async fn read_saved_setup_state(db_path: &Path) -> Option<SetupState> {
    if !db_path.is_file() {
        return None;
    }
    let opts = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(db_path)
        .read_only(true);
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .ok()?;
    let raw = db::repositories::settings::get(&pool, SETUP_STATE_KEY)
        .await
        .ok()
        .flatten()?;
    pool.close().await;
    let parsed = serde_json::from_str::<SetupState>(&raw).ok()?;
    parsed.setup_completed.then_some(parsed)
}

async fn load_setup_state_from_pool(pool: &sqlx::SqlitePool, default_dir: &str) -> SetupState {
    let fallback = default_setup_state(default_dir);
    let Ok(Some(raw)) = db::repositories::settings::get(pool, SETUP_STATE_KEY).await else {
        return fallback;
    };
    let Ok(mut parsed) = serde_json::from_str::<SetupState>(&raw) else {
        return fallback;
    };
    if parsed.download_dir.trim().is_empty() {
        parsed.download_dir = fallback.download_dir;
    }
    if parsed.port < 1024 {
        parsed.port = fallback.port;
    }
    if !parsed.browser.enabled
        && parsed.browser.executable_path.is_empty()
        && parsed.browser.cdp_url.is_empty()
        && parsed.browser.flaresolverr_url.is_empty()
    {
        parsed.browser = fallback.browser;
    }
    parsed
}

async fn complete_setup_in_pool(
    pool: &sqlx::SqlitePool,
    current: &SetupState,
    payload: CompleteSetupRequest,
) -> Result<SetupState, String> {
    let download_dir = match payload.download_dir.as_deref().map(str::trim) {
        Some(dir) if !dir.is_empty() => {
            if dir.contains('\0') {
                return Err("Caminho de downloads inválido.".to_string());
            }
            dir.to_string()
        }
        _ => current.download_dir.clone(),
    };

    let port = payload.port.unwrap_or(current.port);
    if port < 1024 {
        return Err("A porta do servidor deve estar entre 1024 e 65535.".to_string());
    }

    let browser = match payload.browser {
        Some(b) => {
            let clean = SetupBrowserPayload {
                enabled: b.enabled,
                executable_path: b.executable_path.trim().to_string(),
                cdp_url: b.cdp_url.trim().to_string(),
                flaresolverr_url: b.flaresolverr_url.trim().to_string(),
            };
            if !clean.cdp_url.is_empty() && url::Url::parse(&clean.cdp_url).is_err() {
                return Err("URL CDP inválida.".to_string());
            }
            if !clean.flaresolverr_url.is_empty()
                && url::Url::parse(&clean.flaresolverr_url).is_err()
            {
                return Err("URL do FlareSolverr inválida.".to_string());
            }
            clean
        }
        None => current.browser.clone(),
    };

    let now = chrono::Utc::now().timestamp_millis();
    let next = SetupState {
        setup_completed: true,
        download_dir,
        persist_torrent_files: payload
            .persist_torrent_files
            .unwrap_or(current.persist_torrent_files),
        lan_access: payload.lan_access.unwrap_or(current.lan_access),
        port,
        browser,
        completed_at: Some(now),
    };

    let serialized = serde_json::to_string(&next)
        .map_err(|err| format!("Falha ao serializar configuração inicial: {err}"))?;
    db::repositories::settings::set(pool, SETUP_STATE_KEY, &serialized, now)
        .await
        .map_err(|err| format!("Falha ao salvar configuração inicial: {err}"))?;

    Ok(next)
}

pub fn probe_disk_space(path: &Path) -> Option<(u64, u64)> {
    let resolved = resolve_probe_target(path);
    probe_disk_space_os(&resolved)
}

fn resolve_probe_target(path: &Path) -> PathBuf {
    let absolute = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(path)
    };
    for ancestor in absolute.ancestors() {
        if ancestor.exists() {
            return ancestor.to_path_buf();
        }
    }
    absolute
}

#[cfg(windows)]
fn probe_disk_space_os(path: &Path) -> Option<(u64, u64)> {
    use std::{ffi::OsStr, iter::once, os::windows::ffi::OsStrExt};

    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available_to_caller: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }

    let query_str = if path.exists() {
        path.to_string_lossy().to_string()
    } else {
        let raw = path.to_string_lossy();
        let bytes = raw.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            format!("{}:\\", (bytes[0] as char).to_ascii_uppercase())
        } else {
            return None;
        }
    };

    let wide: Vec<u16> = OsStr::new(&query_str)
        .encode_wide()
        .chain(once(0))
        .collect();
    let mut available = 0_u64;
    let mut total = 0_u64;

    // SAFETY: `wide` is a NUL-terminated UTF-16 string and output pointers are valid stack locals.
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut available,
            &mut total,
            std::ptr::null_mut(),
        )
    };
    if ok == 0 {
        return None;
    }
    Some((available, total))
}

#[cfg(not(windows))]
fn probe_disk_space_os(path: &Path) -> Option<(u64, u64)> {
    let target = path
        .ancestors()
        .find(|p| p.exists())
        .unwrap_or_else(|| Path::new("/"));
    let output = std::process::Command::new("df")
        .args(["-k", target.to_str()?])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout.lines().nth(1)?;
    let parts: Vec<&str> = line.split_whitespace().collect();
    let total_kb = parts.get(1)?.parse::<u64>().ok()?;
    let avail_kb = parts.get(3)?.parse::<u64>().ok()?;
    Some((avail_kb.saturating_mul(1024), total_kb.saturating_mul(1024)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    async fn test_pool() -> sqlx::SqlitePool {
        let options = SqliteConnectOptions::new()
            .filename(":memory:")
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        db::run_migrations(&pool).await.unwrap();
        pool
    }

    #[test]
    fn disk_space_returns_valid_metrics_for_existing_and_nested_path() {
        let base = std::env::temp_dir();
        let nested = base
            .join("waluna-nonexistent-subdir-for-disk-probe")
            .join("downloads");
        let (avail, total) = probe_disk_space(&nested).expect("disk space should resolve");
        assert!(total > 0);
        assert!(avail <= total);
    }

    #[tokio::test]
    async fn setup_status_and_complete_persist_storage_network_and_browser() {
        let pool = test_pool().await;
        let default_dir = "D:\\Waluna\\downloads";

        let initial = load_setup_state_from_pool(&pool, default_dir).await;
        assert!(!initial.setup_completed);
        assert_eq!(initial.download_dir, default_dir);

        let invalid_port = complete_setup_in_pool(
            &pool,
            &initial,
            CompleteSetupRequest {
                port: Some(80),
                ..Default::default()
            },
        )
        .await;
        assert!(invalid_port.is_err());

        let saved = complete_setup_in_pool(
            &pool,
            &initial,
            CompleteSetupRequest {
                download_dir: Some("D:\\Custom\\Waluna".to_string()),
                persist_torrent_files: Some(true),
                lan_access: Some(true),
                port: Some(8091),
                browser: Some(SetupBrowserPayload {
                    enabled: true,
                    executable_path: "C:\\Program Files\\Chrome\\chrome.exe".to_string(),
                    cdp_url: "http://127.0.0.1:9222".to_string(),
                    flaresolverr_url: "http://127.0.0.1:8191/v1".to_string(),
                }),
            },
        )
        .await
        .expect("setup should complete");
        assert!(saved.setup_completed);

        let persisted = load_setup_state_from_pool(&pool, default_dir).await;
        assert!(persisted.setup_completed);
        assert_eq!(persisted.download_dir, "D:\\Custom\\Waluna");
        assert!(persisted.persist_torrent_files);
        assert!(persisted.lan_access);
        assert_eq!(persisted.port, 8091);
        assert!(persisted.browser.enabled);
        assert_eq!(
            persisted.browser.flaresolverr_url,
            "http://127.0.0.1:8191/v1"
        );
        assert!(persisted.completed_at.is_some());
    }
}

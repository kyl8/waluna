use axum::{
    extract::State,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

#[cfg(not(windows))]
use std::process::Command;

use crate::{
    core::CoreState,
    db,
    infra::cache::{CacheManager, CachePaths},
};

const SETTINGS_KEY: &str = "waluna_settings_v2";
const LEGACY_SETTINGS_KEY: &str = "waluna_settings_v1";
const APPEARANCE_SETTINGS_KEY: &str = "waluna_ui_appearance_v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CosmeticsSettings {
    pub enable_profile_cosmetics: bool,
    pub animate_cosmetics_on_hover_only: bool,
}

impl Default for CosmeticsSettings {
    fn default() -> Self {
        Self {
            enable_profile_cosmetics: true,
            animate_cosmetics_on_hover_only: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OstSettings {
    pub enable_ost_player: bool,
    pub ost_cache_max_mb: u64,
}

impl Default for OstSettings {
    fn default() -> Self {
        Self {
            enable_ost_player: true,
            ost_cache_max_mb: 500,
        }
    }
}

pub async fn load_ost_settings(pool: &sqlx::SqlitePool) -> OstSettings {
    let raw = db::repositories::settings::get(pool, SETTINGS_KEY)
        .await
        .ok()
        .flatten();
    let Some(raw) = raw else {
        return OstSettings::default();
    };
    let Ok(value) = serde_json::from_str::<Value>(&raw) else {
        return OstSettings::default();
    };
    let normalized = normalize_settings(&value);
    OstSettings {
        enable_ost_player: normalized
            .pointer("/ost/enableOstPlayer")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        ost_cache_max_mb: normalized
            .pointer("/ost/ostCacheMaxMb")
            .and_then(Value::as_u64)
            .unwrap_or(500),
    }
}

#[cfg(test)]
pub async fn set_ost_settings_for_test(
    pool: &sqlx::SqlitePool,
    enable_ost_player: bool,
    ost_cache_max_mb: u64,
) {
    let mut current = default_settings();
    current["ost"] = json!({
        "enableOstPlayer": enable_ost_player,
        "ostCacheMaxMb": ost_cache_max_mb,
    });
    let now = chrono::Utc::now().timestamp_millis();
    db::repositories::settings::set(
        pool,
        SETTINGS_KEY,
        &serde_json::to_string(&current).expect("serialize test ost settings"),
        now,
    )
    .await
    .expect("persist test ost settings");
}

pub async fn load_cosmetics_settings(pool: &sqlx::SqlitePool) -> CosmeticsSettings {
    let raw = db::repositories::settings::get(pool, SETTINGS_KEY)
        .await
        .ok()
        .flatten();
    let Some(raw) = raw else {
        return CosmeticsSettings::default();
    };
    let Ok(value) = serde_json::from_str::<Value>(&raw) else {
        return CosmeticsSettings::default();
    };
    let normalized = normalize_settings(&value);
    CosmeticsSettings {
        enable_profile_cosmetics: normalized
            .pointer("/cosmetics/enableProfileCosmetics")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        animate_cosmetics_on_hover_only: normalized
            .pointer("/cosmetics/animateCosmeticsOnHoverOnly")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    }
}

#[cfg(test)]
pub async fn set_cosmetics_settings_for_test(
    pool: &sqlx::SqlitePool,
    enable_profile_cosmetics: bool,
    animate_cosmetics_on_hover_only: bool,
) {
    let mut current = default_settings();
    current["cosmetics"] = json!({
        "enableProfileCosmetics": enable_profile_cosmetics,
        "animateCosmeticsOnHoverOnly": animate_cosmetics_on_hover_only,
    });
    let now = chrono::Utc::now().timestamp_millis();
    db::repositories::settings::set(
        pool,
        SETTINGS_KEY,
        &serde_json::to_string(&current).expect("serialize test settings"),
        now,
    )
    .await
    .expect("persist test settings");
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub settings: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPathRequest {
    pub kind: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearCacheRequest {
    pub kind: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearLocalDataRequest {
    pub kind: String,
}

pub fn settings_router(state: CoreState) -> Router {
    Router::new()
        .route("/settings", get(get_settings).patch(update_settings))
        .route(
            "/settings/appearance",
            get(get_appearance_settings).put(update_appearance_settings),
        )
        .route("/settings/reset", post(reset_settings))
        .route("/storage/open", post(open_path))
        .route("/cache/info", get(get_cache_info))
        .route("/cache/clear", post(clear_cache))
        .route("/cache/warm", post(warm_cache))
        .route("/maintenance/local-data", post(clear_local_data))
        .with_state(state)
}

async fn get_settings(State(state): State<CoreState>) -> impl IntoResponse {
    Json(json!({ "ok": true, "data": load_settings_value(&state).await }))
}

async fn get_appearance_settings(State(state): State<CoreState>) -> impl IntoResponse {
    let raw = db::repositories::settings::get(&state.db_pool, APPEARANCE_SETTINGS_KEY)
        .await
        .ok()
        .flatten();
    let data = raw
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .filter(Value::is_object);
    Json(json!({ "ok": true, "data": data }))
}

async fn update_appearance_settings(
    State(state): State<CoreState>,
    Json(payload): Json<Value>,
) -> impl IntoResponse {
    let appearance = payload
        .get("appearance")
        .filter(|v| v.is_object())
        .cloned()
        .or_else(|| payload.is_object().then_some(payload));
    let Some(appearance) = appearance else {
        return Json(json!({ "ok": false, "error": "Preferências de aparência inválidas" }))
            .into_response();
    };
    let serialized = match serde_json::to_string(&appearance) {
        Ok(s) if s.len() <= 32 * 1024 => s,
        _ => {
            return Json(json!({ "ok": false, "error": "Preferências de aparência inválidas" }))
                .into_response();
        }
    };
    let now = chrono::Utc::now().timestamp_millis();
    match db::repositories::settings::set(&state.db_pool, APPEARANCE_SETTINGS_KEY, &serialized, now)
        .await
    {
        Ok(_) => Json(json!({ "ok": true, "data": appearance })).into_response(),
        Err(error) => Json(json!({ "ok": false, "error": error.to_string() })).into_response(),
    }
}

async fn update_settings(
    State(state): State<CoreState>,
    Json(payload): Json<SettingsPatch>,
) -> impl IntoResponse {
    let mut current = load_settings_value(&state).await;
    match validated_settings_patch(payload.settings) {
        Ok(patch) => deep_merge(&mut current, patch),
        Err(error) => return Json(json!({ "ok": false, "error": error })).into_response(),
    }
    let current = normalize_settings(&current);

    match persist_settings_value(&state, &current).await {
        Ok(_) => {
            apply_browser_settings(&current);
            Json(json!({ "ok": true, "data": current })).into_response()
        }
        Err(error) => Json(json!({ "ok": false, "error": error.to_string() })).into_response(),
    }
}

async fn reset_settings(State(state): State<CoreState>) -> impl IntoResponse {
    let mut next = default_settings();
    if let Some(torrent) = normalized_torrent(&load_settings_value(&state).await) {
        next["torrent"] = torrent;
    }
    match persist_settings_value(&state, &next).await {
        Ok(_) => {
            apply_browser_settings(&next);
            Json(json!({ "ok": true, "data": next })).into_response()
        }
        Err(error) => Json(json!({ "ok": false, "error": error.to_string() })).into_response(),
    }
}

async fn get_cache_info(State(state): State<CoreState>) -> impl IntoResponse {
    let cache = CacheManager::global();
    let paths = cache.paths();
    let other_targets = temporary_cache_targets(paths);
    let other_temp_bytes = tokio::task::spawn_blocking(move || {
        other_targets.into_iter().filter_map(dir_size).sum::<u64>()
    })
    .await
    .unwrap_or(0);

    let image_stats = crate::infra::image_cache::get_stats_in_pool(&state.db_pool).await;
    let meta_stats =
        crate::infra::external::metadata_cache::get_stats_in_pool(&state.db_pool).await;
    let providers = crate::infra::external::circuit_breaker::circuit_breakers().snapshot();
    let warmup = crate::infra::cache_pin::warmup_status_snapshot();

    let pinned_total = image_stats
        .pinned_bytes
        .saturating_add(meta_stats.pinned_bytes);
    let temporary_total = image_stats
        .temporary_bytes
        .saturating_add(meta_stats.temporary_bytes)
        .saturating_add(other_temp_bytes);

    Json(json!({
        "ok": true,
        "data": {
            "baseDir": paths.base.clone(),
            "dataDir": state.paths.data_dir,
            "totalSizeBytes": pinned_total.saturating_add(temporary_total),
            "maxImageCacheMb": image_stats.max_mb,
            "pinned": {
                "metadataCount": meta_stats.pinned_count,
                "metadataBytes": meta_stats.pinned_bytes,
                "imageCount": image_stats.pinned_count,
                "imageBytes": image_stats.pinned_bytes,
                "totalBytes": pinned_total,
            },
            "temporary": {
                "metadataCount": meta_stats.temporary_count,
                "metadataBytes": meta_stats.temporary_bytes,
                "imageCount": image_stats.temporary_count,
                "imageBytes": image_stats.temporary_bytes,
                "otherBytes": other_temp_bytes,
                "totalBytes": temporary_total,
            },
            "providers": providers,
            "warmup": warmup,
        }
    }))
}

async fn warm_cache(State(state): State<CoreState>) -> impl IntoResponse {
    let status = crate::infra::cache_pin::trigger_library_warmup(state.db_pool.clone());
    Json(json!({ "ok": true, "data": status }))
}

async fn open_path(
    State(state): State<CoreState>,
    Json(payload): Json<OpenPathRequest>,
) -> impl IntoResponse {
    let path = match payload.kind.as_str() {
        "cache" => state.paths.cache_dir.clone(),
        "data" => state.paths.data_dir.clone(),
        "logs" => state.paths.plugin_log_dir.clone(),
        _ => return Json(json!({ "ok": false, "error": "Pasta desconhecida" })).into_response(),
    };
    match open_path_on_host(&path) {
        Ok(_) => Json(json!({ "ok": true, "path": path })).into_response(),
        Err(error) => {
            Json(json!({ "ok": false, "path": path, "error": error.to_string() })).into_response()
        }
    }
}

async fn clear_cache(
    State(state): State<CoreState>,
    Json(payload): Json<ClearCacheRequest>,
) -> impl IntoResponse {
    if payload.kind != "temporary" {
        return Json(json!({ "ok": false, "error": "Tipo de cache desconhecido" })).into_response();
    }
    match clear_temporary_cache(&state).await {
        Ok(report) => Json(json!({ "ok": true, "data": report })).into_response(),
        Err(error) => Json(json!({ "ok": false, "error": error.to_string() })).into_response(),
    }
}

async fn clear_local_data(
    State(state): State<CoreState>,
    Json(payload): Json<ClearLocalDataRequest>,
) -> impl IntoResponse {
    match clear_local_data_kind(&state, payload.kind.as_str()).await {
        Ok(report) => Json(json!({ "ok": true, "data": report })).into_response(),
        Err(error) => Json(json!({ "ok": false, "error": error.to_string() })).into_response(),
    }
}

pub(crate) async fn load_settings_value(state: &CoreState) -> Value {
    if let Ok(Some(raw)) = db::repositories::settings::get(&state.db_pool, SETTINGS_KEY).await {
        if let Ok(value) = serde_json::from_str::<Value>(&raw) {
            return normalize_settings(&value);
        }
    }

    let mut migrated = default_settings();
    let legacy = db::repositories::settings::get(&state.db_pool, LEGACY_SETTINGS_KEY)
        .await
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok());
    let bootstrap = crate::infra::torrent::providers::secrets::read_torrent_bootstrap_config();

    if let Some(ref old) = legacy {
        migrated = normalize_settings(old);
        if let Some(torrent) = normalized_torrent(old) {
            migrated["torrent"] = torrent;
        } else if bootstrap.is_none() {
            migrated["torrent"] = json!({
                "provider": "nyaa",
                "fallback": { "provider": "nyaa", "enabled": false }
            });
        }
    }

    if let Some(config) = bootstrap {
        migrated["torrent"] = json!({
            "provider": config.provider,
            "fallback": { "provider": "nyaa", "enabled": config.fallback_enabled }
        });
    }

    if let Err(error) = persist_settings_value(state, &migrated).await {
        tracing::warn!(%error, "settings migration could not be persisted");
    }
    migrated
}

pub(crate) async fn persist_settings_value(
    state: &CoreState,
    settings: &Value,
) -> anyhow::Result<()> {
    let now = chrono::Utc::now().timestamp_millis();
    db::repositories::settings::set(
        &state.db_pool,
        SETTINGS_KEY,
        &serde_json::to_string(settings)?,
        now,
    )
    .await
}

pub(crate) async fn load_browser_settings_on_startup(pool: &sqlx::SqlitePool) {
    if let Ok(Some(raw)) = db::repositories::settings::get(pool, SETTINGS_KEY).await {
        if let Ok(value) = serde_json::from_str::<Value>(&raw) {
            let normalized = normalize_settings(&value);
            apply_browser_settings(&normalized);
        }
    }
}

pub(crate) fn apply_browser_settings(settings: &Value) {
    if let Some(browser) = settings.get("browser").and_then(Value::as_object) {
        let cfg = crate::config::BrowserConfig {
            enabled: browser.get("enabled").and_then(Value::as_bool).unwrap_or(false),
            executable_path: browser
                .get("executablePath")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string(),
            cdp_url: browser
                .get("cdpUrl")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string(),
            flaresolverr_url: browser
                .get("flaresolverrUrl")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string(),
        };
        crate::config::set_browser_config_override(cfg);
    }
}

pub(crate) fn default_settings() -> Value {
    let browser = crate::config::AppConfig::active().browser;
    json!({
        "content": {
            "hideAdultContent": true,
            "preferredAudio": "sub",
            "enableStreaming": false,
        },
        "playback": {
            "autoplay": true,
            "trailerPreviews": true,
            "exponentialVolume": false,
            "autoplayNext": true,
            "autoplayCountdownSec": 5,
            "skipFillers": false,
            "onWindowBlurAction": "pip",
            "autoResumeOnFocus": false,
            "miniplayerEnabled": true,
            "backToMiniplayer": true,
            "quickSkip85sEnabled": true,
            "wheelVolumeEnabled": true,
            "doubleClickFullscreenEnabled": true,
            "rememberTrackLanguages": true,
            "preferredAudioLang": "",
            "preferredSubtitleLang": "",
            "subtitleDelayEnabled": true,
            "screenShareMode": false,
        },
        "torrent": {
            "provider": "nekobt",
            "fallback": { "provider": "nyaa", "enabled": true }
        },
        "browser": {
            "enabled": browser.enabled,
            "executablePath": browser.executable_path,
            "cdpUrl": browser.cdp_url,
            "flaresolverrUrl": browser.flaresolverr_url,
        },
        "cosmetics": {
            "enableProfileCosmetics": true,
            "animateCosmeticsOnHoverOnly": false,
        },
        "ost": {
            "enableOstPlayer": true,
            "ostCacheMaxMb": 500,
        }
    })
}

fn normalize_settings(input: &Value) -> Value {
    let defaults = default_settings();
    let hide_adult = bool_setting(
        input.pointer("/content/hideAdultContent"),
        input.get("hideNsfw"),
        true,
    );
    let enable_streaming = bool_setting(
        input.pointer("/content/enableStreaming"),
        input.get("enableStreaming"),
        false,
    );
    let preferred_audio = input
        .pointer("/content/preferredAudio")
        .or_else(|| input.get("preferredAudio"))
        .and_then(Value::as_str)
        .filter(|value| matches!(*value, "sub" | "dub" | "auto"))
        .unwrap_or("sub");
    let autoplay = bool_setting(
        input.pointer("/playback/autoplay"),
        input.get("autoplay"),
        true,
    );
    let trailer_previews = input
        .pointer("/playback/trailerPreviews")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let exponential_volume = input
        .pointer("/playback/exponentialVolume")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let autoplay_next = input
        .pointer("/playback/autoplayNext")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let autoplay_countdown_sec = input
        .pointer("/playback/autoplayCountdownSec")
        .and_then(Value::as_u64)
        .map(|v| v.clamp(0, 30))
        .unwrap_or(5);
    let skip_fillers = input
        .pointer("/playback/skipFillers")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let on_window_blur_action = input
        .pointer("/playback/onWindowBlurAction")
        .and_then(Value::as_str)
        .filter(|value| matches!(*value, "none" | "pause" | "pip"))
        .unwrap_or("pip");
    let auto_resume_on_focus = input
        .pointer("/playback/autoResumeOnFocus")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let miniplayer_enabled = input
        .pointer("/playback/miniplayerEnabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let back_to_miniplayer = input
        .pointer("/playback/backToMiniplayer")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let quick_skip_85s_enabled = input
        .pointer("/playback/quickSkip85sEnabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let wheel_volume_enabled = input
        .pointer("/playback/wheelVolumeEnabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let double_click_fullscreen_enabled = input
        .pointer("/playback/doubleClickFullscreenEnabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let remember_track_languages = input
        .pointer("/playback/rememberTrackLanguages")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let preferred_audio_lang = input
        .pointer("/playback/preferredAudioLang")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .chars()
        .take(32)
        .collect::<String>();
    let preferred_subtitle_lang = input
        .pointer("/playback/preferredSubtitleLang")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .chars()
        .take(32)
        .collect::<String>();
    let subtitle_delay_enabled = input
        .pointer("/playback/subtitleDelayEnabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let screen_share_mode = input
        .pointer("/playback/screenShareMode")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let browser = normalized_browser(input, &defaults["browser"]);
    let enable_profile_cosmetics = input
        .pointer("/cosmetics/enableProfileCosmetics")
        .or_else(|| input.pointer("/cosmetics/enable_profile_cosmetics"))
        .or_else(|| input.get("enable_profile_cosmetics"))
        .or_else(|| input.get("enableProfileCosmetics"))
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let animate_cosmetics_on_hover_only = input
        .pointer("/cosmetics/animateCosmeticsOnHoverOnly")
        .or_else(|| input.pointer("/cosmetics/animate_cosmetics_on_hover_only"))
        .or_else(|| input.get("animate_cosmetics_on_hover_only"))
        .or_else(|| input.get("animateCosmeticsOnHoverOnly"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let enable_ost_player = input
        .pointer("/ost/enableOstPlayer")
        .or_else(|| input.pointer("/ost/enable_ost_player"))
        .or_else(|| input.get("enable_ost_player"))
        .or_else(|| input.get("enableOstPlayer"))
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let ost_cache_max_mb = input
        .pointer("/ost/ostCacheMaxMb")
        .or_else(|| input.pointer("/ost/ost_cache_max_mb"))
        .or_else(|| input.get("ost_cache_max_mb"))
        .or_else(|| input.get("ostCacheMaxMb"))
        .and_then(Value::as_u64)
        .filter(|v| matches!(*v, 0 | 250 | 500 | 1024 | 2048))
        .unwrap_or(500);
    json!({
        "content": {
            "hideAdultContent": hide_adult,
            "preferredAudio": preferred_audio,
            "enableStreaming": enable_streaming,
        },
        "playback": {
            "autoplay": autoplay,
            "trailerPreviews": trailer_previews,
            "exponentialVolume": exponential_volume,
            "autoplayNext": autoplay_next,
            "autoplayCountdownSec": autoplay_countdown_sec,
            "skipFillers": skip_fillers,
            "onWindowBlurAction": on_window_blur_action,
            "autoResumeOnFocus": auto_resume_on_focus,
            "miniplayerEnabled": miniplayer_enabled,
            "backToMiniplayer": back_to_miniplayer,
            "quickSkip85sEnabled": quick_skip_85s_enabled,
            "wheelVolumeEnabled": wheel_volume_enabled,
            "doubleClickFullscreenEnabled": double_click_fullscreen_enabled,
            "rememberTrackLanguages": remember_track_languages,
            "preferredAudioLang": preferred_audio_lang,
            "preferredSubtitleLang": preferred_subtitle_lang,
            "subtitleDelayEnabled": subtitle_delay_enabled,
            "screenShareMode": screen_share_mode,
        },
        "torrent": normalized_torrent(input).unwrap_or_else(|| defaults["torrent"].clone()),
        "browser": browser,
        "cosmetics": {
            "enableProfileCosmetics": enable_profile_cosmetics,
            "animateCosmeticsOnHoverOnly": animate_cosmetics_on_hover_only,
        },
        "ost": {
            "enableOstPlayer": enable_ost_player,
            "ostCacheMaxMb": ost_cache_max_mb,
        }
    })
}

fn normalized_browser(input: &Value, default_browser: &Value) -> Value {
    let enabled = input
        .pointer("/browser/enabled")
        .and_then(Value::as_bool)
        .unwrap_or_else(|| default_browser["enabled"].as_bool().unwrap_or(false));
    let executable_path = input
        .pointer("/browser/executablePath")
        .and_then(Value::as_str)
        .unwrap_or_else(|| default_browser["executablePath"].as_str().unwrap_or(""))
        .trim()
        .to_string();
    let cdp_url = input
        .pointer("/browser/cdpUrl")
        .and_then(Value::as_str)
        .unwrap_or_else(|| default_browser["cdpUrl"].as_str().unwrap_or(""))
        .trim()
        .to_string();
    let flaresolverr_url = input
        .pointer("/browser/flaresolverrUrl")
        .and_then(Value::as_str)
        .unwrap_or_else(|| default_browser["flaresolverrUrl"].as_str().unwrap_or(""))
        .trim()
        .to_string();
    json!({
        "enabled": enabled,
        "executablePath": executable_path,
        "cdpUrl": cdp_url,
        "flaresolverrUrl": flaresolverr_url,
    })
}

fn validated_settings_patch(mut patch: Value) -> Result<Value, &'static str> {
    let object = patch
        .as_object_mut()
        .ok_or("A configuração enviada precisa ser um objeto")?;
    if object.keys().any(|key| {
        !matches!(
            key.as_str(),
            "content"
                | "playback"
                | "browser"
                | "cosmetics"
                | "ost"
                | "enable_profile_cosmetics"
                | "animate_cosmetics_on_hover_only"
                | "enable_ost_player"
                | "ost_cache_max_mb"
        )
    }) {
        return Err("Configuração desconhecida");
    }

    // Normalize optional top-level snake_case aliases into the `cosmetics` section.
    let top_enable = object.remove("enable_profile_cosmetics");
    let top_hover = object.remove("animate_cosmetics_on_hover_only");
    if top_enable.is_some() || top_hover.is_some() {
        let entry = object
            .entry("cosmetics".to_string())
            .or_insert_with(|| json!({}));
        let map = entry
            .as_object_mut()
            .ok_or("Configuração de cosméticos inválida")?;
        if let Some(v) = top_enable {
            map.insert("enableProfileCosmetics".to_string(), v);
        }
        if let Some(v) = top_hover {
            map.insert("animateCosmeticsOnHoverOnly".to_string(), v);
        }
    }

    // Normalize optional top-level snake_case aliases into the `ost` section.
    let top_ost_enable = object.remove("enable_ost_player");
    let top_ost_max_mb = object.remove("ost_cache_max_mb");
    if top_ost_enable.is_some() || top_ost_max_mb.is_some() {
        let entry = object
            .entry("ost".to_string())
            .or_insert_with(|| json!({}));
        let map = entry
            .as_object_mut()
            .ok_or("Configuração de trilha sonora inválida")?;
        if let Some(v) = top_ost_enable {
            map.insert("enableOstPlayer".to_string(), v);
        }
        if let Some(v) = top_ost_max_mb {
            map.insert("ostCacheMaxMb".to_string(), v);
        }
    }

    if let Some(ost) = object.get_mut("ost") {
        let ost = ost
            .as_object_mut()
            .ok_or("Configuração de trilha sonora inválida")?;
        if ost.keys().any(|key| {
            !matches!(
                key.as_str(),
                "enableOstPlayer"
                    | "ostCacheMaxMb"
                    | "enable_ost_player"
                    | "ost_cache_max_mb"
            )
        }) {
            return Err("Configuração de trilha sonora desconhecida");
        }
        if let Some(v) = ost.remove("enable_ost_player") {
            ost.insert("enableOstPlayer".to_string(), v);
        }
        if let Some(v) = ost.remove("ost_cache_max_mb") {
            ost.insert("ostCacheMaxMb".to_string(), v);
        }
        for (key, value) in ost.iter() {
            match key.as_str() {
                "enableOstPlayer" if !value.is_boolean() => {
                    return Err("Configuração de trilha sonora inválida");
                }
                "ostCacheMaxMb"
                    if !value
                        .as_u64()
                        .is_some_and(|v| matches!(v, 0 | 250 | 500 | 1024 | 2048)) =>
                {
                    return Err("Limite de cache de trilha sonora inválido");
                }
                _ => {}
            }
        }
    }

    if let Some(cosmetics) = object.get_mut("cosmetics") {
        let cosmetics = cosmetics
            .as_object_mut()
            .ok_or("Configuração de cosméticos inválida")?;
        if cosmetics.keys().any(|key| {
            !matches!(
                key.as_str(),
                "enableProfileCosmetics"
                    | "animateCosmeticsOnHoverOnly"
                    | "enable_profile_cosmetics"
                    | "animate_cosmetics_on_hover_only"
            )
        }) {
            return Err("Configuração de cosméticos desconhecida");
        }
        if let Some(v) = cosmetics.remove("enable_profile_cosmetics") {
            cosmetics.insert("enableProfileCosmetics".to_string(), v);
        }
        if let Some(v) = cosmetics.remove("animate_cosmetics_on_hover_only") {
            cosmetics.insert("animateCosmeticsOnHoverOnly".to_string(), v);
        }
        for value in cosmetics.values() {
            if !value.is_boolean() {
                return Err("Configuração de cosméticos inválida");
            }
        }
    }
    if let Some(browser) = object.get("browser") {
        let browser = browser
            .as_object()
            .ok_or("Configuração de browser inválida")?;
        if browser.keys().any(|key| {
            !matches!(
                key.as_str(),
                "enabled" | "executablePath" | "cdpUrl" | "flaresolverrUrl"
            )
        }) {
            return Err("Configuração de browser desconhecida");
        }
        for (key, value) in browser {
            match key.as_str() {
                "enabled" if !value.is_boolean() => {
                    return Err("Configuração de browser inválida")
                }
                "executablePath" | "cdpUrl" | "flaresolverrUrl" if !value.is_string() => {
                    return Err("Configuração de browser inválida")
                }
                _ => {}
            }
        }
    }
    if let Some(content) = object.get("content") {
        let content = content
            .as_object()
            .ok_or("Configuração de conteúdo inválida")?;
        if content.keys().any(|key| {
            !matches!(
                key.as_str(),
                "hideAdultContent" | "preferredAudio" | "enableStreaming"
            )
        }) {
            return Err("Configuração de conteúdo desconhecida");
        }
        for (key, value) in content {
            match key.as_str() {
                "preferredAudio" => {
                    if !value
                        .as_str()
                        .is_some_and(|value| matches!(value, "sub" | "dub" | "auto"))
                    {
                        return Err("Áudio preferido inválido");
                    }
                }
                _ if !value.is_boolean() => return Err("Configuração booleana inválida"),
                _ => {}
            }
        }
    }
    if let Some(playback) = object.get("playback") {
        let playback = playback
            .as_object()
            .ok_or("Configuração de playback inválida")?;
        for (key, value) in playback {
            match key.as_str() {
                "autoplay"
                | "trailerPreviews"
                | "exponentialVolume"
                | "autoplayNext"
                | "skipFillers"
                | "autoResumeOnFocus"
                | "miniplayerEnabled"
                | "backToMiniplayer"
                | "quickSkip85sEnabled"
                | "wheelVolumeEnabled"
                | "doubleClickFullscreenEnabled"
                | "rememberTrackLanguages"
                | "subtitleDelayEnabled"
                | "screenShareMode" => {
                    if !value.is_boolean() {
                        return Err("Configuração de playback inválida");
                    }
                }
                "autoplayCountdownSec" => {
                    if !value.as_u64().is_some_and(|v| v <= 30) {
                        return Err("Contagem de autoplay inválida");
                    }
                }
                "onWindowBlurAction" => {
                    if !value
                        .as_str()
                        .is_some_and(|v| matches!(v, "none" | "pause" | "pip"))
                    {
                        return Err("Ação ao perder foco inválida");
                    }
                }
                "preferredAudioLang" | "preferredSubtitleLang" => {
                    if !value.as_str().is_some_and(|v| v.len() <= 32) {
                        return Err("Idioma preferido inválido");
                    }
                }
                _ => return Err("Configuração de playback desconhecida"),
            }
        }
    }
    Ok(patch)
}

fn bool_setting(primary: Option<&Value>, legacy: Option<&Value>, fallback: bool) -> bool {
    primary
        .and_then(Value::as_bool)
        .or_else(|| legacy.and_then(Value::as_bool))
        .unwrap_or(fallback)
}

fn normalized_torrent(value: &Value) -> Option<Value> {
    let provider = value
        .pointer("/torrent/provider")
        .and_then(Value::as_str)
        .filter(|provider| matches!(*provider, "nekobt" | "nyaa"))?;
    let fallback_enabled = value
        .pointer("/torrent/fallback/enabled")
        .and_then(Value::as_bool)
        .unwrap_or(provider == "nekobt");
    Some(json!({
        "provider": provider,
        "fallback": { "provider": "nyaa", "enabled": fallback_enabled }
    }))
}

fn deep_merge(base: &mut Value, patch: Value) {
    match (base, patch) {
        (Value::Object(base_map), Value::Object(patch_map)) => {
            for (key, patch_value) in patch_map {
                match base_map.get_mut(&key) {
                    Some(base_value) => deep_merge(base_value, patch_value),
                    None => {
                        base_map.insert(key, patch_value);
                    }
                }
            }
        }
        (base_slot, patch_value) => *base_slot = patch_value,
    }
}

async fn clear_temporary_cache(state: &CoreState) -> anyhow::Result<Value> {
    let cache = CacheManager::global();
    let paths = cache.paths();
    // Do not delete downloads, an active HLS session, or PINNED library metadata/images.
    let cleared_meta =
        crate::infra::external::metadata_cache::clear_temporary_metadata_in_pool(&state.db_pool)
            .await
            .unwrap_or(0);
    let (removed_images, image_freed_bytes) =
        crate::infra::image_cache::clear_temporary_images_in_pool(&state.db_pool)
            .await
            .unwrap_or((0, 0));

    let targets = temporary_cache_targets(paths);
    let before = targets
        .iter()
        .filter_map(|path| dir_size(path.clone()))
        .sum::<u64>();
    let clear_targets = targets.clone();
    tokio::task::spawn_blocking(move || {
        for target in &clear_targets {
            clear_dir_contents(target)?;
        }
        Ok::<(), anyhow::Error>(())
    })
    .await??;
    sqlx::query("DELETE FROM app_cache")
        .execute(&state.db_pool)
        .await?;
    state.source_manager.clear_runtime_cache(None).await;
    let after = targets
        .iter()
        .filter_map(|path| dir_size(path.clone()))
        .sum::<u64>();
    let freed = before.saturating_sub(after).saturating_add(image_freed_bytes);
    Ok(json!({
        "freedBytes": freed,
        "clearedMetadata": cleared_meta,
        "removedImages": removed_images,
        "pinnedPreserved": true,
    }))
}

fn temporary_cache_targets(paths: &CachePaths) -> Vec<PathBuf> {
    vec![
        paths.base.join("metadata"),
        paths.base.join("tmdb"),
        paths.base.join("direct"),
        paths.tmp.clone(),
    ]
}

async fn clear_local_data_kind(state: &CoreState, kind: &str) -> anyhow::Result<Value> {
    let profile_id = state.profile_manager.active_profile_id().await;
    let affected = match kind {
        "history" => sqlx::query("DELETE FROM watch_progress WHERE profile_id = ?")
            .bind(&profile_id)
            .execute(&state.db_pool)
            .await?
            .rows_affected(),
        "favorites" => sqlx::query(
            "UPDATE library_items
             SET is_favorite = 0,
                 status = CASE WHEN status = 'favorite' THEN 'watching' ELSE status END
             WHERE profile_id = ? AND (is_favorite = 1 OR status = 'favorite')",
        )
        .bind(&profile_id)
        .execute(&state.db_pool)
        .await?
        .rows_affected(),
        "library" => {
            let library = sqlx::query("DELETE FROM library_items WHERE profile_id = ?")
                .bind(&profile_id)
                .execute(&state.db_pool)
                .await?
                .rows_affected();
            let progress = sqlx::query("DELETE FROM watch_progress WHERE profile_id = ?")
                .bind(&profile_id)
                .execute(&state.db_pool)
                .await?
                .rows_affected();
            library + progress
        }
        other => anyhow::bail!("Tipo de dado local desconhecido: {}", other),
    };
    Ok(json!({ "kind": kind, "affected": affected }))
}

fn open_path_on_host(path: &std::path::Path) -> anyhow::Result<()> {
    fs::create_dir_all(path)?;
    #[cfg(windows)]
    {
        crate::process::std_command_no_window("explorer.exe")
            .arg(path)
            .spawn()?;
    }
    #[cfg(target_os = "macos")]
    Command::new("open").arg(path).spawn()?;
    #[cfg(all(unix, not(target_os = "macos")))]
    Command::new("xdg-open").arg(path).spawn()?;
    Ok(())
}

fn clear_dir_contents(path: &std::path::Path) -> anyhow::Result<()> {
    if !path.exists() {
        fs::create_dir_all(path)?;
        return Ok(());
    }
    if !path.is_dir() {
        anyhow::bail!("Caminho de cache não é diretório: {}", path.display());
    }
    for entry in fs::read_dir(path)? {
        let child = entry?.path();
        if child.is_dir() {
            fs::remove_dir_all(child)?;
        } else {
            fs::remove_file(child)?;
        }
    }
    Ok(())
}

fn dir_size(path: PathBuf) -> Option<u64> {
    if !path.exists() {
        return Some(0);
    }
    if path.is_file() {
        return fs::metadata(path).ok().map(|metadata| metadata.len());
    }
    let mut total = 0u64;
    for entry in fs::read_dir(path).ok()? {
        total = total.saturating_add(dir_size(entry.ok()?.path())?);
    }
    Some(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_settings_are_reduced_to_consumed_fields() {
        let normalized = normalize_settings(&json!({
            "hideNsfw": false,
            "preferredAudio": "dub",
            "enableDirectStream": true,
            "playback": { "defaultQuality": "2160", "autoplay": false, "torrentDirectStream": true }
        }));
        assert_eq!(
            normalized.pointer("/content/hideAdultContent"),
            Some(&json!(false))
        );
        assert_eq!(
            normalized.pointer("/content/preferredAudio"),
            Some(&json!("dub"))
        );
        assert!(normalized
            .pointer("/playback/torrentDirectStream")
            .is_none());
        assert!(normalized.pointer("/playback/defaultQuality").is_none());
    }

    #[test]
    fn settings_patch_rejects_placeholder_fields() {
        assert!(validated_settings_patch(json!({
            "playback": { "hlsBufferSize": 48 }
        }))
        .is_err());
        assert!(validated_settings_patch(json!({
            "playback": { "torrentDirectStream": true }
        }))
        .is_err());
    }

    #[test]
    fn old_install_without_torrent_keeps_nyaa_migration_available() {
        assert!(normalized_torrent(&json!({ "autoplay": true })).is_none());
    }

    #[test]
    fn playback_ux_settings_validate_and_normalize() {
        assert!(validated_settings_patch(json!({
            "playback": {
                "exponentialVolume": true,
                "autoplayNext": true,
                "autoplayCountdownSec": 5,
                "skipFillers": true,
                "onWindowBlurAction": "pip",
                "autoResumeOnFocus": true,
                "miniplayerEnabled": true,
                "backToMiniplayer": true,
                "quickSkip85sEnabled": true,
                "wheelVolumeEnabled": true,
                "doubleClickFullscreenEnabled": true,
                "rememberTrackLanguages": true,
                "preferredAudioLang": "jpn",
                "preferredSubtitleLang": "por",
                "subtitleDelayEnabled": true,
                "screenShareMode": true
            }
        }))
        .is_ok());

        assert!(validated_settings_patch(json!({
            "playback": { "onWindowBlurAction": "minimize" }
        }))
        .is_err());
        assert!(validated_settings_patch(json!({
            "playback": { "autoplayCountdownSec": 60 }
        }))
        .is_err());

        let normalized = normalize_settings(&json!({
            "playback": {
                "autoplayCountdownSec": 99,
                "onWindowBlurAction": "invalid",
                "preferredAudioLang": "  jpn  "
            }
        }));
        assert_eq!(
            normalized.pointer("/playback/autoplayCountdownSec"),
            Some(&json!(30))
        );
        assert_eq!(
            normalized.pointer("/playback/onWindowBlurAction"),
            Some(&json!("pip"))
        );
        assert_eq!(
            normalized.pointer("/playback/preferredAudioLang"),
            Some(&json!("jpn"))
        );
    }
}

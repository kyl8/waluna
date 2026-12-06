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
        .route("/settings/reset", post(reset_settings))
        .route("/storage/open", post(open_path))
        .route("/cache/info", get(get_cache_info))
        .route("/cache/clear", post(clear_cache))
        .route("/maintenance/local-data", post(clear_local_data))
        .with_state(state)
}

async fn get_settings(State(state): State<CoreState>) -> impl IntoResponse {
    Json(json!({ "ok": true, "data": load_settings_value(&state).await }))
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
        Ok(_) => Json(json!({ "ok": true, "data": current })).into_response(),
        Err(error) => Json(json!({ "ok": false, "error": error.to_string() })).into_response(),
    }
}

async fn reset_settings(State(state): State<CoreState>) -> impl IntoResponse {
    let mut next = default_settings();
    if let Some(torrent) = normalized_torrent(&load_settings_value(&state).await) {
        next["torrent"] = torrent;
    }
    match persist_settings_value(&state, &next).await {
        Ok(_) => Json(json!({ "ok": true, "data": next })).into_response(),
        Err(error) => Json(json!({ "ok": false, "error": error.to_string() })).into_response(),
    }
}

async fn get_cache_info(State(state): State<CoreState>) -> impl IntoResponse {
    let cache = CacheManager::global();
    let paths = cache.paths();
    let targets = temporary_cache_targets(paths);
    let total_size_bytes =
        tokio::task::spawn_blocking(move || targets.into_iter().filter_map(dir_size).sum::<u64>())
            .await
            .unwrap_or(0);
    Json(json!({
        "ok": true,
        "data": {
            "baseDir": paths.base.clone(),
            "dataDir": state.paths.data_dir,
            "totalSizeBytes": total_size_bytes,
        }
    }))
}

async fn open_path(
    State(state): State<CoreState>,
    Json(payload): Json<OpenPathRequest>,
) -> impl IntoResponse {
    let path = match payload.kind.as_str() {
        "cache" => state.paths.cache_dir.clone(),
        "data" => state.paths.data_dir.clone(),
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

pub(crate) fn default_settings() -> Value {
    json!({
        "content": {
            "hideAdultContent": true,
            "preferredAudio": "sub",
            "enableStreaming": false,
        },
        "playback": {
            "autoplay": true,
            "trailerPreviews": true,
            "torrentDirectStream": false,
        },
        "torrent": {
            "provider": "nekobt",
            "fallback": { "provider": "nyaa", "enabled": true }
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
    let direct_stream = bool_setting(
        input.pointer("/playback/torrentDirectStream"),
        input.get("enableDirectStream"),
        false,
    );

    json!({
        "content": {
            "hideAdultContent": hide_adult,
            "preferredAudio": preferred_audio,
            "enableStreaming": enable_streaming,
        },
        "playback": {
            "autoplay": autoplay,
            "trailerPreviews": trailer_previews,
            "torrentDirectStream": direct_stream,
        },
        "torrent": normalized_torrent(input).unwrap_or_else(|| defaults["torrent"].clone()),
    })
}

fn validated_settings_patch(patch: Value) -> Result<Value, &'static str> {
    let object = patch
        .as_object()
        .ok_or("A configuração enviada precisa ser um objeto")?;
    if object
        .keys()
        .any(|key| !matches!(key.as_str(), "content" | "playback"))
    {
        return Err("Configuração desconhecida");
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
        if playback.keys().any(|key| {
            !matches!(
                key.as_str(),
                "autoplay" | "trailerPreviews" | "torrentDirectStream"
            )
        }) {
            return Err("Configuração de playback desconhecida");
        }
        if playback.values().any(|value| !value.is_boolean()) {
            return Err("Configuração de playback inválida");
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
    // Do not delete downloads or an active HLS session from Settings.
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
    Ok(json!({ "freedBytes": before.saturating_sub(after) }))
}

fn temporary_cache_targets(paths: &CachePaths) -> Vec<PathBuf> {
    vec![
        paths.base.join("metadata"),
        paths.base.join("tmdb"),
        paths.base.join("images"),
        paths.base.join("direct"),
        paths.subtitles.clone(),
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
            "playback": { "defaultQuality": "2160", "autoplay": false }
        }));
        assert_eq!(
            normalized.pointer("/content/hideAdultContent"),
            Some(&json!(false))
        );
        assert_eq!(
            normalized.pointer("/content/preferredAudio"),
            Some(&json!("dub"))
        );
        assert_eq!(
            normalized.pointer("/playback/torrentDirectStream"),
            Some(&json!(true))
        );
        assert!(normalized.pointer("/playback/defaultQuality").is_none());
    }

    #[test]
    fn settings_patch_rejects_placeholder_fields() {
        assert!(validated_settings_patch(json!({
            "playback": { "hlsBufferSize": 48 }
        }))
        .is_err());
    }

    #[test]
    fn old_install_without_torrent_keeps_nyaa_migration_available() {
        assert!(normalized_torrent(&json!({ "autoplay": true })).is_none());
    }
}

//! Endpoints HTTP para gerenciar plugins Lua via UI.
//!
//! - `GET    /plugins`               -> lista plugins
//! - `POST   /plugins/reload`        -> recarrega manifestos
//! - `GET    /plugins/:id`           -> detalhe de um plugin
//! - `POST   /plugins/:id/enable`    -> seta `enabled = true` no manifest
//! - `POST   /plugins/:id/disable`   -> seta `enabled = false` no manifest
//! - `GET    /plugins/:id/logs`      -> ultimas N linhas do log
//! - `GET    /plugins/:id/storage`   -> arquivos JSON do plugin
//! - `POST   /plugins/:id/test-hook` -> roda hook manualmente
//! - `POST   /plugins/:id/schedules/:schedule_id/run` -> roda schedule agora

use std::path::{Component, Path as FsPath, PathBuf};

use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::plugins::{PluginContext, PluginManager};

pub fn plugins_router(manager: PluginManager) -> Router {
    Router::new()
        .route("/", get(list_plugins).post(create_unsupported))
        .route("/reload", post(reload_plugins))
        .route("/ui", get(get_plugin_ui_slots))
        .route("/skip-segments", get(get_skip_segments))
        .route("/context/update", post(context_update))
        .route("/playback/prepare", post(playback_prepare))
        .route("/:id/avatars/*path", get(get_plugin_avatar_asset))
        .route("/:id/banners/*path", get(get_plugin_banner_asset))
        .route("/:id/assets/*path", get(get_plugin_asset))
        .route("/:id/view/*path", get(get_plugin_view_asset))
        .route("/:id/trigger", post(trigger_plugin_action))
        .route("/:id", get(get_plugin))
        .route("/:id/enable", post(enable_plugin))
        .route("/:id/disable", post(disable_plugin))
        .route("/:id/approve", post(approve_plugin))
        .route("/:id/logs", get(get_plugin_logs).delete(clear_plugin_logs))
        .route(
            "/:id/storage",
            get(get_plugin_storage).delete(clear_plugin_storage),
        )
        .route("/:id/storage/:key", delete(delete_plugin_storage_key))
        .route(
            "/:id/settings",
            get(get_plugin_settings).put(save_plugin_settings),
        )
        .route("/:id/schedules/:schedule_id/run", post(run_schedule))
        .route("/:id/test-hook", post(test_hook))
        .with_state(manager)
}

fn plugin_to_payload(manager: &PluginManager, plugin: &crate::plugins::LoadedPlugin) -> Value {
    let mem_logs =
        crate::infra::extension_logs::global_extension_logs().count("plugin", &plugin.manifest.id);
    let file_has_logs = std::fs::metadata(&plugin.log_path)
        .map(|meta| meta.len() > 0)
        .unwrap_or(false);
    let has_logs = mem_logs > 0 || file_has_logs || plugin.last_error.is_some();
    json!({
        "id": plugin.manifest.id,
        "name": plugin.manifest.name,
        "version": plugin.manifest.version,
        "description": plugin.manifest.description,
        "author": plugin.manifest.author,
        "enabled": plugin.manifest.enabled,
        "runtimeStatus": plugin.runtime_status,
        "lastError": plugin.last_error,
        "hasLogs": has_logs,
        "permissions": plugin.manifest.permissions,
        "permissionsHash": plugin.manifest.permissions_hash(),
        "platforms": plugin.manifest.platforms,
        "priority": plugin.manifest.priority,
        "allow": plugin.manifest.allow,
        "unsafeFlags": plugin.manifest.unsafe_flags,
        "hooks": plugin.manifest.hooks,
        "entry": plugin.manifest.entry,
        "pluginDir": plugin.plugin_dir,
        "entryPath": plugin.entry_path,
        "storagePath": plugin.storage_dir,
        "logPath": plugin.log_path,
        "schedules": manager.plugin_schedule_statuses(&plugin.manifest.id),
    })
}

async fn list_plugins(State(manager): State<PluginManager>) -> impl IntoResponse {
    let plugins = manager.list_plugins().await;
    let data: Vec<Value> = plugins
        .iter()
        .map(|plugin| plugin_to_payload(&manager, plugin))
        .collect();
    Json(json!({ "ok": true, "data": data }))
}

async fn create_unsupported() -> impl IntoResponse {
    (
        axum::http::StatusCode::METHOD_NOT_ALLOWED,
        Json(json!({
            "ok": false,
            "error": "criacao remota de plugins nao suportada nesta versao",
        })),
    )
}

async fn reload_plugins(State(manager): State<PluginManager>) -> impl IntoResponse {
    let report = manager.load_installed().await;
    Json(json!({
        "ok": true,
        "loaded": report.loaded,
        "disabled": report.disabled,
        "failed": report.failed,
        "errors": report.errors,
    }))
}

async fn get_plugin(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match manager.get_plugin(&id).await {
        Some(plugin) => Json(json!({ "ok": true, "data": plugin_to_payload(&manager, &plugin) }))
            .into_response(),
        None => not_found(&id),
    }
}

async fn get_plugin_avatar_asset(
    State(manager): State<PluginManager>,
    Path((id, path)): Path<(String, String)>,
    headers: HeaderMap,
) -> impl IntoResponse {
    get_plugin_file_asset(manager, id, "avatars", path, headers).await
}

async fn get_plugin_banner_asset(
    State(manager): State<PluginManager>,
    Path((id, path)): Path<(String, String)>,
    headers: HeaderMap,
) -> impl IntoResponse {
    get_plugin_file_asset(manager, id, "banners", path, headers).await
}

async fn get_plugin_asset(
    State(manager): State<PluginManager>,
    Path((id, path)): Path<(String, String)>,
    headers: HeaderMap,
) -> impl IntoResponse {
    get_plugin_file_asset(manager, id, "assets", path, headers).await
}

async fn get_plugin_file_asset(
    manager: PluginManager,
    id: String,
    asset_dir: &str,
    path: String,
    headers: HeaderMap,
) -> axum::response::Response {
    let Some(plugin) = manager.get_plugin(&id).await else {
        return not_found(&id);
    };
    if !plugin.manifest.enabled {
        return not_found(&id);
    }

    let Some(asset_path) = safe_plugin_asset_path(&path) else {
        return bad_request("invalid plugin asset path");
    };

    let file_path = plugin.plugin_dir.join(asset_dir).join(asset_path);
    let content_type = content_type_for_asset(&file_path);
    let cache_control = "public, max-age=2592000, immutable";
    let etag = plugin_asset_etag(&file_path).await;
    if let Some(ref tag) = etag {
        if headers
            .get(header::IF_NONE_MATCH)
            .and_then(|value| value.to_str().ok())
            .map(|value| value == tag)
            .unwrap_or(false)
        {
            return axum::response::Response::builder()
                .status(StatusCode::NOT_MODIFIED)
                .header(header::CACHE_CONTROL, cache_control)
                .header(header::ETAG, tag)
                .body(Body::empty())
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
    }
    let bytes = match tokio::fs::read(&file_path).await {
        Ok(bytes) => bytes,
        Err(_) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({
                    "ok": false,
                    "error": "plugin asset not found",
                })),
            )
                .into_response();
        }
    };

    axum::response::Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, cache_control)
        .header(
            header::ETAG,
            etag.unwrap_or_else(|| "\"waluna-plugin-asset\"".to_string()),
        )
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn plugin_asset_etag(file_path: &FsPath) -> Option<String> {
    let metadata = tokio::fs::metadata(file_path).await.ok()?;
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    Some(format!("\"{}-{}\"", metadata.len(), modified))
}

async fn get_plugin_view_asset(
    State(manager): State<PluginManager>,
    Path((id, path)): Path<(String, String)>,
) -> axum::response::Response {
    let Some(plugin) = manager.get_plugin(&id).await else {
        return not_found(&id);
    };
    if !plugin.manifest.enabled {
        return not_found(&id);
    }
    let requested = FsPath::new(&path);
    if requested.as_os_str().is_empty()
        || requested.is_absolute()
        || requested
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return bad_request("invalid plugin view path");
    }
    let ext = requested
        .extension()
        .and_then(|v| v.to_str())
        .map(|v| v.to_ascii_lowercase())
        .unwrap_or_default();
    if matches!(ext.as_str(), "lua" | "luau")
        || path.eq_ignore_ascii_case("plugin.json")
        || path.eq_ignore_ascii_case("plugin.db")
    {
        return (StatusCode::FORBIDDEN, "forbidden plugin view file").into_response();
    }
    let file_path = plugin.plugin_dir.join(requested);
    let Ok(bytes) = tokio::fs::read(&file_path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let content_type = content_type_for_asset(&file_path);
    axum::response::Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'; object-src 'none'; frame-ancestors 'self' http://localhost:* http://127.0.0.1:* tauri://localhost https://tauri.localhost",
        )
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn get_skip_segments(State(manager): State<PluginManager>) -> impl IntoResponse {
    let segments = manager
        .services()
        .player_state
        .as_ref()
        .map(|p| p.list_skip_segments())
        .unwrap_or_default();
    Json(json!({ "ok": true, "data": segments }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TriggerPluginRequest {
    #[serde(default)]
    hook: Option<String>,
    #[serde(default)]
    event: Option<String>,
    #[serde(default)]
    payload: Option<Value>,
    #[serde(default)]
    anime: Option<Value>,
    #[serde(default)]
    episode: Option<Value>,
}

async fn trigger_plugin_action(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
    Json(body): Json<TriggerPluginRequest>,
) -> impl IntoResponse {
    let hook = body
        .hook
        .or(body.event)
        .unwrap_or_else(|| "on_ui_action".to_string());
    let mut ctx = PluginContext::default_for_test();
    ctx.anime = body.anime;
    ctx.episode = body.episode;
    let payload = body.payload.unwrap_or_else(|| json!({}));
    match manager.execute_test_hook(&id, &hook, ctx, payload).await {
        Ok(result) => Json(json!({ "ok": true, "pluginId": id, "hook": hook, "result": result }))
            .into_response(),
        Err(err) => Json(json!({ "ok": false, "pluginId": id, "hook": hook, "error": err }))
            .into_response(),
    }
}

async fn get_plugin_ui_slots(State(manager): State<PluginManager>) -> impl IntoResponse {
    let Some(registry) = manager.services().ui_registry.as_ref() else {
        return Json(json!({
            "ok": true,
            "count": 0,
            "data": Vec::<Value>::new(),
            "settings": Vec::<Value>::new(),
            "styles": Vec::<Value>::new(),
            "views": Vec::<Value>::new(),
            "state": {},
        }))
        .into_response();
    };
    let (slots, settings, styles, views, state) = tokio::join!(
        registry.list_slots(),
        registry.list_settings_schemas(),
        registry.list_styles(),
        registry.list_views(),
        registry.list_state(),
    );
    Json(json!({
        "ok": true,
        "count": slots.len(),
        "data": slots,
        "settings": settings,
        "styles": styles,
        "views": views,
        "state": state,
    }))
    .into_response()
}

async fn get_plugin_settings(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match manager.get_plugin_settings(&id).await {
        Ok((schema, values)) => Json(json!({
            "ok": true,
            "pluginId": id,
            "schema": schema,
            "values": values,
        }))
        .into_response(),
        Err(err) => bad_request(err),
    }
}

async fn save_plugin_settings(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let values = body.get("values").cloned().unwrap_or(body);
    match manager.save_plugin_settings(&id, values).await {
        Ok((schema, saved)) => Json(json!({
            "ok": true,
            "pluginId": id,
            "schema": schema,
            "values": saved,
        }))
        .into_response(),
        Err(err) => bad_request(err),
    }
}

async fn enable_plugin(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match manager.set_plugin_enabled(&id, true).await {
        Ok(plugin) => Json(json!({ "ok": true, "data": plugin_to_payload(&manager, &plugin) }))
            .into_response(),
        Err(err) => bad_request(err),
    }
}

async fn disable_plugin(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match manager.set_plugin_enabled(&id, false).await {
        Ok(plugin) => Json(json!({ "ok": true, "data": plugin_to_payload(&manager, &plugin) }))
            .into_response(),
        Err(err) => bad_request(err),
    }
}

async fn approve_plugin(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match manager.approve_plugin(&id).await {
        Ok(plugin) => Json(json!({ "ok": true, "data": plugin_to_payload(&manager, &plugin) }))
            .into_response(),
        Err(err) => bad_request(err),
    }
}

#[derive(Debug, Deserialize)]
struct LogQuery {
    #[serde(default)]
    lines: Option<usize>,
}

async fn get_plugin_logs(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
    Query(params): Query<LogQuery>,
) -> impl IntoResponse {
    let cfg = manager.config();
    let max = params
        .lines
        .unwrap_or(cfg.log_default_lines)
        .clamp(1, cfg.log_max_lines);
    match manager.read_plugin_log_tail(&id, max) {
        Ok(lines) => {
            let parsed: Vec<Value> = lines
                .iter()
                .map(|line| {
                    serde_json::from_str::<Value>(line).unwrap_or_else(|_| json!({ "raw": line }))
                })
                .collect();
            Json(json!({
                "ok": true,
                "pluginId": id,
                "count": parsed.len(),
                "data": parsed,
            }))
            .into_response()
        }
        Err(err) => bad_request(err),
    }
}

async fn get_plugin_storage(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match manager.list_plugin_storage(&id) {
        Ok(items) => {
            let entries: Vec<Value> = items
                .into_iter()
                .map(|(key, value)| json!({ "key": key, "value": value }))
                .collect();
            Json(json!({
                "ok": true,
                "pluginId": id,
                "count": entries.len(),
                "data": entries,
            }))
            .into_response()
        }
        Err(err) => bad_request(err),
    }
}

async fn clear_plugin_logs(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    crate::infra::extension_logs::global_extension_logs().clear("plugin", &id);
    match manager.clear_plugin_logs(&id) {
        Ok(()) => Json(json!({ "ok": true, "pluginId": id })).into_response(),
        Err(err) => bad_request(err),
    }
}

async fn clear_plugin_storage(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match manager.delete_plugin_storage(&id, None) {
        Ok(removed) => {
            Json(json!({ "ok": true, "pluginId": id, "removed": removed })).into_response()
        }
        Err(err) => bad_request(err),
    }
}

async fn delete_plugin_storage_key(
    State(manager): State<PluginManager>,
    Path((id, key)): Path<(String, String)>,
) -> impl IntoResponse {
    match manager.delete_plugin_storage(&id, Some(&key)) {
        Ok(removed) => {
            Json(json!({ "ok": true, "pluginId": id, "key": key, "removed": removed }))
                .into_response()
        }
        Err(err) => bad_request(err),
    }
}

async fn run_schedule(
    State(manager): State<PluginManager>,
    Path((id, schedule_id)): Path<(String, String)>,
) -> impl IntoResponse {
    match manager.run_plugin_schedule(&id, &schedule_id).await {
        Ok(result) => Json(json!({
            "ok": true,
            "pluginId": id,
            "scheduleId": schedule_id,
            "result": result,
        }))
        .into_response(),
        Err(err) => bad_request(err),
    }
}

#[derive(Debug, Deserialize)]
struct TestHookPayload {
    hook: String,
    #[serde(default)]
    ctx: Option<Value>,
    #[serde(default)]
    payload: Option<Value>,
}

async fn test_hook(
    State(manager): State<PluginManager>,
    Path(id): Path<String>,
    Json(body): Json<TestHookPayload>,
) -> impl IntoResponse {
    let ctx = match body.ctx {
        // Sem ctx do cliente: usa o ctx default do PluginContext.
        None => PluginContext::default_for_test(),
        // Com ctx parcial/completo: faz merge com o default antes de
        // desserializar, para o cliente poder mandar `{}` ou apenas
        // `{ "anime": { "title": "..." } }` sem precisar repetir `app`.
        Some(value) => match merge_partial_ctx(value) {
            Ok(ctx) => ctx,
            Err(err) => {
                return bad_request(format!("invalid ctx: {}", err));
            }
        },
    };
    let payload = body.payload.unwrap_or_else(|| json!({ "hook": body.hook }));
    match manager
        .execute_test_hook(&id, &body.hook, ctx, payload)
        .await
    {
        Ok(result) => Json(json!({
            "ok": true,
            "pluginId": id,
            "hook": body.hook,
            "result": result,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "pluginId": id,
            "hook": body.hook,
            "error": err,
        }))
        .into_response(),
    }
}

/// Recebe estado do player/página do frontend e dispara hooks correspondentes.
///
/// `POST /plugins/context/update`
///
/// Body:
/// ```json
/// {
///   "type": "playback:timeupdate",
///   "playback": { "currentTime": 123.4, "duration": 1440, "paused": false, ... },
///   "anime": { "title": "...", ... },
///   "episode": { "number": 12, ... },
///   "stream": { "type": "hls", ... },
///   "page": { "route": "/watch/...", ... }
/// }
/// ```
fn deserialize_present_value<'de, D>(deserializer: D) -> Result<Option<Value>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Value::deserialize(deserializer).map(Some)
}

#[derive(Debug, Deserialize)]
struct ContextUpdatePayload {
    #[serde(rename = "type", default)]
    event_type: Option<String>,
    #[serde(default, deserialize_with = "deserialize_present_value")]
    playback: Option<Value>,
    #[serde(default, deserialize_with = "deserialize_present_value")]
    anime: Option<Value>,
    #[serde(default, deserialize_with = "deserialize_present_value")]
    episode: Option<Value>,
    #[serde(default, deserialize_with = "deserialize_present_value")]
    stream: Option<Value>,
    #[serde(default, deserialize_with = "deserialize_present_value")]
    page: Option<Value>,
}

async fn context_update(
    State(manager): State<PluginManager>,
    Json(body): Json<ContextUpdatePayload>,
) -> impl IntoResponse {
    let provider = match manager.services().player_state.as_ref() {
        Some(p) => p.clone(),
        None => {
            return Json(json!({ "ok": false, "error": "player state provider not available" }))
                .into_response();
        }
    };

    // Atualizar campos individuais no provider
    if let Some(playback) = &body.playback {
        provider.update_playback(playback.clone());
    }
    if let Some(anime) = &body.anime {
        provider.update_anime(anime.clone());
    }
    if let Some(episode) = &body.episode {
        provider.update_episode(episode.clone());
    }
    if let Some(stream) = &body.stream {
        provider.update_stream(stream.clone());
    }
    if let Some(page) = &body.page {
        provider.update_page(page.clone());
    }

    let mut payload = json!({
        "type": body.event_type,
        "playback": body.playback,
        "anime": body.anime,
        "episode": body.episode,
        "stream": body.stream,
        "page": body.page,
    });

    if body.event_type.as_deref() == Some("playback:start")
        && manager.hook_bus().has_interceptors("filter_playback")
    {
        let mut ctx = PluginContext::default_for_test();
        ctx.player = body.playback.clone();
        ctx.anime = body.anime.clone();
        ctx.episode = body.episode.clone();
        ctx.stream = body.stream.clone();
        match manager
            .hook_bus()
            .intercept(
                "filter_playback",
                ctx,
                payload.clone(),
                crate::plugins::hook_bus::DEFAULT_INTERCEPT_TIMEOUT_MS,
            )
            .await
        {
            crate::plugins::InterceptResult::Continue(next) => {
                if let Some(segs) = next.get("skipSegments").cloned() {
                    if let Ok(parsed) =
                        serde_json::from_value::<Vec<crate::plugins::services::SkipSegment>>(segs)
                    {
                        provider.set_skip_segments("filter_playback", parsed);
                    }
                }
                payload = next;
            }
            crate::plugins::InterceptResult::Cancelled => {
                return Json(json!({ "ok": false, "cancelled": true })).into_response();
            }
        }
    }

    // Disparar hook somente se houver algum plugin habilitado inscrito (ou consumidor no bus).
    if let Some(event_type) = &body.event_type {
        let hook_name = event_type_to_hook(event_type);
        if manager.has_hook_subscriber(&hook_name).await || manager.hook_bus().receiver_count() > 0 {
            let mut ctx = PluginContext::default_for_test();
            ctx.player = payload.get("playback").cloned();
            ctx.anime = payload.get("anime").cloned();
            ctx.episode = payload.get("episode").cloned();
            ctx.stream = payload.get("stream").cloned();

            tokio::spawn({
                let manager = manager.clone();
                let payload = payload.clone();
                async move {
                    manager.emit_hook(&hook_name, ctx, payload).await;
                }
            });
        }
    }

    Json(json!({ "ok": true, "data": payload })).into_response()
}

async fn playback_prepare(
    State(manager): State<PluginManager>,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let mut ctx = PluginContext::default_for_test();
    ctx.anime = body.get("anime").cloned();
    ctx.episode = body.get("episode").cloned();
    ctx.stream = body.get("stream").cloned();
    match manager
        .hook_bus()
        .intercept(
            "filter_playback",
            ctx,
            body,
            crate::plugins::hook_bus::DEFAULT_INTERCEPT_TIMEOUT_MS,
        )
        .await
    {
        crate::plugins::InterceptResult::Continue(data) => {
            if let (Some(provider), Some(segs)) = (
                manager.services().player_state.as_ref(),
                data.get("skipSegments").cloned(),
            ) {
                if let Ok(parsed) =
                    serde_json::from_value::<Vec<crate::plugins::services::SkipSegment>>(segs)
                {
                    provider.set_skip_segments("filter_playback", parsed);
                }
            }
            Json(json!({ "ok": true, "cancelled": false, "data": data })).into_response()
        }
        crate::plugins::InterceptResult::Cancelled => {
            Json(json!({ "ok": false, "cancelled": true })).into_response()
        }
    }
}

/// Mapeia event_type do frontend para nome de hook Lua.
fn event_type_to_hook(event_type: &str) -> String {
    match event_type {
        "playback:start" => "on_stream_started".to_string(),
        "playback:pause" => "on_player_pause".to_string(),
        "playback:resume" => "on_player_resume".to_string(),
        "playback:ended" => "on_player_ended".to_string(),
        "playback:seek" => "on_player_seek".to_string(),
        "playback:timeupdate" => "on_player_timeupdate".to_string(),
        "playback:episode_changed" => "on_episode_change".to_string(),
        "playback:track_changed" => "on_player_track_changed".to_string(),
        "playback:speed_changed" => "on_player_speed_changed".to_string(),
        "page:changed" => "on_page_changed".to_string(),
        "profile:changed" => "on_profile_changed".to_string(),
        "library:updated" => "on_library_updated".to_string(),
        "download:started" => "on_download_started".to_string(),
        "download:progress" => "on_download_progress".to_string(),
        "download:finished" => "on_download_finished".to_string(),
        "source:enabled" => "on_source_enabled".to_string(),
        "settings:changed" => "on_settings_changed".to_string(),
        _ => format!("on_{}", event_type.replace(':', "_")),
    }
}

fn not_found(id: &str) -> axum::response::Response {
    (
        axum::http::StatusCode::NOT_FOUND,
        Json(json!({
            "ok": false,
            "error": format!("plugin '{}' not found", id),
        })),
    )
        .into_response()
}

fn bad_request(err: impl Into<String>) -> axum::response::Response {
    (
        axum::http::StatusCode::BAD_REQUEST,
        Json(json!({
            "ok": false,
            "error": err.into(),
        })),
    )
        .into_response()
}

fn safe_plugin_asset_path(path: &str) -> Option<PathBuf> {
    let requested = FsPath::new(path);
    if requested.as_os_str().is_empty()
        || requested.is_absolute()
        || requested
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return None;
    }

    let ext = requested
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())?;
    if !matches!(
        ext.as_str(),
        "ani"
            | "avif"
            | "css"
            | "cur"
            | "gif"
            | "html"
            | "ico"
            | "jpg"
            | "jpeg"
            | "js"
            | "json"
            | "png"
            | "svg"
            | "txt"
            | "webp"
    ) {
        return None;
    }

    Some(requested.to_path_buf())
}

fn content_type_for_asset(path: &FsPath) -> &'static str {
    match path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .as_deref()
    {
        Some("ani") => "application/x-navi-animation",
        Some("avif") => "image/avif",
        Some("css") => "text/css; charset=utf-8",
        Some("cur" | "ico") => "image/x-icon",
        Some("gif") => "image/gif",
        Some("html") => "text/html; charset=utf-8",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("js") => "text/javascript; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("png") => "image/png",
        Some("svg") => "image/svg+xml",
        Some("txt") => "text/plain; charset=utf-8",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    }
}

/// Constroi um `PluginContext` valido a partir de JSON parcial vindo do
/// frontend. Comeca pelo default e sobrescreve campos presentes no `partial`.
/// Aceita objeto vazio (`{}`) sem erro.
fn merge_partial_ctx(partial: Value) -> Result<PluginContext, String> {
    let default_ctx = PluginContext::default_for_test();

    let mut base = match serde_json::to_value(&default_ctx) {
        Ok(value) => value,
        Err(err) => return Err(format!("failed to encode default ctx: {}", err)),
    };

    match (&mut base, partial) {
        (Value::Object(base_map), Value::Object(partial_map)) => {
            for (key, value) in partial_map {
                base_map.insert(key, value);
            }
        }
        (_, Value::Null) => {}
        (_, partial) if !partial.is_object() => {
            return Err(format!(
                "ctx must be a JSON object, got {}",
                partial_type_name(&partial)
            ));
        }
        _ => {}
    }

    serde_json::from_value::<PluginContext>(base).map_err(|err| err.to_string())
}

fn partial_type_name(value: &Value) -> &'static str {
    match value {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn merge_accepts_empty_object() {
        let ctx = merge_partial_ctx(json!({})).unwrap();
        assert!(!ctx.app.version.is_empty());
        assert!(ctx.anime.is_none());
    }

    #[test]
    fn merge_overrides_only_provided_fields() {
        let ctx = merge_partial_ctx(json!({
            "anime": { "title": "Some Anime" },
            "episode": { "number": 5 }
        }))
        .unwrap();
        assert_eq!(ctx.anime.unwrap()["title"], "Some Anime");
        assert_eq!(ctx.episode.unwrap()["number"], 5);
        assert!(!ctx.app.version.is_empty());
    }

    #[test]
    fn merge_rejects_non_object_payload() {
        let err = merge_partial_ctx(json!("not an object")).unwrap_err();
        assert!(err.contains("must be a JSON object"));
    }

    #[test]
    fn merge_allows_overriding_app_partially() {
        let ctx =
            merge_partial_ctx(json!({ "app": { "version": "9.9.9", "desktop": true } })).unwrap();
        assert_eq!(ctx.app.version, "9.9.9");
        assert!(ctx.app.desktop);
    }
}

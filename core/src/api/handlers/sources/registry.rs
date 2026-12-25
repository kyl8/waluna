use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::infra::profiles::types::SourceSession;
use crate::infra::sources::types::SourceContentType;
use crate::infra::sources::{
    SourceContext, SourceInfo, SourceManager, SourceMatchRecord, SourceStatus, SourceType,
};

mod media_proxy;
use media_proxy::{
    head_proxy_source_stream, proxify_source_streams, proxy_source_hls_asset,
    proxy_source_hls_playlist, proxy_source_stream,
};

#[derive(Debug, Deserialize)]
pub struct CreateSourceRequest {
    pub id: String,
    pub name: String,
    pub description: String,
    pub source_type: String,
    pub priority: Option<i32>,
    pub endpoints: Option<Vec<String>>,
    pub icon_url: Option<String>,
    pub country: Option<String>,
    pub language: Option<Vec<String>>,
    pub content_type: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateSourceRequest {
    pub priority: Option<i32>,
    pub enabled: Option<bool>,
    pub status: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSearchRequest {
    pub query: String,
    #[serde(default)]
    pub context: SourceContext,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceEpisodesRequest {
    #[serde(default)]
    pub anime: Option<Value>,
    #[serde(default)]
    pub anime_title: Option<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub context: SourceContext,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentSourceInfoRequest {
    pub result: Value,
    #[serde(default)]
    pub context: SourceContext,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceStreamsRequest {
    #[serde(default)]
    pub episode: Option<Value>,
    #[serde(default)]
    pub anime_title: Option<String>,
    #[serde(default)]
    pub episode_number: Option<f64>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub context: SourceContext,
    #[serde(default)]
    pub audio_preference: Option<String>,
    #[serde(default)]
    pub correlation_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceMatchRequest {
    pub anilist_id: i64,
    pub source_anime_id: String,
    #[serde(default)]
    pub source_title: Option<String>,
    #[serde(default)]
    pub matched_title: Option<String>,
    #[serde(default)]
    pub source_payload: Option<Value>,
}

pub async fn list_sources(State(manager): State<SourceManager>) -> impl IntoResponse {
    let sources = manager.list_all_sources().await;
    let stats = manager.get_statistics().await;
    let count = sources.len();
    let logs = crate::infra::extension_logs::global_extension_logs();
    let data: Vec<Value> = sources
        .into_iter()
        .map(|source| {
            let log_count = logs.count("source", &source.id);
            let mut val = serde_json::to_value(source).unwrap_or(Value::Null);
            if let Some(obj) = val.as_object_mut() {
                obj.insert("log_count".to_string(), json!(log_count));
            }
            val
        })
        .collect();

    Json(json!({
        "ok": true,
        "count": count,
        "statistics": stats,
        "data": data
    }))
}

pub async fn list_source_auth(State(manager): State<SourceManager>) -> impl IntoResponse {
    let data = manager.list_auth_statuses().await;
    Json(json!({
        "ok": true,
        "count": data.len(),
        "data": data
    }))
}

pub async fn save_source_auth_session(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(payload): Json<SourceSession>,
) -> impl IntoResponse {
    match manager.save_source_session(&source_id, payload).await {
        Ok(session) => Json(json!({
            "ok": true,
            "data": session
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn start_source_browser_auth(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.start_source_auth_browser(&source_id).await {
        Ok(data) => Json(json!({
            "ok": true,
            "source": source_id,
            "data": data
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn capture_source_browser_auth(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.capture_source_auth_browser(&source_id).await {
        Ok(data) => Json(json!({
            "ok": true,
            "source": source_id,
            "data": data
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn remove_source_auth_session(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.remove_source_session(&source_id).await {
        Ok(deleted) => Json(json!({
            "ok": true,
            "deleted": deleted
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn test_source_auth(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.test_source_auth(&source_id).await {
        Ok(data) => Json(json!({
            "ok": true,
            "source": source_id,
            "data": data
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn source_auth_callback(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    let source_name = manager
        .list_all_sources()
        .await
        .into_iter()
        .find(|s| s.id == source_id)
        .map(|s| s.name)
        .unwrap_or_else(|| source_id.clone());

    let encode_script_json = |value: &str, fallback: &str| -> String {
        serde_json::to_string(value)
            .unwrap_or_else(|_| fallback.to_string())
            .replace('<', "\\u003c")
            .replace('>', "\\u003e")
            .replace('&', "\\u0026")
            .replace('\u{2028}', "\\u2028")
            .replace('\u{2029}', "\\u2029")
    };
    let encoded_id = encode_script_json(&source_id, "\"\"");
    let encoded_name = encode_script_json(&source_name, "\"Source\"");
    let html = format!(
        r##"<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Waluna Auth</title>
<style>
  :root {{ color-scheme: dark; }}
  body {{
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #09090b; color: #f4f4f5;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }}
  .card {{
    width: min(420px, calc(100vw - 32px)); padding: 28px; border-radius: 16px;
    background: #111114; border: 1px solid #27272a; text-align: center;
    box-shadow: 0 24px 60px rgba(0,0,0,0.6);
  }}
  .dot {{
    width: 44px; height: 44px; border-radius: 999px; margin: 0 auto 16px;
    display: flex; align-items: center; justify-content: center;
    background: #18181b; border: 1px solid #27272a; font-size: 20px;
  }}
  h1 {{ margin: 0 0 8px; font-size: 18px; font-weight: 600; }}
  p {{ margin: 0; font-size: 14px; color: #a1a1aa; line-height: 1.5; }}
  .ok {{ border-color: rgba(16,185,129,.35); background: rgba(16,185,129,.12); color: #34d399; }}
  .err {{ border-color: rgba(239,68,68,.35); background: rgba(239,68,68,.12); color: #f87171; }}
  button {{
    margin-top: 18px; padding: 9px 18px; border-radius: 999px; border: 1px solid #3f3f46;
    background: #18181b; color: #f4f4f5; font-size: 13px; cursor: pointer;
  }}
</style>
</head>
<body>
  <div class="card">
    <div id="badge" class="dot">...</div>
    <h1 id="title">Conectando conta</h1>
    <p id="message">Validando credenciais e salvando sessão no Waluna...</p>
    <button id="closeBtn" type="button" hidden onclick="window.close()">Fechar janela</button>
  </div>
  <script>
    (async function () {{
      const sourceId = {encoded_id};
      const sourceName = {encoded_name};
      const badge = document.getElementById("badge");
      const title = document.getElementById("title");
      const message = document.getElementById("message");
      const closeBtn = document.getElementById("closeBtn");

      const showResult = (ok, heading, text) => {{
        badge.className = "dot " + (ok ? "ok" : "err");
        badge.textContent = ok ? "✓" : "!";
        title.textContent = heading;
        message.textContent = text;
        closeBtn.hidden = false;
        try {{
          if (window.opener) {{
            window.opener.postMessage({{ type: "waluna:source-auth-complete", sourceId, ok, error: ok ? null : text }}, "*");
          }}
        }} catch {{}}
        if (ok) setTimeout(() => {{ try {{ window.close(); }} catch {{}} }}, 900);
      }};

      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const searchParams = new URLSearchParams(window.location.search);
      const err = hashParams.get("error_description") || searchParams.get("error_description") || hashParams.get("error") || searchParams.get("error");
      if (err) {{
        showResult(false, "Falha no login", String(err));
        return;
      }}

      const accessToken = hashParams.get("access_token") || searchParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token") || searchParams.get("refresh_token");
      const expiresAtRaw = Number(hashParams.get("expires_at") || searchParams.get("expires_at") || 0);
      const expiresInRaw = Number(hashParams.get("expires_in") || searchParams.get("expires_in") || 0);
      const expiresAt = expiresAtRaw > 0 ? expiresAtRaw * 1000 : (expiresInRaw > 0 ? Date.now() + expiresInRaw * 1000 : null);

      if (!accessToken) {{
        showResult(false, "Callback incompleto", "Nenhum token de autenticação foi recebido nesta URL.");
        return;
      }}

      try {{
        const saveRes = await fetch("/sources/" + encodeURIComponent(sourceId) + "/auth/session", {{
          method: "POST",
          headers: {{ "Content-Type": "application/json" }},
          body: JSON.stringify({{ accessToken, refreshToken, expiresAt, cookies: [] }})
        }});
        const saveJson = await saveRes.json();
        if (!saveRes.ok || !saveJson.ok) {{
          throw new Error(saveJson.error || "Falha ao salvar sessão");
        }}

        const testRes = await fetch("/sources/" + encodeURIComponent(sourceId) + "/auth/test", {{ method: "POST" }});
        const testJson = await testRes.json();
        if (!testRes.ok || !testJson.ok) {{
          throw new Error(testJson.error || "Sessão salva, mas a validação falhou.");
        }}

        history.replaceState(null, "", window.location.pathname);
        showResult(true, sourceName + " conectado", "Login concluído com sucesso! Você já pode voltar para o Waluna.");
      }} catch (e) {{
        showResult(false, "Não foi possível concluir", e && e.message ? e.message : String(e));
      }}
    }})();
  </script>
</body>
</html>"##
    );

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(html))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub async fn reload_sources(State(manager): State<SourceManager>) -> impl IntoResponse {
    match manager.reload_sources().await {
        Ok(sources) => Json(json!({
            "ok": true,
            "count": sources.len(),
            "data": sources
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn search_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SourceSearchRequest>,
) -> impl IntoResponse {
    match manager.search(&source_id, &req.query, req.context).await {
        Ok(mut results) => {
            if let Some(limit) = req.limit {
                results.truncate(limit);
            }
            Json(json!({
                "ok": true,
                "source": source_id,
                "query": req.query,
                "count": results.len(),
                "data": results
            }))
            .into_response()
        }
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "query": req.query,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn search_source_candidates(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SourceSearchRequest>,
) -> impl IntoResponse {
    match manager.search(&source_id, &req.query, req.context).await {
        Ok(mut results) => {
            if let Some(limit) = req.limit {
                results.truncate(limit);
            }
            Json(json!({
                "ok": true,
                "source": source_id,
                "query": req.query,
                "count": results.len(),
                "data": results
            }))
            .into_response()
        }
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "query": req.query,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn get_source_match(
    State(manager): State<SourceManager>,
    Path((source_id, anilist_id)): Path<(String, i64)>,
) -> impl IntoResponse {
    match manager.get_source_match(&source_id, anilist_id).await {
        Ok(match_record) => Json(json!({
            "ok": true,
            "source": source_id,
            "anilistId": anilist_id,
            "data": match_record,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "anilistId": anilist_id,
            "error": err.to_string(),
        }))
        .into_response(),
    }
}

pub async fn save_source_match(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SourceMatchRequest>,
) -> impl IntoResponse {
    let record = SourceMatchRecord {
        source_id: source_id.clone(),
        anilist_id: req.anilist_id,
        source_anime_id: req.source_anime_id,
        source_title: req.source_title,
        matched_title: req.matched_title,
        confidence: Some(1.0),
        verified: true,
        chosen_by: "user".to_string(),
        source_payload: req.source_payload,
        created_at: None,
        updated_at: None,
    };

    match manager.save_source_match(record).await {
        Ok(saved) => Json(json!({
            "ok": true,
            "source": source_id,
            "data": saved,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.to_string(),
        }))
        .into_response(),
    }
}

pub async fn remove_source_match(
    State(manager): State<SourceManager>,
    Path((source_id, anilist_id)): Path<(String, i64)>,
) -> impl IntoResponse {
    match manager.remove_source_match(&source_id, anilist_id).await {
        Ok(removed) => Json(json!({
            "ok": true,
            "source": source_id,
            "anilistId": anilist_id,
            "removed": removed,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "anilistId": anilist_id,
            "error": err.to_string(),
        }))
        .into_response(),
    }
}

pub async fn clear_source_matches(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.clear_source_matches(Some(&source_id)).await {
        Ok(removed) => Json(json!({
            "ok": true,
            "source": source_id,
            "removed": removed,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.to_string(),
        }))
        .into_response(),
    }
}

pub async fn clear_source_cache(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    manager.clear_runtime_cache(Some(&source_id)).await;
    Json(json!({
        "ok": true,
        "source": source_id,
    }))
}

pub async fn get_source_episodes(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SourceEpisodesRequest>,
) -> impl IntoResponse {
    let title = req
        .anime_title
        .clone()
        .or_else(|| req.context.titles.first().cloned())
        .unwrap_or_default();

    let result = if let Some(anime) = req.anime {
        if anime.is_object() {
            manager
                .get_episodes(&source_id, anime, req.context)
                .await
                .map(|episodes| (Value::Null, episodes))
        } else if !title.is_empty() {
            manager
                .resolve_episodes(&source_id, &title, req.aliases, req.context)
                .await
                .map(|(matched, episodes)| {
                    (
                        serde_json::to_value(matched).unwrap_or(Value::Null),
                        episodes,
                    )
                })
        } else {
            manager
                .get_episodes(&source_id, anime, req.context)
                .await
                .map(|episodes| (Value::Null, episodes))
        }
    } else if !title.is_empty() {
        manager
            .resolve_episodes(&source_id, &title, req.aliases, req.context)
            .await
            .map(|(matched, episodes)| {
                (
                    serde_json::to_value(matched).unwrap_or(Value::Null),
                    episodes,
                )
            })
    } else {
        Err(crate::infra::sources::SourceError::new(
            crate::infra::sources::types::SourceErrorCode::InvalidJson,
            "Expected 'anime' or 'animeTitle' in request body",
        ))
    };

    match result {
        Ok((matched, mut episodes)) => {
            if let Some(bus) = crate::plugins::global_hook_bus() {
                if bus.has_interceptors("filter_episodes") {
                    let mut ctx = crate::plugins::PluginContext::default_for_test();
                    ctx.anime = Some(json!({ "title": title, "sourceId": source_id }));
                    if let crate::plugins::InterceptResult::Continue(next) = bus
                        .intercept(
                            "filter_episodes",
                            ctx,
                            json!({ "sourceId": source_id, "episodes": episodes }),
                            crate::plugins::hook_bus::DEFAULT_INTERCEPT_TIMEOUT_MS,
                        )
                        .await
                    {
                        if let Some(arr) = next.get("episodes").cloned() {
                            if let Ok(parsed) = serde_json::from_value(arr) {
                                episodes = parsed;
                            }
                        }
                    }
                }
            }
            Json(json!({
                "ok": true,
                "source": source_id,
                "animeTitle": title,
                "matched": matched,
                "count": episodes.len(),
                "episodes": episodes,
                "data": episodes
            }))
            .into_response()
        }
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "animeTitle": title,
            "count": 0,
            "episodes": [],
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn get_content_source_info(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<ContentSourceInfoRequest>,
) -> impl IntoResponse {
    match manager
        .get_content_info(&source_id, req.result, req.context)
        .await
    {
        Ok(data) => Json(json!({ "ok": true, "source": source_id, "data": data })).into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn get_source_streams(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(mut req): Json<SourceStreamsRequest>,
) -> impl IntoResponse {
    if req.context.audio_preference.is_none() {
        req.context.audio_preference = req.audio_preference.clone();
    }

    let title = req
        .anime_title
        .clone()
        .or_else(|| req.context.titles.first().cloned())
        .unwrap_or_default();
    let correlation_id = req.correlation_id.clone();
    let is_player_operation = correlation_id.is_some();
    if let Some(operation_id) = correlation_id.as_ref() {
        req.context.extra.insert(
            "__waluna_operation_id".to_string(),
            Value::String(operation_id.clone()),
        );
    }

    let observability = std::sync::Arc::clone(crate::observability::manager());
    let root_id = correlation_id
        .as_ref()
        .map(|id| crate::api::handlers::ws::ensure_player_root(id))
        .unwrap_or_else(|| {
            observability.start_detached(
                crate::observability::TaskSpec::new("player.open", "Abrindo episodio")
                    .message("Resolvendo fonte do episodio"),
            )
        });
    if !observability.has_task(&root_id) {
        observability.start_detached(
            crate::observability::TaskSpec::new("player.open", "Abrindo episodio")
                .id(root_id.clone())
                .message("Resolvendo fonte do episodio")
                .correlation_id(correlation_id.clone().unwrap_or_else(|| root_id.clone())),
        );
    }
    let resolve_task = observability.start_task(
        crate::observability::TaskSpec::new("media.resolve", "Resolver fonte")
            .id(format!("{root_id}:media.resolve"))
            .parent(root_id.clone())
            .message("Consultando a source e resolvendo o episodio")
            .weight(5.0)
            .correlation_id(correlation_id.clone().unwrap_or_else(|| root_id.clone())),
    );

    let result = if let Some(episode) = req.episode {
        let is_dir = episode
            .get("isDirectory")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
            || episode
                .get("is_directory")
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            || episode
                .get("raw")
                .and_then(|raw| raw.get("isDirectory"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            || episode
                .get("raw")
                .and_then(|raw| raw.get("is_directory"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
        if is_dir {
            // Directory episode: open it first, find the real episode, then get streams
            let ep_number = req
                .episode_number
                .unwrap_or(req.context.episode.unwrap_or(1.0));
            let directory = serde_json::from_value(episode).unwrap_or_else(|_| {
                crate::infra::sources::types::EpisodeResult {
                    id: "directory".to_string(),
                    number: ep_number,
                    title: "Directory".to_string(),
                    url: None,
                    season: None,
                    poster: None,
                    air_date: None,
                    raw: Value::Null,
                }
            });
            match manager
                .resolve_episode_from_listing(
                    &source_id,
                    vec![directory],
                    ep_number,
                    req.context.clone(),
                )
                .await
            {
                Ok(real_ep) => {
                    let ep_val = serde_json::to_value(&real_ep).unwrap_or_default();
                    manager
                        .get_streams(&source_id, ep_val, req.context)
                        .await
                        .map(|streams| (Value::Null, Value::Null, streams))
                }
                Err(err) => Err(err),
            }
        } else {
            manager
                .get_streams(&source_id, episode, req.context)
                .await
                .map(|streams| (Value::Null, Value::Null, streams))
        }
    } else if !title.is_empty() {
        let episode_number = req
            .episode_number
            .unwrap_or(req.context.episode.unwrap_or(1.0));
        manager
            .resolve_streams(&source_id, &title, episode_number, req.aliases, req.context)
            .await
            .map(|(matched, episode, streams)| {
                (
                    serde_json::to_value(matched).unwrap_or(Value::Null),
                    serde_json::to_value(episode).unwrap_or(Value::Null),
                    streams,
                )
            })
    } else {
        Err(crate::infra::sources::SourceError::new(
            crate::infra::sources::types::SourceErrorCode::InvalidJson,
            "Expected 'episode' or 'animeTitle' in request body",
        ))
    };

    match result {
        Ok((matched, episode, streams)) => {
            resolve_task.complete();
            let proxy_task = observability.start_task(
                crate::observability::TaskSpec::new("stream.prepare", "Preparar stream")
                    .id(format!("{root_id}:stream.prepare"))
                    .parent(root_id.clone())
                    .message("Registrando URLs locais seguras para reproducao")
                    .weight(3.0)
                    .units(streams.len() as u64)
                    .correlation_id(correlation_id.clone().unwrap_or_else(|| root_id.clone())),
            );
            let mut streams = streams;
            if let Some(bus) = crate::plugins::global_hook_bus() {
                if bus.has_interceptors("filter_streams") {
                    let mut ctx = crate::plugins::PluginContext::default_for_test();
                    ctx.anime = Some(json!({ "title": title, "sourceId": source_id }));
                    ctx.episode = Some(episode.clone());
                    match bus
                        .intercept(
                            "filter_streams",
                            ctx,
                            json!({ "sourceId": source_id, "streams": streams }),
                            crate::plugins::hook_bus::DEFAULT_INTERCEPT_TIMEOUT_MS,
                        )
                        .await
                    {
                        crate::plugins::InterceptResult::Continue(next) => {
                            if let Some(arr) = next.get("streams").cloned() {
                                if let Ok(parsed) = serde_json::from_value(arr) {
                                    streams = parsed;
                                }
                            }
                        }
                        crate::plugins::InterceptResult::Cancelled => {
                            streams.clear();
                        }
                    }
                }
            }
            let streams = proxify_source_streams(&source_id, streams).await;
            proxy_task.set_completed(streams.len() as u64);
            proxy_task.complete();
            if is_player_operation {
                observability
                    .mark_task_running(&format!("{root_id}:player.create"), "Criando player");
            } else {
                observability.complete_task(&root_id);
            }
            let qualities = qualities_from_streams(&streams);
            let best_stream = best_stream(&streams, &qualities);
            let best_url = best_stream
                .as_ref()
                .map(|stream| stream.url.clone())
                .or_else(|| best_stream_url(&qualities));
            let stream_type = best_stream.and_then(|stream| stream.stream_type.clone());

            let error_message = if best_url.is_none() {
                Some("Nenhum stream disponível para este episódio nesta fonte. Tente outra fonte ou outro episódio.")
            } else {
                None
            };

            Json(json!({
                "ok": best_url.is_some(),
                "source": source_id,
                "animeTitle": title,
                "matched": matched,
                "episode": episode,
                "count": streams.len(),
                "url": best_url,
                "streamType": stream_type,
                "qualities": qualities,
                "streams": streams,
                "data": streams,
                "error": error_message
            }))
            .into_response()
        }
        Err(err) => {
            resolve_task.fail(err.message.clone());
            observability.fail_task(&root_id, err.message.clone());
            Json(json!({
                "ok": false,
                "source": source_id,
                "animeTitle": title,
                "url": null,
                "qualities": {},
                "streams": [],
                "error": err.message,
                "code": err.code
            }))
            .into_response()
        }
    }
}

pub async fn get_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.get_source(&source_id).await {
        Some(source) => Json(json!({
            "ok": true,
            "data": source
        }))
        .into_response(),
        None => Json(json!({
            "ok": false,
            "error": format!("Source '{}' not found", source_id)
        }))
        .into_response(),
    }
}

pub async fn list_by_type(
    State(manager): State<SourceManager>,
    Path(source_type): Path<String>,
) -> impl IntoResponse {
    let source_type = match source_type.to_lowercase().as_str() {
        "anime" => SourceType::Anime,
        "torrent" => SourceType::Torrent,
        "streaming" => SourceType::Streaming,
        "catalog" => SourceType::Catalog,
        "subtitles" => SourceType::Subtitles,
        "debrid" => SourceType::Debrid,
        _ => {
            return Json(json!({
                "ok": false,
                "error": "Invalid source type. Use: anime, torrent, streaming, catalog, subtitles, debrid"
            }))
            .into_response()
        }
    };

    let sources = manager.list_sources_by_type(source_type).await;

    Json(json!({
        "ok": true,
        "type": source_type,
        "count": sources.len(),
        "data": sources
    }))
    .into_response()
}

pub async fn list_enabled(State(manager): State<SourceManager>) -> impl IntoResponse {
    let sources = manager.list_enabled_sources().await;

    Json(json!({
        "ok": true,
        "count": sources.len(),
        "data": sources
    }))
}

pub async fn list_by_priority(State(manager): State<SourceManager>) -> impl IntoResponse {
    let sources = manager.list_sources_by_priority().await;

    Json(json!({
        "ok": true,
        "count": sources.len(),
        "data": sources
    }))
}

pub async fn create_source(
    State(manager): State<SourceManager>,
    Json(req): Json<CreateSourceRequest>,
) -> impl IntoResponse {
    let source_type = match req.source_type.to_lowercase().as_str() {
        "anime" => SourceType::Anime,
        "torrent" => SourceType::Torrent,
        "streaming" => SourceType::Streaming,
        "catalog" => SourceType::Catalog,
        "subtitles" => SourceType::Subtitles,
        "debrid" => SourceType::Debrid,
        _ => {
            return Json(json!({
                "ok": false,
                "error": "Invalid source type"
            }))
            .into_response()
        }
    };

    let source = SourceInfo {
        id: req.id.clone(),
        name: req.name,
        description: req.description,
        source_type,
        content_type: req.content_type.as_deref().and_then(parse_content_type),
        status: SourceStatus::Active,
        enabled: true,
        priority: req.priority.unwrap_or(50),
        has_dubbed_filtering: false,
        has_images: true,
        content_source: false,
        auth_session_source: None,
        has_auth: false,
        auth: None,
        matching: Default::default(),
        endpoints: req.endpoints.unwrap_or_default(),
        icon_url: req.icon_url,
        country: req.country,
        language: req.language.unwrap_or_default(),
        version: "0.0.0".to_string(),
        runtime: "quickjs".to_string(),
        file: String::new(),
        settings: Vec::new(),
        platforms: Vec::new(),
        nsfw: false,
    };

    match manager.add_custom_source(source).await {
        Ok(_) => Json(json!({
            "ok": true,
            "message": format!("Source '{}' created successfully", req.id),
            "id": req.id
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

fn parse_content_type(value: &str) -> Option<SourceContentType> {
    match value.to_lowercase().as_str() {
        "direct_streaming" | "directstreaming" => Some(SourceContentType::DirectStreaming),
        "magnet_links" | "magnetlinks" => Some(SourceContentType::MagnetLinks),
        "download_links" | "downloadlinks" => Some(SourceContentType::DownloadLinks),
        "embed_players" | "embedplayers" => Some(SourceContentType::EmbedPlayers),
        _ => None,
    }
}

pub async fn enable_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.enable_source(&source_id).await {
        Ok(_) => Json(json!({
            "ok": true,
            "message": format!("Source '{}' enabled", source_id),
            "id": source_id
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

pub async fn disable_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.disable_source(&source_id).await {
        Ok(_) => Json(json!({
            "ok": true,
            "message": format!("Source '{}' disabled", source_id),
            "id": source_id
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

pub async fn delete_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.remove_source(&source_id).await {
        Ok(_) => Json(json!({
            "ok": true,
            "message": format!("Source '{}' removed", source_id),
            "id": source_id
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

pub async fn update_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<UpdateSourceRequest>,
) -> impl IntoResponse {
    if let Some(priority) = req.priority {
        if let Err(e) = manager.set_source_priority(&source_id, priority).await {
            return Json(json!({
                "ok": false,
                "error": e
            }))
            .into_response();
        }
    }

    if let Some(enabled) = req.enabled {
        let result = if enabled {
            manager.enable_source(&source_id).await
        } else {
            manager.disable_source(&source_id).await
        };

        if let Err(e) = result {
            return Json(json!({
                "ok": false,
                "error": e
            }))
            .into_response();
        }
    }

    if let Some(status) = req.status {
        let status = match status.to_lowercase().as_str() {
            "active" => SourceStatus::Active,
            "inactive" => SourceStatus::Inactive,
            "error" => SourceStatus::Error,
            "maintenance" => SourceStatus::Maintenance,
            _ => {
                return Json(json!({
                    "ok": false,
                    "error": "Invalid status"
                }))
                .into_response()
            }
        };

        if let Err(e) = manager.set_source_status(&source_id, status).await {
            return Json(json!({
                "ok": false,
                "error": e
            }))
            .into_response();
        }
    }

    Json(json!({
        "ok": true,
        "message": format!("Source '{}' updated", source_id),
        "id": source_id
    }))
    .into_response()
}

pub async fn get_statistics(State(manager): State<SourceManager>) -> impl IntoResponse {
    let stats = manager.get_statistics().await;

    Json(json!({
        "ok": true,
        "data": stats
    }))
}

fn qualities_from_streams(
    streams: &[crate::infra::sources::StreamResult],
) -> std::collections::HashMap<String, String> {
    let mut qualities = std::collections::HashMap::new();
    let mut seen_urls = std::collections::HashSet::new();
    for (index, stream) in streams.iter().enumerate() {
        let url = stream.url.trim();
        if url.is_empty() || !seen_urls.insert(url.to_string()) {
            continue;
        }
        let base_key = stream
            .quality
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .or_else(|| {
                stream
                    .resolution
                    .as_deref()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
            })
            .map(str::to_string)
            .unwrap_or_else(|| format!("Auto {}", index + 1));
        let mut key = base_key.clone();
        let mut suffix = 2;
        while qualities.contains_key(&key) {
            key = format!("{base_key} ({suffix})");
            suffix += 1;
        }
        qualities.insert(key, url.to_string());
    }
    qualities
}

fn best_stream_url(qualities: &std::collections::HashMap<String, String>) -> Option<String> {
    let preferred = ["1080", "fhd", "full", "720", "hd", "auto"];
    for needle in preferred {
        if let Some((_, url)) = qualities
            .iter()
            .find(|(quality, _)| quality.to_ascii_lowercase().contains(needle))
        {
            return Some(url.clone());
        }
    }
    qualities.values().next().cloned()
}

fn best_stream<'a>(
    streams: &'a [crate::infra::sources::StreamResult],
    qualities: &std::collections::HashMap<String, String>,
) -> Option<&'a crate::infra::sources::StreamResult> {
    best_stream_url(qualities)
        .and_then(|url| streams.iter().find(|stream| stream.url == url))
        .or_else(|| streams.first())
}

pub async fn source_healthcheck(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.healthcheck_source(&source_id).await {
        Ok(data) => Json(json!({ "ok": data["ok"].as_bool().unwrap_or(false), "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

pub async fn get_source_settings(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.get_source_settings_masked(&source_id).await {
        Ok(data) => Json(json!({ "ok": true, "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

#[derive(Debug, Deserialize)]
pub struct SaveSourceSettingsRequest {
    pub values: std::collections::HashMap<String, Value>,
}

pub async fn update_source_settings(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SaveSourceSettingsRequest>,
) -> impl IntoResponse {
    match manager.save_source_settings(&source_id, req.values).await {
        Ok(data) => Json(json!({ "ok": true, "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextOnlyRequest {
    #[serde(default)]
    pub context: SourceContext,
    #[serde(default)]
    pub item: Option<Value>,
    #[serde(default)]
    pub season: Option<Value>,
    #[serde(default)]
    pub hashes: Vec<String>,
    #[serde(default)]
    pub magnet_or_hash: Option<String>,
}

pub async fn get_source_subtitles(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<ContextOnlyRequest>,
) -> impl IntoResponse {
    match manager.get_subtitles(&source_id, req.context).await {
        Ok(data) => Json(json!({ "ok": true, "source": source_id, "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

pub async fn debrid_check(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<ContextOnlyRequest>,
) -> impl IntoResponse {
    match manager.debrid_check_cached(&source_id, req.hashes, req.context).await {
        Ok(data) => Json(json!({ "ok": true, "source": source_id, "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

pub async fn debrid_resolve(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<ContextOnlyRequest>,
) -> impl IntoResponse {
    let target = req.magnet_or_hash.unwrap_or_default();
    match manager.debrid_resolve_stream(&source_id, &target, req.context).await {
        Ok(data) => Json(json!({ "ok": true, "source": source_id, "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

pub async fn catalog_trending(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<ContextOnlyRequest>,
) -> impl IntoResponse {
    match manager.get_catalog_trending(&source_id, req.context).await {
        Ok(data) => Json(json!({ "ok": true, "source": source_id, "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

pub async fn catalog_season(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<ContextOnlyRequest>,
) -> impl IntoResponse {
    match manager.get_catalog_season(&source_id, req.season.unwrap_or(Value::Null), req.context).await {
        Ok(data) => Json(json!({ "ok": true, "source": source_id, "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

pub async fn catalog_details(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<ContextOnlyRequest>,
) -> impl IntoResponse {
    match manager.get_catalog_details(&source_id, req.item.unwrap_or(Value::Null), req.context).await {
        Ok(data) => Json(json!({ "ok": true, "source": source_id, "data": data })).into_response(),
        Err(err) => Json(json!({ "ok": false, "source": source_id, "error": err.message, "code": err.code })).into_response(),
    }
}

const MAX_SOURCE_CODE_BYTES: usize = 2 * 1024 * 1024;
const MAX_SOURCE_LIST_FILES: usize = 200;

fn is_editable_source_file(path: &std::path::Path) -> bool {
    let Some(name) = path.file_name().and_then(|v| v.to_str()) else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".tmp")
        || lower.contains(".waluna-stage-")
        || lower.ends_with(".log")
        || lower.ends_with(".db")
    {
        return false;
    }
    matches!(
        path.extension()
            .and_then(|v| v.to_str())
            .map(|v| v.to_ascii_lowercase())
            .as_deref(),
        Some("js" | "mjs" | "cjs" | "ts" | "json" | "css" | "html" | "txt" | "md")
    )
}

fn sanitize_source_rel_path(raw: &str) -> Option<std::path::PathBuf> {
    let cleaned = raw.trim().replace('\\', "/");
    let cleaned = cleaned.trim_start_matches("./");
    if cleaned.is_empty() {
        return None;
    }
    let rel = std::path::Path::new(cleaned);
    if rel.is_absolute() {
        return None;
    }
    let mut normalized = std::path::PathBuf::new();
    for comp in rel.components() {
        match comp {
            std::path::Component::Normal(part) => normalized.push(part),
            std::path::Component::CurDir => {}
            _ => return None,
        }
    }
    if normalized.as_os_str().is_empty() || !is_editable_source_file(&normalized) {
        return None;
    }
    Some(normalized)
}

fn source_to_posix(path: &std::path::Path) -> String {
    path.components()
        .filter_map(|c| match c {
            std::path::Component::Normal(p) => p.to_str(),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn source_draft_for_file(file_path: &std::path::Path) -> std::path::PathBuf {
    let mut os = file_path.as_os_str().to_os_string();
    os.push(".tmp");
    std::path::PathBuf::from(os)
}

fn source_draft_display_name(rel_posix: &str) -> String {
    let base = rel_posix.rsplit('/').next().unwrap_or(rel_posix);
    format!("{base}.tmp")
}

fn resolve_source_entry_path(source: &SourceInfo) -> Option<std::path::PathBuf> {
    let raw = source.file.trim();
    if raw.is_empty() {
        return None;
    }
    Some(std::path::PathBuf::from(raw))
}

fn resolve_source_root_and_entry(
    source: &SourceInfo,
) -> Option<(std::path::PathBuf, std::path::PathBuf, String)> {
    let entry_path = resolve_source_entry_path(source)?;
    let root = entry_path.parent()?.to_path_buf();
    let entry_rel = entry_path
        .file_name()
        .and_then(|v| v.to_str())
        .unwrap_or("source.js")
        .to_string();
    Some((root, entry_path, entry_rel))
}

fn list_editable_source_files(root: &std::path::Path, entry_rel: &str) -> Vec<Value> {
    let mut out: Vec<(String, u64, bool, bool)> = Vec::new();
    fn walk(
        root: &std::path::Path,
        dir: &std::path::Path,
        entry_rel: &str,
        out: &mut Vec<(String, u64, bool, bool)>,
    ) {
        if out.len() >= MAX_SOURCE_LIST_FILES {
            return;
        }
        let Ok(rd) = std::fs::read_dir(dir) else {
            return;
        };
        let mut entries: Vec<_> = rd.filter_map(Result::ok).collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            if out.len() >= MAX_SOURCE_LIST_FILES {
                break;
            }
            let path = entry.path();
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                let dir_name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if matches!(dir_name.as_str(), ".git" | "node_modules" | "cache") {
                    continue;
                }
                walk(root, &path, entry_rel, out);
            } else if meta.is_file() && is_editable_source_file(&path) {
                let Ok(rel) = path.strip_prefix(root) else {
                    continue;
                };
                let rel_posix = source_to_posix(rel);
                if rel_posix.is_empty() {
                    continue;
                }
                let has_draft = source_draft_for_file(&path).exists();
                let is_entry = rel_posix.eq_ignore_ascii_case(entry_rel);
                out.push((rel_posix, meta.len(), has_draft, is_entry));
            }
        }
    }
    walk(root, root, entry_rel, &mut out);
    out.sort_by(|a, b| {
        b.3.cmp(&a.3)
            .then_with(|| {
                let a_manifest = a.0.eq_ignore_ascii_case("source.json");
                let b_manifest = b.0.eq_ignore_ascii_case("source.json");
                b_manifest.cmp(&a_manifest)
            })
            .then_with(|| a.0.cmp(&b.0))
    });
    out.into_iter()
        .map(|(path, size, has_draft, is_entry)| {
            json!({
                "path": path,
                "size": size,
                "hasDraft": has_draft,
                "isEntry": is_entry,
            })
        })
        .collect()
}

fn resolve_source_target_file(
    source: &SourceInfo,
    requested_file: Option<&str>,
) -> Result<(std::path::PathBuf, std::path::PathBuf, String, String), String> {
    let (root, entry_path, entry_rel) = resolve_source_root_and_entry(source)
        .ok_or_else(|| "Source não possui arquivo editável".to_string())?;
    match requested_file.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok((root, entry_path, entry_rel.clone(), entry_rel)),
        Some(raw) => {
            let rel = sanitize_source_rel_path(raw)
                .ok_or_else(|| "caminho de arquivo inválido ou não editável".to_string())?;
            let full = root.join(&rel);
            Ok((root, full, source_to_posix(&rel), entry_rel))
        }
    }
}

fn write_source_text_atomic(target: &std::path::Path, content: &str) -> std::io::Result<()> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let stage = target.with_extension(format!(
        "waluna-stage-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::write(&stage, content.as_bytes())?;
    match std::fs::rename(&stage, target) {
        Ok(()) => Ok(()),
        Err(_) => {
            let res = std::fs::write(target, content.as_bytes());
            let _ = std::fs::remove_file(&stage);
            res
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct SourceCodeQuery {
    #[serde(default)]
    file: Option<String>,
}

pub async fn get_source_code(
    State(manager): State<SourceManager>,
    Path(id): Path<String>,
    Query(query): Query<SourceCodeQuery>,
) -> impl IntoResponse {
    let Some(source) = manager.get_source(&id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": format!("Source '{id}' não encontrada") })),
        )
            .into_response();
    };
    let (root, target_path, rel_path, entry_rel) =
        match resolve_source_target_file(&source, query.file.as_deref()) {
            Ok(tuple) => tuple,
            Err(err) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "ok": false, "error": err })),
                )
                    .into_response();
            }
        };

    let installed_code = match tokio::fs::read_to_string(&target_path).await {
        Ok(content) => content,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({
                    "ok": false,
                    "error": format!("falha ao ler código da source: {err}"),
                })),
            )
                .into_response();
        }
    };

    let draft_path = source_draft_for_file(&target_path);
    let draft_code = tokio::fs::read_to_string(&draft_path).await.ok();
    let has_draft = draft_code.is_some();

    let entry_for_list = entry_rel.clone();
    let files =
        tokio::task::spawn_blocking(move || list_editable_source_files(&root, &entry_for_list))
            .await
            .unwrap_or_default();

    Json(json!({
        "ok": true,
        "sourceId": source.id,
        "sourceName": source.name,
        "version": source.version,
        "entry": entry_rel,
        "file": rel_path,
        "draftFileName": source_draft_display_name(&rel_path),
        "installedCode": installed_code,
        "draftCode": draft_code,
        "hasDraft": has_draft,
        "files": files,
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSourceDraftRequest {
    code: String,
    #[serde(default)]
    file: Option<String>,
}

pub async fn save_source_code_draft(
    State(manager): State<SourceManager>,
    Path(id): Path<String>,
    Json(body): Json<SaveSourceDraftRequest>,
) -> impl IntoResponse {
    if body.code.len() > MAX_SOURCE_CODE_BYTES {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "código excede o limite de 2 MB" })),
        )
            .into_response();
    }
    let Some(source) = manager.get_source(&id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": format!("Source '{id}' não encontrada") })),
        )
            .into_response();
    };
    let (_, target_path, rel_path, _) =
        match resolve_source_target_file(&source, body.file.as_deref()) {
            Ok(tuple) => tuple,
            Err(err) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "ok": false, "error": err })),
                )
                    .into_response();
            }
        };

    let draft_path = source_draft_for_file(&target_path);
    let code = body.code;
    let write_res =
        tokio::task::spawn_blocking(move || write_source_text_atomic(&draft_path, &code)).await;

    match write_res {
        Ok(Ok(())) => Json(json!({
            "ok": true,
            "sourceId": source.id,
            "file": rel_path,
            "draftFileName": source_draft_display_name(&rel_path),
        }))
        .into_response(),
        Ok(Err(err)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "ok": false,
                "error": format!("falha ao salvar rascunho .tmp: {err}"),
            })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "ok": false,
                "error": format!("erro interno ao salvar rascunho: {err}"),
            })),
        )
            .into_response(),
    }
}

pub async fn discard_source_code_draft(
    State(manager): State<SourceManager>,
    Path(id): Path<String>,
    Query(query): Query<SourceCodeQuery>,
) -> impl IntoResponse {
    let Some(source) = manager.get_source(&id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": format!("Source '{id}' não encontrada") })),
        )
            .into_response();
    };
    let (_, target_path, rel_path, _) =
        match resolve_source_target_file(&source, query.file.as_deref()) {
            Ok(tuple) => tuple,
            Err(err) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "ok": false, "error": err })),
                )
                    .into_response();
            }
        };

    let draft_path = source_draft_for_file(&target_path);
    let removed = match tokio::fs::remove_file(&draft_path).await {
        Ok(()) => true,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => false,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({
                    "ok": false,
                    "error": format!("falha ao remover rascunho .tmp: {err}"),
                })),
            )
                .into_response();
        }
    };

    Json(json!({
        "ok": true,
        "sourceId": source.id,
        "file": rel_path,
        "removed": removed,
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplySourceCodeRequest {
    code: String,
    #[serde(default)]
    file: Option<String>,
    #[serde(default)]
    confirm: bool,
}

pub async fn apply_source_code(
    State(manager): State<SourceManager>,
    Path(id): Path<String>,
    Json(body): Json<ApplySourceCodeRequest>,
) -> impl IntoResponse {
    if !body.confirm {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "ok": false,
                "error": "confirmação explícita necessária para substituir a source instalada",
            })),
        )
            .into_response();
    }
    if body.code.len() > MAX_SOURCE_CODE_BYTES {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "código excede o limite de 2 MB" })),
        )
            .into_response();
    }
    let Some(source) = manager.get_source(&id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": format!("Source '{id}' não encontrada") })),
        )
            .into_response();
    };
    let (_, target_path, rel_path, _) =
        match resolve_source_target_file(&source, body.file.as_deref()) {
            Ok(tuple) => tuple,
            Err(err) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "ok": false, "error": err })),
                )
                    .into_response();
            }
        };

    let draft_path = source_draft_for_file(&target_path);
    let target_entry = target_path.clone();
    let code = body.code;
    let write_res = tokio::task::spawn_blocking(move || {
        write_source_text_atomic(&target_entry, &code)?;
        let _ = std::fs::remove_file(&draft_path);
        Ok::<(), std::io::Error>(())
    })
    .await;

    match write_res {
        Ok(Ok(())) => {}
        Ok(Err(err)) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({
                    "ok": false,
                    "error": format!("falha ao substituir código da source: {err}"),
                })),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({
                    "ok": false,
                    "error": format!("erro interno ao aplicar código: {err}"),
                })),
            )
                .into_response();
        }
    }

    let reload_error = manager.reload_sources().await.err().map(|e| e.message);
    let updated = manager.get_source(&id).await;

    Json(json!({
        "ok": true,
        "sourceId": id,
        "file": rel_path,
        "reloaded": reload_error.is_none(),
        "source": updated,
        "reloadError": reload_error,
    }))
    .into_response()
}

pub fn router(manager: SourceManager) -> Router {
    Router::new()
        .route("/search", get(super::unified::unified_search))
        .route("/auth", get(list_source_auth))
        .route("/reload", post(reload_sources))
        .route("/:id/healthcheck", post(source_healthcheck))
        .route(
            "/:id/settings",
            get(get_source_settings).put(update_source_settings),
        )
        .route("/:id/subtitles", post(get_source_subtitles))
        .route("/:id/debrid/check", post(debrid_check))
        .route("/:id/debrid/resolve", post(debrid_resolve))
        .route("/:id/catalog/trending", post(catalog_trending))
        .route("/:id/catalog/season", post(catalog_season))
        .route("/:id/catalog/details", post(catalog_details))
        .route("/:id/search", post(search_source))
        .route("/:id/candidates", post(search_source_candidates))
        .route("/:id/cache", delete(clear_source_cache))
        .route(
            "/:id/matches",
            post(save_source_match).delete(clear_source_matches),
        )
        .route(
            "/:id/matches/:anilist_id",
            get(get_source_match).delete(remove_source_match),
        )
        .route("/:id/episodes", post(get_source_episodes))
        .route("/:id/info", post(get_content_source_info))
        .route("/:id/streams", post(get_source_streams))
        .route(
            "/:id/auth/session",
            post(save_source_auth_session).delete(remove_source_auth_session),
        )
        .route("/:id/auth/browser/start", post(start_source_browser_auth))
        .route(
            "/:id/auth/browser/capture",
            post(capture_source_browser_auth),
        )
        .route("/:id/auth/test", post(test_source_auth))
        .route("/:id/auth/callback", get(source_auth_callback))
        .route(
            "/:id/proxy/:token",
            get(proxy_source_stream).head(head_proxy_source_stream),
        )
        .route(
            "/:id/proxy/:token/playlist.m3u8",
            get(proxy_source_hls_playlist),
        )
        .route(
            "/:id/proxy/:token/hls-asset/:asset_id/:filename",
            get(proxy_source_hls_asset),
        )
        .route("/", get(list_sources))
        .route("/stats", get(get_statistics))
        .route("/enabled", get(list_enabled))
        .route("/priority", get(list_by_priority))
        .route("/type/:type", get(list_by_type))
        .route("/:id", get(get_source))
        .route("/", post(create_source))
        .route("/:id/enable", post(enable_source))
        .route("/:id/disable", post(disable_source))
        .route("/:id/code", get(get_source_code))
        .route(
            "/:id/code/draft",
            put(save_source_code_draft).delete(discard_source_code_draft),
        )
        .route("/:id/code/apply", post(apply_source_code))
        .route("/:id", delete(delete_source))
        .route("/:id", axum::routing::patch(update_source))
        .with_state(manager)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tower::ServiceExt;

    #[tokio::test]
    async fn keeps_source_hls_without_conversion_or_subtitle_extraction_routes() {
        let pool = sqlx::SqlitePool::connect_lazy("sqlite::memory:").unwrap();
        let profiles = crate::infra::profiles::ProfileManager::new_with_pool(pool);
        let app = router(SourceManager::with_profiles(profiles));

        for (suffix, expected) in [
            ("playlist.m3u8", StatusCode::METHOD_NOT_ALLOWED),
            ("hls-asset/1/segment.ts", StatusCode::METHOD_NOT_ALLOWED),
            ("subtitles", StatusCode::NOT_FOUND),
            ("sub/0", StatusCode::NOT_FOUND),
            ("pgs/0", StatusCode::NOT_FOUND),
            ("transcode.m3u8", StatusCode::NOT_FOUND),
            ("hls/0.m4s", StatusCode::NOT_FOUND),
            ("transcode/status", StatusCode::NOT_FOUND),
            ("transcode/stop", StatusCode::NOT_FOUND),
        ] {
            let response = app
                .clone()
                .oneshot(
                    axum::http::Request::builder()
                        .method("OPTIONS")
                        .uri(format!("/animefire/proxy/test-token/{suffix}"))
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), expected, "{suffix}");
        }
    }

    #[test]
    fn qualities_from_streams_preserves_colliding_labels_and_dedupes_urls() {
        let stream = |url: &str, quality: Option<&str>| crate::infra::sources::StreamResult {
            id: None,
            url: url.to_string(),
            stream_type: Some("mp4".to_string()),
            quality: quality.map(str::to_string),
            resolution: None,
            title: None,
            headers: std::collections::HashMap::new(),
            subtitles: Vec::new(),
            raw: Value::Null,
        };
        let qualities = qualities_from_streams(&[
            stream("http://127.0.0.1:8080/a.mp4", Some("720p")),
            stream("http://127.0.0.1:8080/b.mp4", Some("720p")),
            stream("http://127.0.0.1:8080/a.mp4", Some("360p")),
        ]);
        assert_eq!(qualities.len(), 2);
        assert_eq!(
            qualities.get("720p").map(String::as_str),
            Some("http://127.0.0.1:8080/a.mp4")
        );
        assert_eq!(
            qualities.get("720p (2)").map(String::as_str),
            Some("http://127.0.0.1:8080/b.mp4")
        );
    }

    #[tokio::test]
    async fn source_code_draft_and_apply_lifecycle() {
        use axum::body::to_bytes;

        let tmp_root = std::env::temp_dir().join(format!(
            "waluna-source-edit-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let bundled_dir = tmp_root.join("bundled");
        let installed_dir = tmp_root.join("installed");
        let src_dir = installed_dir.join("sample-src");
        std::fs::create_dir_all(&bundled_dir).unwrap();
        std::fs::create_dir_all(&src_dir).unwrap();
        std::fs::write(
            src_dir.join("source.json"),
            r#"{
                "id": "sample-src",
                "name": "Sample Source",
                "version": "1.0.0",
                "file": "./sample-src.js",
                "description": "Test source",
                "sourceType": "anime",
                "enabled": true
            }"#,
        )
        .unwrap();
        std::fs::write(
            src_dir.join("sample-src.js"),
            "export default { id: 'sample-src', search() { return [1]; } };\n",
        )
        .unwrap();

        let pool = sqlx::SqlitePool::connect_lazy("sqlite::memory:").unwrap();
        let profiles = crate::infra::profiles::ProfileManager::new_with_pool(pool.clone());
        let manager = SourceManager::with_all_options(
            profiles,
            Some(pool),
            bundled_dir,
            None,
            Some(installed_dir),
            None,
        );
        manager.reload_sources().await.unwrap();
        let app = router(manager);

        // 1. Save draft to sample-src.js.tmp (installed sample-src.js untouched)
        let res = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method("PUT")
                    .uri("/sample-src/code/draft")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        json!({ "code": "export default { id: 'sample-src', search() { return [2]; } };\n" })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert!(src_dir.join("sample-src.js.tmp").exists());
        assert!(std::fs::read_to_string(src_dir.join("sample-src.js"))
            .unwrap()
            .contains("return [1]"));

        // 2. GET /code returns both installedCode and draftCode
        let res = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method("GET")
                    .uri("/sample-src/code")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body: Value =
            serde_json::from_slice(&to_bytes(res.into_body(), 64 * 1024).await.unwrap()).unwrap();
        assert_eq!(body["hasDraft"], true);
        assert_eq!(body["draftFileName"], "sample-src.js.tmp");

        // 3. Apply without confirm=true rejected
        let res = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method("POST")
                    .uri("/sample-src/code/apply")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        json!({ "code": "export default { id: 'sample-src', search() { return [2]; } };\n", "confirm": false })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);

        // 4. Apply with confirm=true replaces sample-src.js and deletes sample-src.js.tmp
        let res = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method("POST")
                    .uri("/sample-src/code/apply")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        json!({ "code": "export default { id: 'sample-src', search() { return [2]; } };\n", "confirm": true })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert!(!src_dir.join("sample-src.js.tmp").exists());
        assert!(std::fs::read_to_string(src_dir.join("sample-src.js"))
            .unwrap()
            .contains("return [2]"));

        let _ = std::fs::remove_dir_all(&tmp_root);
    }
}

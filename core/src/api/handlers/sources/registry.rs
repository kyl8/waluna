use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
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
}

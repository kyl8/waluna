use axum::{extract::{Query, State}, response::IntoResponse, Json};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::config::AppConfig;
use crate::core::CoreState;
use crate::human_logs::{clear_human_logs, emit_human_log, recent_human_logs, HumanLogTag};
use crate::server_identity::current_server_identity;

use crate::infra::{
    external::{fanarttv::FanartTvClient, metadata_cache, tmdb::TmdbClient, user_keys},
    SharedHttpClient,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyTestRequest {
    provider: String,
    key: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateApiKeysRequest {
    #[serde(default)]
    pub tmdb: Option<Value>,
    #[serde(default)]
    pub fanart_tv: Option<Value>,
}

pub async fn get_config() -> impl IntoResponse {
    let config = AppConfig::active();
    Json(config.full_config_json())
}

pub async fn health_check() -> impl IntoResponse {
    let config = AppConfig::active();
    let identity = current_server_identity();
    let providers = crate::infra::external::circuit_breaker::circuit_breakers().snapshot();

    Json(json!({
        "ok": true,
        "status": "ok",
        "serverId": identity.server_id,
        "name": identity.name,
        "platform": identity.platform,
        "version": identity.version,
        "port": config.server.port,
        "allowLan": identity.allow_lan,
        "startedAtMs": identity.started_at_ms,
        "message": "Waluna Backend is running",
        "providers": providers,
        "server": {
            "host": config.server.host,
            "port": config.server.port
        },
        "features": {
            "anime_search": true,
            "torrent_downloads": true,
            "hls_streaming": true,
            "multiple_sources": true,
            "plugins": cfg!(feature = "plugins")
        }
    }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerLogsQuery {
    #[serde(default)]
    pub since: u64,
}

pub async fn get_server_logs(Query(query): Query<ServerLogsQuery>) -> impl IntoResponse {
    let logs = recent_human_logs(query.since);
    Json(json!({
        "ok": true,
        "count": logs.len(),
        "data": logs
    }))
}

pub async fn clear_server_logs() -> impl IntoResponse {
    clear_human_logs();
    Json(json!({ "ok": true }))
}

pub async fn get_api_key_status() -> impl IntoResponse {
    let tmdb = TmdbClient::new().await;
    let fanarttv = FanartTvClient::new().await;

    Json(json!({
        "ok": true,
        "data": {
            "tmdb": tmdb.is_enabled(),
            "fanartTv": fanarttv.is_enabled(),
        }
    }))
}

fn parse_optional_key_patch(raw: &Option<Value>) -> Option<Option<&str>> {
    match raw {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                Some(None)
            } else {
                Some(Some(trimmed))
            }
        }
        Some(_) => None,
    }
}

pub async fn update_api_keys(
    State(state): State<CoreState>,
    Json(payload): Json<UpdateApiKeysRequest>,
) -> impl IntoResponse {
    let path = user_keys::resolve_user_keys_write_path(&state.paths.data_dir);
    let previous_tmdb = user_keys::read_user_key_at(&path, "tmdb");
    let previous_fanart = user_keys::read_user_key_at(&path, "fanartTv");

    let tmdb_patch = parse_optional_key_patch(&payload.tmdb);
    let fanart_patch = parse_optional_key_patch(&payload.fanart_tv);

    if let Err(err) = user_keys::write_user_keys_patch(&path, tmdb_patch, fanart_patch) {
        emit_human_log(HumanLogTag::ERR, format!("Falha ao salvar API keys: {err}"));
        return Json(json!({
            "ok": false,
            "error": format!("Não foi possível salvar as chaves: {err}")
        }));
    }

    let next_tmdb = user_keys::read_user_key_at(&path, "tmdb");
    let next_fanart = user_keys::read_user_key_at(&path, "fanartTv");

    if previous_tmdb != next_tmdb {
        let _ = metadata_cache::invalidate_tmdb_dependent().await;
    }
    if previous_fanart != next_fanart {
        let _ = metadata_cache::invalidate_fanarttv_dependent().await;
    }

    emit_human_log(HumanLogTag::OK, "Chaves de metadados atualizadas");

    let tmdb = TmdbClient::new().await;
    let fanarttv = FanartTvClient::new().await;
    Json(json!({
        "ok": true,
        "data": {
            "tmdb": tmdb.is_enabled(),
            "fanartTv": fanarttv.is_enabled(),
        }
    }))
}

pub async fn test_api_key(Json(payload): Json<ApiKeyTestRequest>) -> Json<Value> {
    let key = payload.key.trim();
    if key.is_empty() {
        return Json(json!({
            "ok": false,
            "error": "Informe uma chave para testar."
        }));
    }

    let endpoint = match payload.provider.as_str() {
        "tmdb" => "https://api.themoviedb.org/3/configuration",
        "fanarttv" => "https://webservice.fanart.tv/v3/movies/550",
        _ => {
            return Json(json!({
                "ok": false,
                "error": "Provedor de metadados desconhecido."
            }));
        }
    };

    let client = SharedHttpClient::global().await;
    let response = match client
        .get(endpoint)
        .query(&[("api_key", key)])
        .send()
        .await
    {
        Ok(response) => response,
        Err(_) => {
            return Json(json!({
                "ok": false,
                "error": "Não foi possível conectar ao provedor. Verifique sua internet."
            }));
        }
    };
    let status = response.status();

    Json(json!({
        "ok": status.is_success(),
        "status": status.as_u16(),
        "error": (!status.is_success()).then(|| format!("O provedor respondeu HTTP {status}."))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_api_key_rejects_unknown_provider_without_network_request() {
        let response = test_api_key(Json(ApiKeyTestRequest {
            provider: "unknown".into(),
            key: "test-key".into(),
        }))
        .await;

        assert_eq!(response.0["ok"], false);
        assert_eq!(
            response.0["error"],
            "Provedor de metadados desconhecido."
        );
    }

    #[tokio::test]
    async fn test_api_key_rejects_empty_key_without_network_request() {
        let response = test_api_key(Json(ApiKeyTestRequest {
            provider: "tmdb".into(),
            key: "  ".into(),
        }))
        .await;

        assert_eq!(response.0["ok"], false);
        assert_eq!(response.0["error"], "Informe uma chave para testar.");
    }
}

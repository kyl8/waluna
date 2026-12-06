use axum::{
    body::Bytes,
    extract::{Path, Query},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::OnceCell;

use crate::infra::torrent::{
    client::recommended_video_file, Client, ConnectivityInfo, TorrentSeedInfo,
};

#[derive(Deserialize)]
pub struct StartDownloadBody {
    pub magnet: String,
    pub select_files: Option<bool>,
}

#[derive(Deserialize)]
pub struct EncodeParams {
    pub q: String,
}

static CLIENT: OnceCell<Arc<Client>> = OnceCell::const_new();

fn decode_url(encoded: &str) -> String {
    urlencoding::decode(encoded)
        .map(|decoded| decoded.into_owned())
        .unwrap_or_else(|_| encoded.to_string())
}

pub async fn shutdown() {
    if let Some(client) = CLIENT.get() {
        client.shutdown().await;
    }
}

pub(crate) async fn get_client() -> Result<Arc<Client>, String> {
    CLIENT
        .get_or_try_init(|| async { Client::new().await.map(Arc::new).map_err(|e| e.to_string()) })
        .await
        .map_err(|e: String| e.clone())
        .map(Arc::clone)
}

pub async fn start_download(Json(body): Json<StartDownloadBody>) -> Response {
    let magnet = body.magnet.trim();

    if magnet.is_empty() {
        return Json(json!({
            "ok": false,
            "error": "Field 'magnet' is required"
        }))
        .into_response();
    }

    if !magnet.to_ascii_lowercase().starts_with("magnet:?") {
        return Json(json!({
            "ok": false,
            "error": "Field 'magnet' must be a magnet:? link"
        }))
        .into_response();
    }

    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return Json(json!({
                "ok": false,
                "error": format!("Failed to get torrent client: {}", e)
            }))
            .into_response()
        }
    };

    if client.extract_info_hash(magnet).is_none() {
        return Json(json!({
            "ok": false,
            "error": "Field 'magnet' must contain a valid BTIH info hash"
        }))
        .into_response();
    }

    if body.select_files.unwrap_or(false) {
        let download_id = client.start_download_for_file_selection(magnet).await;
        return Json(json!({
            "ok": true,
            "download_id": download_id,
            "magnet": magnet,
            "pending_metadata": true,
            "message": "Torrent metadata inspection started"
        }))
        .into_response();
    }

    match client.start_download(magnet, None).await {
        Ok(download_id) => Json(json!({
            "ok": true,
            "download_id": download_id,
            "magnet": magnet,
            "message": "Download started successfully"
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": format!("Failed to start download: {}", e)
        }))
        .into_response(),
    }
}

pub async fn encode_magnet(Query(params): Query<EncodeParams>) -> Response {
    use std::fmt::Write;

    let magnet = params.q.trim();
    let mut encoded = String::new();

    for c in magnet.chars() {
        match c {
            'A'..='Z' | 'a'..='z' | '0'..='9' | '-' | '_' | '.' | '~' => encoded.push(c),
            _ => {
                for byte in c.to_string().as_bytes() {
                    let _ = write!(encoded, "%{:02X}", byte);
                }
            }
        }
    }

    Json(json!({
        "ok": true,
        "original": magnet,
        "encoded": encoded,
    }))
    .into_response()
}

#[derive(Deserialize)]
pub struct DecodeParams {
    pub encoded: String,
}

#[derive(Deserialize)]
pub struct CompatAddQuery {
    pub is_url: Option<bool>,
}

#[derive(Deserialize)]
pub struct UpdateOnlyFilesBody {
    pub only_files: Vec<usize>,
}

#[derive(Deserialize)]
pub struct ResolveMagnetBody {
    pub url: String,
}

pub async fn decode_magnet(Query(params): Query<DecodeParams>) -> Response {
    let decoded = decode_url(params.encoded.trim());
    Json(json!({
        "ok": true,
        "encoded": params.encoded,
        "decoded": decoded,
    }))
    .into_response()
}

#[derive(Deserialize)]
pub struct StatusParams {
    pub id: Option<String>,
    pub pretty: Option<String>,
}

pub async fn status(Query(params): Query<StatusParams>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    let Some(download_id) = params.id else {
        return error_response(StatusCode::BAD_REQUEST, "Query parameter 'id' is required");
    };

    if let Some(error) = client.pending_download_error(&download_id).await {
        let payload = json!({
            "ok": false,
            "download_id": download_id,
            "pending": false,
            "error": error,
        });
        return json_response(payload, params.pretty.as_deref());
    }

    if client.is_download_pending(&download_id).await {
        let payload = json!({
            "ok": true,
            "download_id": download_id,
            "pending": true,
            "status": "preparing_metadata",
            "name": download_id,
        });
        return json_response(payload, params.pretty.as_deref());
    }

    match client.get_progress(&download_id).await {
        Ok(info) => {
            let payload = json!({
                "ok": true,
                "download_id": download_id,
                "progress": info.progress,
                "downloaded": info.downloaded,
                "total": info.total,
                "status": info.status,
                "download_speed": info.download_speed,
                "upload_speed": info.upload_speed,
                "uploaded_total": info.uploaded_total,
                "peers": info.peers,
                "peers_seen": info.peers_seen,
                "peers_queued": info.peers_queued,
                "peers_dead": info.peers_dead,
                "estimated_seeders": info.estimated_seeders,
                "estimated_leechers": info.estimated_leechers,
                "age_secs": info.age_secs,
                "eta": info.eta,
                "name": info.name,
            });
            json_response(payload, params.pretty.as_deref())
        }
        Err(e) => error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("Failed to get status: {}", e),
        ),
    }
}

#[derive(Deserialize)]
pub struct StopBody {
    pub id: String,
    pub trash: Option<bool>,
}

pub async fn stop_download(Json(body): Json<StopBody>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return Json(json!({
                "ok": false,
                "error": format!("Failed to get torrent client: {}", e)
            }))
            .into_response()
        }
    };

    match client
        .stop_download(&body.id, body.trash.unwrap_or(false))
        .await
    {
        Ok(()) => {
            crate::api::handlers::ws::socket_hub().remove_download(&body.id);
            Json(json!({
                "ok": true,
                "downloadId": body.id,
                "message": "Download stopped successfully"
            }))
            .into_response()
        }
        Err(e) => Json(json!({
            "ok": false,
            "error": format!("Failed to stop download: {}", e)
        }))
        .into_response(),
    }
}

pub async fn progress(Query(params): Query<StatusParams>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    let Some(download_id) = params.id else {
        return error_response(StatusCode::BAD_REQUEST, "Query parameter 'id' is required");
    };

    let list = client.list_downloads().await;

    if let Some(info) = list.iter().find(|d| d.download_id == download_id) {
        let payload = json!({ "ok": true, "download": info });
        json_response(payload, params.pretty.as_deref())
    } else {
        error_response(
            StatusCode::NOT_FOUND,
            &format!("Download not found: {}", download_id),
        )
    }
}

pub async fn list_files(Query(params): Query<HashMap<String, String>>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    let list = client.list_downloads().await;
    let payload = json!({
        "ok": true,
        "downloads": list,
        "count": list.len(),
    });
    json_response(payload, params.get("pretty").map(|s| s.as_str()))
}

pub async fn get_torrent_files(
    axum::extract::Path(download_id): axum::extract::Path<String>,
) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    if let Some(error) = client.pending_download_error(&download_id).await {
        let payload = json!({
            "ok": false,
            "download_id": download_id,
            "pending": false,
            "error": error,
            "files": [],
            "count": 0,
        });
        return json_response(payload, None);
    }

    if client.is_download_pending(&download_id).await {
        let payload = json!({
            "ok": true,
            "download_id": download_id,
            "pending": true,
            "files": [],
            "count": 0,
        });
        return json_response(payload, None);
    }

    match client.list_torrent_files(&download_id).await {
        Ok(files) => {
            let recommended_file = recommended_video_file(&files);
            let payload = json!({
                "ok": true,
                "download_id": download_id,
                "files": files,
                "count": files.len(),
                "recommended_file": recommended_file,
            });
            json_response(payload, None)
        }
        Err(e) => error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("Failed to list torrent files: {}", e),
        ),
    }
}

fn error_response(status: StatusCode, message: &str) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
        .body(json!({"ok": false, "error": message}).to_string().into())
        .unwrap()
}

fn json_response(payload: serde_json::Value, pretty: Option<&str>) -> Response {
    let is_pretty = pretty
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);

    if is_pretty {
        match serde_json::to_string_pretty(&payload) {
            Ok(s) => Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
                .body(s.into())
                .unwrap(),
            Err(e) => error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Serialization failed: {}", e),
            ),
        }
    } else {
        Json(payload).into_response()
    }
}

// ============ SEED ENDPOINTS ============

/// Lista todos os torrents da sessão com estatísticas completas de seed
pub async fn seed_list(Query(params): Query<HashMap<String, String>>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    let torrents = client.list_session_torrents().await;

    let stats = TorrentDashboardStats::from_torrents(&torrents);

    let connectivity = client.connectivity_info();

    let payload = json!({
        "ok": true,
        "torrents": torrents,
        "count": torrents.len(),
        "seeding": stats.seeding,
        "downloading": stats.downloading,
        "stats": stats,
        "connectivity": connectivity,
    });

    json_response(payload, params.get("pretty").map(|s| s.as_str()))
}

/// View model agregado para o dashboard. O core percorre a sessao uma vez e o
/// renderer recebe apenas os totais que apresenta.
#[derive(Debug, Default, Serialize)]
struct TorrentDashboardStats {
    total_uploaded_bytes: u64,
    total_downloaded_bytes: u64,
    total_upload_speed_mbps: f64,
    total_download_speed_mbps: f64,
    total_peers_connected: u32,
    total_peers_seen: u32,
    total_peers_queued: u32,
    total_peers_dead: u32,
    seeding: usize,
    downloading: usize,
}

impl TorrentDashboardStats {
    fn from_torrents(torrents: &[TorrentSeedInfo]) -> Self {
        torrents.iter().fold(Self::default(), |mut stats, torrent| {
            stats.total_uploaded_bytes += torrent.uploaded_bytes;
            stats.total_downloaded_bytes += torrent.progress_bytes;
            stats.total_upload_speed_mbps += torrent.upload_speed_mbps;
            stats.total_download_speed_mbps += torrent.download_speed_mbps;
            stats.total_peers_connected += torrent.peers_connected;
            stats.total_peers_seen += torrent.peers_seen;
            stats.total_peers_queued += torrent.peers_queued;
            stats.total_peers_dead += torrent.peers_dead;
            stats.seeding += usize::from(torrent.is_seeding);
            stats.downloading += usize::from(!torrent.finished);
            stats
        })
    }
}

/// Acesso público para listar todos os torrents da sessão (usado pelo monitor TUI)
pub async fn try_list_all_torrents() -> Vec<TorrentSeedInfo> {
    match CLIENT.get() {
        Some(client) => client.list_session_torrents().await,
        None => Vec::new(),
    }
}

/// Aplica a regra de upload speed = 1.5x do download speed.
/// Quando não há downloads ativos, upload é ilimitado para maximizar seeding.
pub async fn enforce_speed_ratio() {
    if let Some(client) = CLIENT.get() {
        client.enforce_upload_speed_ratio().await;
    }
}

/// Retorna info de conectividade (para TUI e diagnóstico)
pub async fn try_get_connectivity() -> Option<ConnectivityInfo> {
    CLIENT.get().map(|c| c.connectivity_info())
}

pub async fn get_peers(axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.get_peers(&id).await {
        Ok(peers) => {
            let payload = json!({
                "ok": true,
                "peers": peers,
            });
            Json(payload).into_response()
        }
        Err(e) => error_response(
            StatusCode::NOT_FOUND,
            &format!("Peers not found or torrent not live: {}", e),
        ),
    }
}

pub async fn compat_list_torrents() -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    Json(client.list_torrents_compat().await).into_response()
}

pub async fn compat_add_torrent(Query(params): Query<CompatAddQuery>, body: Bytes) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client
        .add_from_bytes_or_url(body.to_vec(), params.is_url)
        .await
    {
        Ok(download_id) => Json(json!({
            "id": download_id,
            "ok": true,
        }))
        .into_response(),
        Err(e) => error_response(
            StatusCode::BAD_REQUEST,
            &format!("Failed to add torrent: {}", e),
        ),
    }
}

pub async fn compat_torrent_details(Path(id): Path<String>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.torrent_details_compat(&id).await {
        Ok(details) => Json(details).into_response(),
        Err(e) => error_response(StatusCode::NOT_FOUND, &format!("Torrent not found: {}", e)),
    }
}

pub async fn compat_torrent_haves(Path(id): Path<String>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.torrent_haves(&id).await {
        Ok(haves) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .body(haves.into())
            .unwrap(),
        Err(e) => error_response(
            StatusCode::NOT_FOUND,
            &format!("Failed to get haves: {}", e),
        ),
    }
}

pub async fn compat_torrent_pause(Path(id): Path<String>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.pause_torrent(&id).await {
        Ok(()) => Json(json!({ "ok": true, "downloadId": id })).into_response(),
        Err(e) => error_response(
            StatusCode::BAD_REQUEST,
            &format!("Failed to pause torrent: {}", e),
        ),
    }
}

pub async fn compat_torrent_start(Path(id): Path<String>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.start_torrent(&id).await {
        Ok(()) => Json(json!({ "ok": true, "downloadId": id })).into_response(),
        Err(e) => error_response(
            StatusCode::BAD_REQUEST,
            &format!("Failed to start torrent: {}", e),
        ),
    }
}

pub async fn compat_torrent_forget(Path(id): Path<String>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.forget_torrent(&id).await {
        Ok(()) => {
            crate::api::handlers::ws::socket_hub().remove_download(&id);
            Json(json!({ "ok": true, "downloadId": id })).into_response()
        }
        Err(e) => error_response(
            StatusCode::BAD_REQUEST,
            &format!("Failed to forget torrent: {}", e),
        ),
    }
}

pub async fn compat_torrent_delete(Path(id): Path<String>) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.delete_torrent(&id).await {
        Ok(()) => {
            crate::api::handlers::ws::socket_hub().remove_download(&id);
            Json(json!({ "ok": true, "downloadId": id })).into_response()
        }
        Err(e) => error_response(
            StatusCode::BAD_REQUEST,
            &format!("Failed to delete torrent: {}", e),
        ),
    }
}

pub async fn compat_torrent_update_only_files(
    Path(id): Path<String>,
    Json(body): Json<UpdateOnlyFilesBody>,
) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    let files = body
        .only_files
        .into_iter()
        .collect::<std::collections::HashSet<_>>();
    match client.update_only_files(&id, &files).await {
        Ok(()) => Json(json!({})).into_response(),
        Err(e) => error_response(
            StatusCode::BAD_REQUEST,
            &format!("Failed to update only_files: {}", e),
        ),
    }
}

pub async fn compat_stats() -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    Json(client.global_stats()).into_response()
}

pub async fn compat_dht_stats() -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.dht_stats() {
        Some(v) => Json(v).into_response(),
        None => error_response(StatusCode::BAD_REQUEST, "DHT is disabled"),
    }
}

pub async fn compat_dht_table() -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.dht_table() {
        Some(v) => Json(v).into_response(),
        None => error_response(StatusCode::BAD_REQUEST, "DHT is disabled"),
    }
}

pub async fn compat_resolve_magnet(
    headers: axum::http::HeaderMap,
    Json(body): Json<ResolveMagnetBody>,
) -> Response {
    let client = match get_client().await {
        Ok(c) => c,
        Err(e) => {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to get torrent client: {}", e),
            )
        }
    };

    match client.resolve_magnet(body.url.trim()).await {
        Ok(resolved) => {
            if headers
                .get(header::ACCEPT)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.contains("application/json"))
            {
                return Json(json!({
                    "name": resolved.suggested_name,
                    "bytes": resolved.torrent_bytes,
                }))
                .into_response();
            }

            let mut builder = Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/x-bittorrent");
            if let Some(name) = resolved.suggested_name {
                let safe_name: String = name
                    .chars()
                    .filter(|ch| {
                        ch.is_ascii()
                            && !ch.is_control()
                            && !matches!(ch, '"' | '\\' | '/' | ';')
                    })
                    .take(180)
                    .collect();
                let filename = if safe_name.trim().is_empty() {
                    "download".to_string()
                } else {
                    safe_name.trim().to_string()
                };
                builder = builder.header(
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"{}.torrent\"", filename),
                );
            }
            builder
                .body(resolved.torrent_bytes.into())
                .unwrap_or_else(|_| {
                    error_response(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "Failed to build torrent response",
                    )
                })
        }
        Err(e) => error_response(
            StatusCode::BAD_REQUEST,
            &format!("Failed to resolve magnet: {}", e),
        ),
    }
}

pub async fn compat_set_rust_log(_body: String) -> Response {
    Json(json!({
        "ok": false,
        "rust_log": std::env::var("RUST_LOG").ok(),
        "note": "Dynamic RUST_LOG mutation is disabled for thread safety"
    }))
    .into_response()
}

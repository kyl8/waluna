use axum::{
    extract::{Path, Query},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Arc;
use tokio::sync::OnceCell;

use crate::infra::torrent::{
    client::recommended_video_file, Client, TorrentSeedInfo,
};

#[derive(Deserialize)]
pub struct StartDownloadBody {
    pub magnet: String,
    pub select_files: Option<bool>,
    pub only_files: Option<Vec<usize>>,
}

static CLIENT: OnceCell<Arc<Client>> = OnceCell::const_new();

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
        let (download_id, already_active) =
            client.start_download_for_file_selection(magnet).await;
        return Json(json!({
            "ok": true,
            "download_id": download_id,
            "already_active": already_active,
            "magnet": magnet,
            "pending_metadata": true,
            "message": "Torrent metadata inspection started"
        }))
        .into_response();
    }

    match client.start_download(magnet, body.only_files).await {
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

#[derive(Deserialize)]
pub struct UpdateOnlyFilesBody {
    pub only_files: Vec<usize>,
}

#[derive(Deserialize)]
pub struct StatusParams {
    pub id: Option<String>,
}

pub async fn status(Query(params): Query<StatusParams>) -> Response {
    let client = match torrent_http_client().await {
        Ok(client) => client,
        Err(response) => return response,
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
        return Json(payload).into_response();
    }

    if client.is_download_pending(&download_id).await {
        let payload = json!({
            "ok": true,
            "download_id": download_id,
            "pending": true,
            "status": "preparing_metadata",
            "name": download_id,
        });
        return Json(payload).into_response();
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
            Json(payload).into_response()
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

pub async fn list_files() -> Response {
    let client = match torrent_http_client().await {
        Ok(client) => client,
        Err(response) => return response,
    };

    let list = client.list_downloads().await;
    let payload = json!({
        "ok": true,
        "downloads": list,
        "count": list.len(),
    });
    Json(payload).into_response()
}

pub async fn get_torrent_files(
    axum::extract::Path(download_id): axum::extract::Path<String>,
) -> Response {
    let client = match torrent_http_client().await {
        Ok(client) => client,
        Err(response) => return response,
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
        return Json(payload).into_response();
    }

    if client.is_download_pending(&download_id).await {
        let payload = json!({
            "ok": true,
            "download_id": download_id,
            "pending": true,
            "files": [],
            "count": 0,
        });
        return Json(payload).into_response();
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
            Json(payload).into_response()
        }
        Err(e) => error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("Failed to list torrent files: {}", e),
        ),
    }
}

async fn torrent_http_client() -> Result<Arc<Client>, Response> {
    get_client().await.map_err(|error| {
        error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("Failed to get torrent client: {error}"),
        )
    })
}

fn error_response(status: StatusCode, message: &str) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
        .body(json!({"ok": false, "error": message}).to_string().into())
        .unwrap()
}

// ============ SEED ENDPOINTS ============

/// Lista todos os torrents da sessão com estatísticas completas de seed
pub async fn seed_list() -> Response {
    let client = match torrent_http_client().await {
        Ok(client) => client,
        Err(response) => return response,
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

    Json(payload).into_response()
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

pub async fn get_peers(axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    let client = match torrent_http_client().await {
        Ok(client) => client,
        Err(response) => return response,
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

pub async fn torrent_pause(Path(id): Path<String>) -> Response {
    set_paused(id, true).await
}

pub async fn torrent_start(Path(id): Path<String>) -> Response {
    set_paused(id, false).await
}

async fn set_paused(id: String, paused: bool) -> Response {
    let client = match torrent_http_client().await {
        Ok(client) => client,
        Err(response) => return response,
    };
    match client.set_paused(&id, paused).await {
        Ok(()) => Json(json!({ "ok": true, "downloadId": id })).into_response(),
        Err(error) => {
            let action = if paused { "pause" } else { "start" };
            error_response(
                StatusCode::BAD_REQUEST,
                &format!("Failed to {action} torrent: {error}"),
            )
        }
    }
}

pub async fn torrent_update_only_files(
    Path(id): Path<String>,
    Json(body): Json<UpdateOnlyFilesBody>,
) -> Response {
    let client = match torrent_http_client().await {
        Ok(client) => client,
        Err(response) => return response,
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

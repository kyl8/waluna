use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

const PLAYBACK_TICKET_TTL_SECONDS: u64 = 300;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct PlaybackTicketRequest {
    playback_id: String,
    preferred_mode: Option<String>,
    stream_path: Option<String>,
    fallback_hls_path: Option<String>,
    mode_hint: Option<String>,
    mime_type: Option<String>,
    resume_ms: Option<u64>,
    client_type: Option<String>,
    playback_engine: Option<String>,
    capabilities: Option<Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub struct PlaybackTicketResponse {
    ok: bool,
    playback_id: String,
    mode: String,
    stream_path: String,
    mime_type: String,
    headers: BTreeMap<String, String>,
    expires_in: u64,
    resume_ms: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
struct PlaybackTicketErrorBody {
    ok: bool,
    code: &'static str,
    message: &'static str,
}

#[derive(Debug)]
struct PlaybackTicketError {
    status: StatusCode,
    code: &'static str,
    message: &'static str,
}

impl PlaybackTicketError {
    fn bad_request(code: &'static str, message: &'static str) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            code,
            message,
        }
    }

    fn conflict(code: &'static str, message: &'static str) -> Self {
        Self {
            status: StatusCode::CONFLICT,
            code,
            message,
        }
    }
}

impl IntoResponse for PlaybackTicketError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(PlaybackTicketErrorBody {
                ok: false,
                code: self.code,
                message: self.message,
            }),
        )
            .into_response()
    }
}

pub async fn playback_ticket(Json(request): Json<PlaybackTicketRequest>) -> Response {
    match build_playback_ticket(request) {
        Ok(ticket) => (StatusCode::OK, Json(ticket)).into_response(),
        Err(error) => error.into_response(),
    }
}

fn build_playback_ticket(
    request: PlaybackTicketRequest,
) -> Result<PlaybackTicketResponse, PlaybackTicketError> {
    let playback_id = validate_playback_id(&request.playback_id)?;
    let preferred_mode = normalize_mode(request.preferred_mode.as_deref())?;
    let _client_type = request.client_type.as_deref().unwrap_or("unknown");
    let _playback_engine = request.playback_engine.as_deref().unwrap_or("unknown");
    let _capabilities = request.capabilities.as_ref();

    let primary_path = request
        .stream_path
        .as_deref()
        .ok_or_else(|| {
            PlaybackTicketError::bad_request(
                "STREAM_PATH_REQUIRED",
                "stream_path local obrigatorio para playback nativo.",
            )
        })
        .and_then(validate_local_stream_path)?;

    let fallback_hls_path = request
        .fallback_hls_path
        .as_deref()
        .map(validate_local_stream_path)
        .transpose()?;

    let stream_path = match preferred_mode {
        "hls" => match fallback_hls_path {
            Some(path) if is_hls_path(&path) => path,
            _ if is_hls_path(&primary_path) => primary_path,
            _ => {
                return Err(PlaybackTicketError::conflict(
                    "HLS_FALLBACK_UNAVAILABLE",
                    "HLS ainda nao esta disponivel para este playback.",
                ))
            }
        },
        _ => primary_path,
    };

    let mode = detect_mode(&stream_path, request.mode_hint.as_deref());
    let mime_type = detect_mime_type(&stream_path, mode, request.mime_type.as_deref());
    let mut headers = BTreeMap::new();
    headers.insert("X-Waluna-Playback".to_string(), generate_ticket_token());

    Ok(PlaybackTicketResponse {
        ok: true,
        playback_id,
        mode: mode.to_string(),
        stream_path,
        mime_type,
        headers,
        expires_in: PLAYBACK_TICKET_TTL_SECONDS,
        resume_ms: request.resume_ms.unwrap_or(0),
    })
}

fn validate_playback_id(value: &str) -> Result<String, PlaybackTicketError> {
    let id = value.trim();
    if id.is_empty() || id.len() > 160 {
        return Err(PlaybackTicketError::bad_request(
            "INVALID_PLAYBACK_ID",
            "playback_id invalido.",
        ));
    }
    if id.chars().any(|ch| ch.is_control()) {
        return Err(PlaybackTicketError::bad_request(
            "INVALID_PLAYBACK_ID",
            "playback_id invalido.",
        ));
    }
    Ok(id.to_string())
}

fn normalize_mode(mode: Option<&str>) -> Result<&'static str, PlaybackTicketError> {
    match mode.unwrap_or("auto").trim().to_ascii_lowercase().as_str() {
        "" | "auto" => Ok("auto"),
        "direct" => Ok("direct"),
        "hls" => Ok("hls"),
        _ => Err(PlaybackTicketError::bad_request(
            "INVALID_PLAYBACK_MODE",
            "preferred_mode precisa ser auto, direct ou hls.",
        )),
    }
}

fn validate_local_stream_path(value: &str) -> Result<String, PlaybackTicketError> {
    let path = value.trim();
    if path.is_empty()
        || path.len() > 2048
        || !path.starts_with('/')
        || path.starts_with("//")
        || path.contains('\\')
        || path.contains("://")
        || path.chars().any(|ch| ch.is_control())
    {
        return Err(PlaybackTicketError::bad_request(
            "INVALID_STREAM_PATH",
            "stream_path precisa ser rota local relativa do Waluna.",
        ));
    }

    let route = path.strip_prefix("/api/").unwrap_or(path);
    let route = if route.starts_with('/') {
        route.to_string()
    } else {
        format!("/{route}")
    };
    let route_path = route.split('?').next().unwrap_or(route.as_str());
    let allowed = route_path == "/stream"
        || route_path.starts_with("/stream/")
        || route_path.starts_with("/streams/")
        || route_path.starts_with("/hls/")
        || route_path.starts_with("/sources/")
        || route_path.starts_with("/torrents/");

    if !allowed {
        return Err(PlaybackTicketError::bad_request(
            "UNSUPPORTED_STREAM_PATH",
            "stream_path nao aponta para rota local de video.",
        ));
    }

    Ok(path.to_string())
}

fn detect_mode(path: &str, hint: Option<&str>) -> &'static str {
    if is_hls_path(path) {
        return "hls";
    }
    match hint.unwrap_or("").trim().to_ascii_lowercase().as_str() {
        "hls" => "hls",
        _ => "direct",
    }
}

fn is_hls_path(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    path.contains(".m3u8") || path.contains("/hls/") || path.contains("/playlist")
}

fn detect_mime_type(path: &str, mode: &str, provided: Option<&str>) -> String {
    if mode == "hls" {
        return "application/x-mpegURL".to_string();
    }

    if let Some(mime) = provided {
        let mime = mime.trim();
        if !mime.is_empty()
            && mime.len() <= 128
            && !mime.chars().any(|ch| ch.is_control() || ch == ';')
        {
            return mime.to_string();
        }
    }

    let lower = path.to_ascii_lowercase();
    if lower.contains(".mp4") {
        "video/mp4".to_string()
    } else if lower.contains(".mkv") {
        "video/x-matroska".to_string()
    } else if lower.contains(".webm") {
        "video/webm".to_string()
    } else {
        "application/octet-stream".to_string()
    }
}

fn generate_ticket_token() -> String {
    let mut bytes = [0u8; 24];
    OsRng.fill_bytes(&mut bytes);
    format!("waluna_pb_{}", URL_SAFE_NO_PAD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_api_prefixed_local_routes() {
        let path = validate_local_stream_path("/api/hls/playlist/abc?fileIndex=0").unwrap();
        assert_eq!(path, "/api/hls/playlist/abc?fileIndex=0");
    }

    #[test]
    fn accepts_api_prefixed_source_transcode_routes() {
        let path =
            validate_local_stream_path("/api/sources/anitsu/proxy/token/transcode.m3u8").unwrap();
        assert_eq!(path, "/api/sources/anitsu/proxy/token/transcode.m3u8");
    }

    #[test]
    fn rejects_external_urls() {
        assert!(validate_local_stream_path("https://example.com/video.mp4").is_err());
        assert!(validate_local_stream_path("//example.com/video.mp4").is_err());
    }
}

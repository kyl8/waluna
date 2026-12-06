use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use axum::extract::{ConnectInfo, Path};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::Json;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::RwLock;

const PAIR_TTL: Duration = Duration::from_secs(5 * 60);
const PAIR_SESSION_MAX_ITEMS: usize = 32;
const PAIRED_DEVICE_MAX_ITEMS: usize = 64;
const PAIR_BROWSER_SESSION_MAX_ITEMS: usize = 64;
static PAIR_COUNTER: AtomicU64 = AtomicU64::new(1);
static PAIR_STATE: OnceLock<Arc<RwLock<PairState>>> = OnceLock::new();

#[derive(Debug, Default)]
struct PairState {
    sessions: HashMap<String, PairSession>,
    devices: HashMap<String, PairedDevice>,
    browser_sessions: HashMap<String, String>,
}

#[derive(Debug, Clone)]
struct PairSession {
    secret: String,
    created_at: Instant,
    used: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PairedDevice {
    id: String,
    name: String,
    ip: String,
    last_activity: String,
    revoked: bool,
    #[serde(skip)]
    created_at: Instant,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePairSessionRequest {
    #[serde(default)]
    pub instance_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimPairSessionRequest {
    pub session_id: String,
    pub secret: String,
    #[serde(default)]
    pub device_name: Option<String>,
}

async fn pair_state() -> Arc<RwLock<PairState>> {
    PAIR_STATE
        .get_or_init(|| Arc::new(RwLock::new(PairState::default())))
        .clone()
}

pub async fn pair_page() -> Html<&'static str> {
    Html(
        r#"<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Conectar ao Waluna</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07090f;color:#f4f4f5;font-family:Inter,system-ui,sans-serif}.box{width:min(92vw,430px);padding:24px;border:1px solid #27272a;border-radius:14px;background:#0d111a}button{width:100%;height:44px;border:0;border-radius:10px;background:#f4f4f5;color:#09090b;font-weight:800}.muted{color:#a1a1aa;font-size:14px;line-height:1.45}.err{color:#fca5a5}</style></head><body><main class="box"><h1>Conectar ao Waluna</h1><p id="status" class="muted">Validando pareamento local...</p><button id="open" hidden>Abrir Waluna</button></main><script>(()=>{const status=document.getElementById('status');const btn=document.getElementById('open');const hash=new URLSearchParams(location.hash.slice(1));const session=hash.get('session');const secret=hash.get('secret');history.replaceState(null,'','/pair');if(!session||!secret){status.textContent='QR Code inválido ou expirado.';status.className='muted err';return;}fetch('/pair/claim',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:session,secret,deviceName:navigator.userAgent.slice(0,80)})}).then(r=>r.json()).then(data=>{if(!data.ok)throw new Error(data.error||'Pareamento recusado');status.textContent='Dispositivo conectado. Abrindo biblioteca...';btn.hidden=false;btn.onclick=()=>{location.href='/library'};setTimeout(()=>{location.href='/library'},700)}).catch(err=>{status.textContent=err.message||'Não foi possível parear.';status.className='muted err'})})()</script></body></html>"#,
    )
}

pub async fn create_pair_session(
    headers: HeaderMap,
    Json(_req): Json<CreatePairSessionRequest>,
) -> impl IntoResponse {
    let session_id = format!("pair_{}", PAIR_COUNTER.fetch_add(1, Ordering::Relaxed));
    let secret = secure_token("sec");
    let local_base = request_base_url(&headers);
    let local_url = format!(
        "{}/pair#session={}&secret={}",
        local_base, session_id, secret
    );
    let public_url = format!(
        "https://waluna.kyl8.dev/pair#host={}&session={}&secret={}",
        local_base.trim_start_matches("http://"),
        session_id,
        secret
    );

    let state = pair_state().await;
    let mut guard = state.write().await;
    cleanup_expired_sessions(&mut guard);
    if guard.sessions.len() >= PAIR_SESSION_MAX_ITEMS {
        if let Some(oldest) = guard
            .sessions
            .iter()
            .max_by_key(|(_, session)| session.created_at.elapsed())
            .map(|(id, _)| id.clone())
        {
            guard.sessions.remove(&oldest);
        }
    }
    guard.sessions.insert(
        session_id.clone(),
        PairSession {
            secret,
            created_at: Instant::now(),
            used: false,
        },
    );
    drop(guard);

    Json(json!({
        "ok": true,
        "sessionId": session_id,
        "ttlSeconds": PAIR_TTL.as_secs(),
        "localUrl": local_url,
        "publicUrl": public_url,
    }))
}

pub async fn claim_pair_session(
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(req): Json<ClaimPairSessionRequest>,
) -> Response {
    let state = pair_state().await;
    let mut guard = state.write().await;
    cleanup_expired_sessions(&mut guard);

    let Some(session) = guard.sessions.get_mut(&req.session_id) else {
        return pair_error(
            StatusCode::NOT_FOUND,
            "Sessão de pareamento expirada ou inexistente",
        );
    };
    if session.used || session.created_at.elapsed() > PAIR_TTL {
        return pair_error(StatusCode::GONE, "QR Code expirado ou já usado");
    }
    if session.secret != req.secret {
        return pair_error(StatusCode::UNAUTHORIZED, "Segredo de pareamento inválido");
    }

    session.used = true;
    let device_id = secure_token("dev");
    let browser_session = secure_token("sess");
    let device = PairedDevice {
        id: device_id.clone(),
        name: req
            .device_name
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| "Chrome Mobile".to_string()),
        ip: addr.ip().to_string(),
        last_activity: chrono::Utc::now().to_rfc3339(),
        revoked: false,
        created_at: Instant::now(),
    };
    guard.devices.insert(device_id.clone(), device);
    guard
        .browser_sessions
        .insert(browser_session.clone(), device_id.clone());
    enforce_pair_limits(&mut guard);

    let mut response = Json(json!({ "ok": true, "deviceId": device_id })).into_response();
    let cookie = format!(
        "waluna_local_session={}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000",
        browser_session
    );
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response
}

pub async fn list_devices() -> impl IntoResponse {
    let state = pair_state().await;
    let devices: Vec<_> = state.read().await.devices.values().cloned().collect();
    Json(json!({ "ok": true, "data": devices }))
}

pub async fn revoke_device(Path(device_id): Path<String>) -> impl IntoResponse {
    let state = pair_state().await;
    let mut guard = state.write().await;
    if let Some(device) = guard.devices.get_mut(&device_id) {
        device.revoked = true;
    }
    guard
        .browser_sessions
        .retain(|_, paired_device_id| paired_device_id != &device_id);
    crate::api::handlers::ws::socket_hub().emit(
        "device.revoked",
        None,
        json!({ "device_id": device_id }),
    );
    Json(json!({ "ok": true }))
}

pub async fn revoke_all_devices() -> impl IntoResponse {
    let state = pair_state().await;
    let mut guard = state.write().await;
    for device in guard.devices.values_mut() {
        device.revoked = true;
    }
    guard.browser_sessions.clear();
    crate::api::handlers::ws::socket_hub().emit("device.revoked", None, json!({ "all": true }));
    Json(json!({ "ok": true }))
}

pub async fn validate_local_session_cookie(headers: &HeaderMap) -> bool {
    let Some(session) = headers
        .get(header::COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(extract_local_session_cookie)
    else {
        return false;
    };

    let state = pair_state().await;
    let guard = state.read().await;
    let Some(device_id) = guard.browser_sessions.get(&session) else {
        return false;
    };
    guard
        .devices
        .get(device_id)
        .is_some_and(|device| !device.revoked)
}

fn cleanup_expired_sessions(state: &mut PairState) {
    state
        .sessions
        .retain(|_, session| !session.used && session.created_at.elapsed() <= PAIR_TTL);
}

fn enforce_pair_limits(state: &mut PairState) {
    while state.devices.len() > PAIRED_DEVICE_MAX_ITEMS {
        let evicted = state
            .devices
            .iter()
            .filter(|(_, device)| device.revoked)
            .max_by_key(|(_, device)| device.created_at.elapsed())
            .or_else(|| {
                state
                    .devices
                    .iter()
                    .max_by_key(|(_, device)| device.created_at.elapsed())
            })
            .map(|(id, _)| id.clone());
        let Some(evicted) = evicted else {
            break;
        };
        state.devices.remove(&evicted);
        state
            .browser_sessions
            .retain(|_, device_id| device_id != &evicted);
    }

    state.browser_sessions.retain(|_, device_id| {
        state
            .devices
            .get(device_id)
            .is_some_and(|device| !device.revoked)
    });
    while state.browser_sessions.len() > PAIR_BROWSER_SESSION_MAX_ITEMS {
        let Some(session) = state.browser_sessions.keys().next().cloned() else {
            break;
        };
        state.browser_sessions.remove(&session);
    }
}

fn secure_token(prefix: &str) -> String {
    let mut bytes = [0_u8; 32];
    OsRng.fill_bytes(&mut bytes);
    format!("{}_{}", prefix, URL_SAFE_NO_PAD.encode(bytes))
}

fn request_base_url(headers: &HeaderMap) -> String {
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("127.0.0.1:3000");
    format!("http://{}", host)
}

fn pair_error(status: StatusCode, message: &str) -> Response {
    (status, Json(json!({ "ok": false, "error": message }))).into_response()
}

fn extract_local_session_cookie(cookie: &str) -> Option<String> {
    cookie.split(';').find_map(|part| {
        let (key, value) = part.trim().split_once('=')?;
        (key == "waluna_local_session" || key == "waluna_device_session").then(|| value.to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paired_devices_and_browser_sessions_are_bounded() {
        let mut state = PairState::default();
        for index in 0..(PAIRED_DEVICE_MAX_ITEMS + 8) {
            let id = format!("device-{}", index);
            state.devices.insert(
                id.clone(),
                PairedDevice {
                    id: id.clone(),
                    name: id.clone(),
                    ip: "127.0.0.1".to_string(),
                    last_activity: String::new(),
                    revoked: index < 4,
                    created_at: Instant::now() - Duration::from_secs(index as u64),
                },
            );
            state
                .browser_sessions
                .insert(format!("session-{}", index), id);
        }

        enforce_pair_limits(&mut state);

        assert_eq!(state.devices.len(), PAIRED_DEVICE_MAX_ITEMS);
        assert!(state.browser_sessions.len() <= PAIR_BROWSER_SESSION_MAX_ITEMS);
        assert!(state.devices.values().all(|device| !device.revoked));
        assert!(state
            .browser_sessions
            .values()
            .all(|device_id| state.devices.contains_key(device_id)));
    }
}

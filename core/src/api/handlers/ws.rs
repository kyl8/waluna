use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::ConnectInfo;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::broadcast;
use tokio::time;
use tracing::{debug, warn};

const SOCKET_VERSION: u8 = 1;
const MAX_CLIENT_MESSAGE_BYTES: usize = 16 * 1024;
const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(25);
const CLIENT_IDLE_TIMEOUT: Duration = Duration::from_secs(90);

static EVENT_COUNTER: AtomicU64 = AtomicU64::new(1);
static SOCKET_HUB: OnceLock<WalunaSocketHub> = OnceLock::new();

const DEFAULT_TOPICS: &[&str] = &["downloads", "plugins", "rooms"];
const VALID_TOPICS: &[&str] = &["downloads", "plugins", "rooms", "observability", "debug"];

const CLIENT_MESSAGE_TYPES: &[&str] = &[
    "client.subscribe",
    "client.unsubscribe",
    "client.heartbeat",
    "debug.ping",
    "observability.player.open",
    "observability.player.milestone",
    "observability.player.failed",
    "observability.player.cancelled",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalunaSocketMessage {
    pub version: u8,
    pub event_id: String,
    #[serde(rename = "type")]
    pub message_type: String,
    pub timestamp: String,
    #[serde(default)]
    pub correlation_id: Option<String>,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone)]
pub struct WalunaSocketHub {
    sender: broadcast::Sender<WalunaSocketMessage>,
    latest_downloads: Arc<Mutex<HashMap<String, Value>>>,
    debug_subscribers: Arc<AtomicUsize>,
}

impl WalunaSocketHub {
    fn new() -> Self {
        let (sender, _) = broadcast::channel(512);
        Self {
            sender,
            latest_downloads: Arc::new(Mutex::new(HashMap::new())),
            debug_subscribers: Arc::new(AtomicUsize::new(0)),
        }
    }

    pub fn has_debug_subscribers(&self) -> bool {
        self.debug_subscribers.load(Ordering::Relaxed) > 0
    }

    fn adjust_debug_subscribers(&self, delta: isize) {
        if delta > 0 {
            self.debug_subscribers.fetch_add(delta as usize, Ordering::Relaxed);
        } else if delta < 0 {
            let _ = self
                .debug_subscribers
                .fetch_update(Ordering::Relaxed, Ordering::Relaxed, |cur| {
                    Some(cur.saturating_sub((-delta) as usize))
                });
        }
    }

    fn subscribe(&self) -> broadcast::Receiver<WalunaSocketMessage> {
        self.sender.subscribe()
    }

    pub fn emit(
        &self,
        message_type: impl Into<String>,
        correlation_id: Option<String>,
        payload: Value,
    ) {
        let message = socket_message(message_type, correlation_id, payload);
        let _ = self.sender.send(message);
    }

    pub fn emit_download_progress(&self, download_id: &str, download: Value) {
        self.latest_downloads
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(download_id.to_string(), download.clone());
        self.emit(
            "download.progress",
            Some(download_id.to_string()),
            json!({ "ok": true, "download": download }),
        );
    }

    pub fn remove_download(&self, download_id: &str) {
        self.latest_downloads
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(download_id);
        self.emit(
            "download.removed",
            Some(download_id.to_string()),
            json!({ "download_id": download_id }),
        );
    }

    fn download_snapshot(&self) -> Vec<Value> {
        self.latest_downloads
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .values()
            .cloned()
            .collect()
    }
}

pub fn socket_hub() -> &'static WalunaSocketHub {
    SOCKET_HUB.get_or_init(WalunaSocketHub::new)
}

pub async fn websocket_handler(
    ws: WebSocketUpgrade,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if !addr.ip().is_loopback() {
        warn!(client = %addr.ip(), "rejected desktop websocket from non-loopback address");
        return StatusCode::FORBIDDEN.into_response();
    }

    if !origin_is_allowed(&headers) {
        warn!(client = %addr.ip(), "rejected websocket with non-local origin");
        return StatusCode::FORBIDDEN.into_response();
    }

    ws.max_message_size(MAX_CLIENT_MESSAGE_BYTES)
        .on_upgrade(move |socket| socket_task(socket, addr))
}

async fn socket_task(mut socket: WebSocket, addr: SocketAddr) {
    let hub = socket_hub().clone();
    let mut receiver = hub.subscribe();
    let mut subscriptions = default_subscriptions();
    let mut debug_subscribed = false;
    struct DebugSubGuard {
        hub: WalunaSocketHub,
        active: bool,
    }
    impl Drop for DebugSubGuard {
        fn drop(&mut self) {
            if self.active {
                self.hub.adjust_debug_subscribers(-1);
            }
        }
    }
    let mut debug_guard = DebugSubGuard {
        hub: hub.clone(),
        active: false,
    };
    let mut heartbeat = time::interval(HEARTBEAT_INTERVAL);
    heartbeat.set_missed_tick_behavior(time::MissedTickBehavior::Delay);
    let mut last_client_message = Instant::now();

    if send_json(&mut socket, state_snapshot()).await.is_err() {
        return;
    }

    loop {
        tokio::select! {
            inbound = socket.next() => {
                match inbound {
                    Some(Ok(Message::Text(text))) => {
                        last_client_message = Instant::now();
                        if text.len() > MAX_CLIENT_MESSAGE_BYTES {
                            let _ = socket.send(Message::Close(None)).await;
                            return;
                        }
                        match handle_client_text(&mut socket, &mut subscriptions, &text).await {
                            Ok(()) => {
                                let now_debug = subscriptions.contains("debug");
                                if now_debug != debug_subscribed {
                                    hub.adjust_debug_subscribers(if now_debug { 1 } else { -1 });
                                    debug_subscribed = now_debug;
                                    debug_guard.active = now_debug;
                                }
                            }
                            Err(err) => {
                                let _ = send_json(&mut socket, socket_message(
                                    "source.error",
                                    None,
                                    json!({ "code": "INVALID_SOCKET_MESSAGE", "message": err }),
                                )).await;
                            }
                        }
                    }
                    Some(Ok(Message::Pong(_))) => {
                        last_client_message = Instant::now();
                    }
                    Some(Ok(Message::Ping(payload))) => {
                        last_client_message = Instant::now();
                        if socket.send(Message::Pong(payload)).await.is_err() {
                            return;
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => return,
                    Some(Ok(_)) => {}
                    Some(Err(err)) => {
                        debug!(client = %addr, error = %err, "websocket receive error");
                        return;
                    }
                }
            }
            event = receiver.recv() => {
                match event {
                    Ok(message) => {
                        if subscriptions.contains(topic_for_event(&message.message_type)) && send_json(&mut socket, message).await.is_err() {
                            return;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        let _ = send_json(&mut socket, state_snapshot()).await;
                    }
                    Err(broadcast::error::RecvError::Closed) => return,
                }
            }
            _ = heartbeat.tick() => {
                if last_client_message.elapsed() > CLIENT_IDLE_TIMEOUT {
                    let _ = send_json(&mut socket, socket_message(
                        "auth.expired",
                        None,
                        json!({ "message": "Conexao inativa encerrada." }),
                    )).await;
                    let _ = socket.send(Message::Close(None)).await;
                    return;
                }
                if socket.send(Message::Ping(Vec::new())).await.is_err() {
                    return;
                }
            }
        }
    }
}

async fn handle_client_text(
    socket: &mut WebSocket,
    subscriptions: &mut HashSet<String>,
    text: &str,
) -> Result<(), String> {
    let message: WalunaSocketMessage =
        serde_json::from_str(text).map_err(|_| "JSON invalido".to_string())?;
    if message.version != SOCKET_VERSION {
        return Err("Versao de protocolo invalida".to_string());
    }
    if !CLIENT_MESSAGE_TYPES.contains(&message.message_type.as_str()) {
        return Err("Comando WebSocket nao permitido".to_string());
    }

    match message.message_type.as_str() {
        "client.subscribe" => {
            update_subscriptions(subscriptions, &message.payload, true)?;
            send_json(
                socket,
                socket_message(
                    "server.status",
                    message.correlation_id.clone(),
                    json!({ "ok": true, "subscriptions": subscriptions }),
                ),
            )
            .await
            .map_err(|_| "Falha ao confirmar subscribe".to_string())?;
            if subscriptions.contains("observability") {
                send_json(
                    socket,
                    socket_message(
                        "observability.snapshot",
                        message.correlation_id,
                        serde_json::to_value(crate::observability::manager().snapshot())
                            .unwrap_or(Value::Null),
                    ),
                )
                .await
                .map_err(|_| "Falha ao enviar snapshot de observabilidade".to_string())?;
            }
        }
        "client.unsubscribe" => {
            update_subscriptions(subscriptions, &message.payload, false)?;
        }
        "client.heartbeat" => {
            send_json(
                socket,
                socket_message(
                    "server.status",
                    message.correlation_id,
                    json!({ "ok": true, "heartbeat": true, "status": "online" }),
                ),
            )
            .await
            .map_err(|_| "Falha ao responder heartbeat".to_string())?;
        }
        "debug.ping" => {
            send_json(
                socket,
                socket_message(
                    "debug.pong",
                    message.correlation_id,
                    json!({ "ok": true, "t": chrono::Utc::now().timestamp_millis() }),
                ),
            )
            .await
            .map_err(|_| "Falha ao responder debug.ping".to_string())?;
        }
        "observability.player.open" => {
            let operation_id = required_string_field(&message.payload, "operation_id")?;
            ensure_player_root(&operation_id);
        }
        "observability.player.milestone" => {
            let operation_id = required_string_field(&message.payload, "operation_id")?;
            let milestone = required_string_field(&message.payload, "milestone")?;
            record_player_milestone(&operation_id, &milestone)?;
        }
        "observability.player.failed" => {
            let operation_id = required_string_field(&message.payload, "operation_id")?;
            let error = string_field(&message.payload, "error")
                .unwrap_or_else(|| "Falha ao abrir o player".to_string());
            crate::observability::manager()
                .fail_task(&format!("player.open:{operation_id}"), error);
        }
        "observability.player.cancelled" => {
            let operation_id = required_string_field(&message.payload, "operation_id")?;
            crate::observability::manager().cancel_task(&format!("player.open:{operation_id}"));
        }
        _ => {}
    }

    Ok(())
}

fn update_subscriptions(
    subscriptions: &mut HashSet<String>,
    payload: &Value,
    subscribe: bool,
) -> Result<(), String> {
    let topics = payload
        .get("topics")
        .and_then(Value::as_array)
        .ok_or_else(|| "payload.topics obrigatorio".to_string())?;

    for topic in topics.iter().filter_map(Value::as_str) {
        if !VALID_TOPICS.contains(&topic) {
            return Err("Topico invalido".to_string());
        }
        if subscribe {
            subscriptions.insert(topic.to_string());
        } else {
            subscriptions.remove(topic);
        }
    }

    Ok(())
}

fn string_field(payload: &Value, key: &str) -> Option<String> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

fn required_string_field(payload: &Value, key: &str) -> Result<String, String> {
    string_field(payload, key).ok_or_else(|| format!("{key} obrigatorio"))
}

pub(crate) fn ensure_player_root(operation_id: &str) -> String {
    let manager = std::sync::Arc::clone(crate::observability::manager());
    let root_id = format!("player.open:{operation_id}");
    if !manager.has_task(&root_id) {
        manager.start_detached(
            crate::observability::TaskSpec::new("player.open", "Abrindo episodio")
                .id(root_id.clone())
                .message("Resolvendo midia")
                .correlation_id(operation_id),
        );
    }
    let tasks = [
        (
            "media.resolve",
            "Resolver episódio e fonte",
            5.0,
            crate::observability::TaskCriticality::Critical,
            "source request",
        ),
        (
            "stream.prepare",
            "Preparar stream local",
            3.0,
            crate::observability::TaskCriticality::Critical,
            "media.resolve",
        ),
        (
            "player.create",
            "Criar player",
            3.0,
            crate::observability::TaskCriticality::Critical,
            "stream.prepare",
        ),
        (
            "media.probe",
            "Inspecionar mídia",
            5.0,
            crate::observability::TaskCriticality::Critical,
            "player.create",
        ),
        (
            "decoder.start",
            "Iniciar decoder",
            2.0,
            crate::observability::TaskCriticality::Critical,
            "media.probe",
        ),
        (
            "decoder.audio",
            "Preparar áudio",
            4.0,
            crate::observability::TaskCriticality::Critical,
            "decoder.start",
        ),
        (
            "decoder.video",
            "Preparar vídeo",
            6.0,
            crate::observability::TaskCriticality::Critical,
            "decoder.start",
        ),
        (
            "buffer.initial",
            "Preparar buffer inicial",
            8.0,
            crate::observability::TaskCriticality::Critical,
            "decoder.video",
        ),
        (
            "first_frame",
            "Apresentar primeiro frame",
            6.0,
            crate::observability::TaskCriticality::Critical,
            "buffer.initial",
        ),
        (
            "playback.start",
            "Iniciar reprodução",
            3.0,
            crate::observability::TaskCriticality::Deferred,
            "buffer.initial",
        ),
    ];
    for (category, label, weight, criticality, dependency) in tasks {
        let task_id = format!("{root_id}:{category}");
        if manager.has_task(&task_id) {
            continue;
        }
        manager.start_detached(
            crate::observability::TaskSpec::new(category, label)
                .id(task_id)
                .parent(root_id.clone())
                .message(label)
                .weight(weight)
                .criticality(criticality)
                .correlation_id(operation_id)
                .waiting_for(dependency),
        );
    }
    root_id
}

fn record_player_milestone(operation_id: &str, milestone: &str) -> Result<(), String> {
    let manager = std::sync::Arc::clone(crate::observability::manager());
    let root_id = ensure_player_root(operation_id);
    for category in player_milestone_prerequisites(milestone) {
        manager.complete_task(&format!("{root_id}:{category}"));
    }
    let (category, label, completes_root) = match milestone {
        "media_resolve_started" => ("media.resolve", "Resolvendo episódio e fonte", false),
        "media_resolved" => ("media.resolve", "Episódio e fonte resolvidos", false),
        "stream_prepare_started" => ("stream.prepare", "Preparando stream local", false),
        "stream_ready" => ("stream.prepare", "Stream local pronto", false),
        "player_created" => ("player.create", "Player criado", false),
        "media_probe_started" => ("media.probe", "Inspecionando mídia", false),
        "media_probe_completed" => ("media.probe", "Mídia inspecionada", false),
        "decoder_started" => ("decoder.start", "Decoder iniciado", false),
        "audio_ready" => ("decoder.audio", "Áudio pronto", false),
        "video_ready" => ("decoder.video", "Vídeo pronto", false),
        "initial_buffer_started" => ("buffer.initial", "Preparando buffer inicial", false),
        "initial_buffer_ready" => ("buffer.initial", "Buffer inicial pronto", false),
        "playback_started" => ("playback.start", "Reprodução iniciada", false),
        "first_frame" => ("first_frame", "Primeiro frame apresentado", true),
        _ => return Err("milestone de player invalido".to_string()),
    };
    let task_id = format!("{root_id}:{category}");
    let is_start = matches!(
        milestone,
        "media_resolve_started"
            | "stream_prepare_started"
            | "media_probe_started"
            | "decoder_started"
            | "initial_buffer_started"
    );
    if !is_start {
        manager.complete_task(&task_id);
    } else {
        manager.mark_task_running(&task_id, label);
    }
    if milestone == "decoder_started" {
        manager.mark_task_running(&format!("{root_id}:decoder.audio"), "Preparando áudio");
        manager.mark_task_running(&format!("{root_id}:decoder.video"), "Preparando vídeo");
    }
    if milestone == "media_resolved" {
        manager.mark_task_running(
            &format!("{root_id}:stream.prepare"),
            "Preparando stream local",
        );
    }
    if milestone == "stream_ready" {
        manager.mark_task_running(&format!("{root_id}:player.create"), "Criando player");
    }
    if milestone == "video_ready" {
        manager.complete_task(&format!("{root_id}:decoder.start"));
    }
    if milestone == "initial_buffer_ready" {
        manager.mark_task_running(
            &format!("{root_id}:first_frame"),
            "Aguardando primeiro frame",
        );
        manager.mark_task_running(
            &format!("{root_id}:playback.start"),
            "Aguardando reprodução",
        );
    }
    if completes_root {
        manager.complete_task(&root_id);
    }
    Ok(())
}

fn player_milestone_prerequisites(milestone: &str) -> &'static [&'static str] {
    match milestone {
        "stream_ready" => &["media.resolve"],
        "player_created" => &["media.resolve", "stream.prepare"],
        "media_probe_started" | "media_probe_completed" => {
            &["media.resolve", "stream.prepare", "player.create"]
        }
        "decoder_started" => &[
            "media.resolve",
            "stream.prepare",
            "player.create",
            "media.probe",
        ],
        "audio_ready" | "video_ready" | "initial_buffer_started" => &[
            "media.resolve",
            "stream.prepare",
            "player.create",
            "media.probe",
            "decoder.start",
        ],
        "initial_buffer_ready" => &[
            "media.resolve",
            "stream.prepare",
            "player.create",
            "media.probe",
            "decoder.start",
            "decoder.audio",
            "decoder.video",
        ],
        "playback_started" | "first_frame" => &[
            "media.resolve",
            "stream.prepare",
            "player.create",
            "media.probe",
            "decoder.start",
            "decoder.audio",
            "decoder.video",
            "buffer.initial",
        ],
        _ => &[],
    }
}

async fn send_json(
    socket: &mut WebSocket,
    message: WalunaSocketMessage,
) -> Result<(), axum::Error> {
    socket
        .send(Message::Text(
            serde_json::to_string(&message).unwrap_or_default(),
        ))
        .await
}

fn state_snapshot() -> WalunaSocketMessage {
    socket_message(
        "state.snapshot",
        None,
        json!({
            "downloads": socket_hub().download_snapshot(),
        }),
    )
}

fn socket_message(
    message_type: impl Into<String>,
    correlation_id: Option<String>,
    payload: Value,
) -> WalunaSocketMessage {
    let count = EVENT_COUNTER.fetch_add(1, Ordering::Relaxed);
    WalunaSocketMessage {
        version: SOCKET_VERSION,
        event_id: format!("evt_{}_{}", Utc::now().timestamp_millis(), count),
        message_type: message_type.into(),
        timestamp: Utc::now().to_rfc3339(),
        correlation_id,
        payload,
    }
}

fn default_subscriptions() -> HashSet<String> {
    DEFAULT_TOPICS
        .iter()
        .map(|topic| (*topic).to_string())
        .collect()
}

fn topic_for_event(message_type: &str) -> &str {
    if message_type.starts_with("room_") {
        return "rooms";
    }
    let prefix = message_type.split('.').next().unwrap_or_default();
    match prefix {
        "plugin" | "marketplace" | "source" | "extensions" | "anilist_sync_updated"
        | "profile" | "library" => "plugins",
        "download" => "downloads",
        "room" => "rooms",
        _ => prefix,
    }
}

fn origin_is_allowed(headers: &HeaderMap) -> bool {
    headers
        .get(axum::http::header::ORIGIN)
        .is_none_or(|value| value.to_str().is_ok_and(is_allowed_origin_str))
}

pub(crate) fn is_allowed_origin_str(origin: &str) -> bool {
    if origin.starts_with("tauri://") {
        return true;
    }

    let Ok(url) = url::Url::parse(origin) else {
        return false;
    };
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    if host.eq_ignore_ascii_case("localhost")
        || host.ends_with(".localhost")
        || host.ends_with(".local")
    {
        return true;
    }
    let bare_host = host.trim_start_matches('[').trim_end_matches(']');
    bare_host.parse::<IpAddr>().is_ok_and(is_private_addr)
}

fn is_private_addr(addr: IpAddr) -> bool {
    crate::network::is_private_ip(addr)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::{header::ORIGIN, HeaderValue};

    fn headers_with_origin(origin: &'static str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(ORIGIN, HeaderValue::from_static(origin));
        headers
    }

    #[test]
    fn desktop_tauri_origin_is_allowed() {
        assert!(origin_is_allowed(&headers_with_origin(
            "http://tauri.localhost"
        )));
    }

    #[test]
    fn public_web_origin_is_rejected() {
        assert!(!origin_is_allowed(&headers_with_origin(
            "https://example.com"
        )));
    }

    #[test]
    fn invalid_origin_is_not_treated_as_an_absent_origin() {
        let mut headers = HeaderMap::new();
        headers.insert(ORIGIN, HeaderValue::from_bytes(&[0xff]).unwrap());
        assert!(!origin_is_allowed(&headers));
        assert!(origin_is_allowed(&HeaderMap::new()));
    }

    #[test]
    fn observability_can_be_added_to_default_topics() {
        let mut subscriptions = default_subscriptions();
        update_subscriptions(
            &mut subscriptions,
            &json!({ "topics": ["observability"] }),
            true,
        )
        .unwrap();

        assert!(subscriptions.contains("observability"));
        assert!(subscriptions.contains("rooms"));
        assert_eq!(subscriptions.len(), DEFAULT_TOPICS.len() + 1);

        update_subscriptions(&mut subscriptions, &json!({ "topics": ["debug"] }), true).unwrap();
        assert_eq!(subscriptions.len(), VALID_TOPICS.len());
    }

    #[test]
    fn terminal_player_milestones_account_for_cached_prerequisites() {
        assert_eq!(
            player_milestone_prerequisites("player_created"),
            &["media.resolve", "stream.prepare"]
        );
        assert_eq!(
            player_milestone_prerequisites("first_frame"),
            &[
                "media.resolve",
                "stream.prepare",
                "player.create",
                "media.probe",
                "decoder.start",
                "decoder.audio",
                "decoder.video",
                "buffer.initial",
            ]
        );
    }

    #[test]
    fn download_updates_keep_only_latest_state_and_preserve_semantic_removal() {
        let hub = WalunaSocketHub::new();
        let mut receiver = hub.subscribe();

        hub.emit_download_progress("download-1", json!({ "progress": 0.2 }));
        hub.emit_download_progress("download-1", json!({ "progress": 0.7 }));

        assert_eq!(hub.download_snapshot(), vec![json!({ "progress": 0.7 })]);
        assert_eq!(
            receiver.try_recv().unwrap().message_type,
            "download.progress"
        );
        assert_eq!(
            receiver.try_recv().unwrap().message_type,
            "download.progress"
        );

        hub.remove_download("download-1");

        assert!(hub.download_snapshot().is_empty());
        let removed = receiver.try_recv().unwrap();
        assert_eq!(removed.message_type, "download.removed");
        assert_eq!(removed.payload["download_id"], "download-1");
    }
}

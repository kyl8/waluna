use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{
        header::{
            CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_SECURITY_POLICY, CONTENT_TYPE,
            X_CONTENT_TYPE_OPTIONS,
        },
        HeaderValue, Response, StatusCode,
    },
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::infra::rooms::{
    media::{fetch_verified_room_media, search_room_gifs},
    ChatReactionAction, FloatingReactionKind, ModerationAction, PlayerSyncStatus, RoomManager,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinRoomRequest {
    pub ticket: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPlaybackRequest {
    pub action: String,
    #[serde(default)]
    pub position_sec: Option<f64>,
    #[serde(default)]
    pub playback_rate: Option<f64>,
    #[serde(default)]
    pub anilist_id: Option<i32>,
    #[serde(default)]
    pub episode_number: Option<f64>,
    #[serde(default)]
    pub anime_title: Option<String>,
    #[serde(default)]
    pub anime_poster: Option<String>,
    #[serde(default)]
    pub preferred_source_id: Option<String>,
    #[serde(default)]
    pub preferred_source_name: Option<String>,
    #[serde(default)]
    pub preferred_source_requires_auth: Option<bool>,
    #[serde(default)]
    pub magnet_hash: Option<String>,
    #[serde(default)]
    pub player_status: Option<PlayerSyncStatus>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomChatRequest {
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub emote: Option<String>,
    #[serde(default)]
    pub media_url: Option<String>,
    #[serde(default)]
    pub inline_media_b64: Option<String>,
    #[serde(default)]
    pub reply_to_id: Option<String>,
    #[serde(default)]
    pub reaction_message_id: Option<String>,
    #[serde(default)]
    pub reaction_emoji: Option<String>,
    #[serde(default)]
    pub reaction_action: Option<ChatReactionAction>,
    #[serde(default)]
    pub is_typing: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomGifSearchQuery {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomMediaProxyQuery {
    pub url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomModerationRequest {
    pub action: ModerationAction,
    #[serde(default)]
    pub target_peer_id: Option<String>,
    #[serde(default)]
    pub allow_guest_control: Option<bool>,
    #[serde(default)]
    pub locked: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomQueueRequest {
    pub action: String,
    #[serde(default)]
    pub item_id: Option<String>,
    #[serde(default)]
    pub anilist_id: Option<i32>,
    #[serde(default)]
    pub episode_number: Option<f64>,
    #[serde(default)]
    pub anime_title: Option<String>,
    #[serde(default)]
    pub anime_poster: Option<String>,
    #[serde(default)]
    pub preferred_source_id: Option<String>,
    #[serde(default)]
    pub preferred_source_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPollRequest {
    pub action: String,
    #[serde(default)]
    pub poll_id: Option<String>,
    #[serde(default)]
    pub question: Option<String>,
    #[serde(default)]
    pub options: Option<Vec<String>>,
    #[serde(default)]
    pub option_index: Option<u8>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomFloatingReactionRequest {
    pub kind: FloatingReactionKind,
    pub value: String,
}

pub fn rooms_router(rooms: RoomManager) -> Router {
    Router::new()
        .route("/create", post(create_room))
        .route("/join", post(join_room))
        .route("/leave", post(leave_room))
        .route("/current", get(get_current_room))
        .route("/playback", post(post_playback))
        .route("/chat", post(post_chat))
        .route("/moderation", post(post_moderation))
        .route("/queue", post(post_queue))
        .route("/poll", post(post_poll))
        .route("/reaction", post(post_floating_reaction))
        .route("/gifs/search", get(get_gif_search))
        .route("/media/proxy", get(get_room_media_proxy))
        .route("/media/inline/:id", get(get_room_inline_media))
        .with_state(rooms)
}

async fn create_room(State(rooms): State<RoomManager>) -> impl IntoResponse {
    match rooms.create_room().await {
        Ok(snapshot) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "roomId": snapshot.room_id,
                "ticket": snapshot.ticket,
                "inviteUri": snapshot.invite_uri,
                "isHost": snapshot.is_host,
                "data": snapshot,
            })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

async fn join_room(
    State(rooms): State<RoomManager>,
    Json(payload): Json<JoinRoomRequest>,
) -> impl IntoResponse {
    match rooms.join_room(&payload.ticket).await {
        Ok(snapshot) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "roomId": snapshot.room_id,
                "ticket": snapshot.ticket,
                "inviteUri": snapshot.invite_uri,
                "isHost": snapshot.is_host,
                "data": snapshot,
            })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

async fn leave_room(State(rooms): State<RoomManager>) -> impl IntoResponse {
    rooms.leave_room().await;
    Json(json!({ "ok": true }))
}

async fn get_current_room(State(rooms): State<RoomManager>) -> impl IntoResponse {
    match rooms.current_snapshot().await {
        Some(snapshot) => Json(json!({
            "ok": true,
            "active": true,
            "data": snapshot,
        })),
        None => Json(json!({
            "ok": true,
            "active": false,
            "data": null,
        })),
    }
}

async fn post_playback(
    State(rooms): State<RoomManager>,
    Json(payload): Json<RoomPlaybackRequest>,
) -> impl IntoResponse {
    match rooms
        .send_playback_action(
            &payload.action,
            payload.position_sec,
            payload.playback_rate,
            payload.anilist_id,
            payload.episode_number,
            payload.anime_title,
            payload.anime_poster,
            payload.preferred_source_id,
            payload.preferred_source_name,
            payload.preferred_source_requires_auth,
            payload.magnet_hash,
            payload.player_status,
        )
        .await
    {
        Ok(snapshot) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "data": snapshot })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

async fn post_chat(
    State(rooms): State<RoomManager>,
    Json(payload): Json<RoomChatRequest>,
) -> impl IntoResponse {
    match rooms
        .send_chat_action(
            payload.text,
            payload.emote,
            payload.media_url,
            payload.inline_media_b64,
            payload.reply_to_id,
            payload.reaction_message_id,
            payload.reaction_emoji,
            payload.reaction_action,
            payload.is_typing,
        )
        .await
    {
        Ok(snapshot) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "data": snapshot })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

async fn get_gif_search(Query(query): Query<RoomGifSearchQuery>) -> impl IntoResponse {
    let result = search_room_gifs(&query.q, query.limit.unwrap_or(12)).await;
    (StatusCode::OK, Json(result))
}

async fn get_room_media_proxy(Query(query): Query<RoomMediaProxyQuery>) -> Response<Body> {
    match fetch_verified_room_media(&query.url).await {
        Ok((bytes, mime)) => {
            let mut resp = Response::new(Body::from(bytes));
            *resp.status_mut() = StatusCode::OK;
            let headers = resp.headers_mut();
            headers.insert(CONTENT_TYPE, HeaderValue::from_static(mime));
            headers.insert(
                CONTENT_SECURITY_POLICY,
                HeaderValue::from_static("default-src 'none'; sandbox"),
            );
            headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
            headers.insert(CONTENT_DISPOSITION, HeaderValue::from_static("inline"));
            headers.insert(
                CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=1800"),
            );
            resp
        }
        Err(err) => Response::builder()
            .status(StatusCode::BAD_REQUEST)
            .header(CONTENT_TYPE, "text/plain; charset=utf-8")
            .header(X_CONTENT_TYPE_OPTIONS, "nosniff")
            .body(Body::from(err))
            .unwrap_or_else(|_| Response::new(Body::empty())),
    }
}

async fn get_room_inline_media(
    State(rooms): State<RoomManager>,
    Path(id): Path<String>,
) -> Response<Body> {
    match rooms.get_inline_media(&id).await {
        Some((bytes, mime)) => {
            let mut resp = Response::new(Body::from(bytes));
            *resp.status_mut() = StatusCode::OK;
            let headers = resp.headers_mut();
            headers.insert(CONTENT_TYPE, HeaderValue::from_static(mime));
            headers.insert(
                CONTENT_SECURITY_POLICY,
                HeaderValue::from_static("default-src 'none'; sandbox"),
            );
            headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
            headers.insert(CONTENT_DISPOSITION, HeaderValue::from_static("inline"));
            headers.insert(
                CACHE_CONTROL,
                HeaderValue::from_static("private, max-age=1800"),
            );
            resp
        }
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(CONTENT_TYPE, "text/plain; charset=utf-8")
            .body(Body::from("Mídia efêmera não encontrada"))
            .unwrap_or_else(|_| Response::new(Body::empty())),
    }
}

async fn post_moderation(
    State(rooms): State<RoomManager>,
    Json(payload): Json<RoomModerationRequest>,
) -> impl IntoResponse {
    match rooms
        .send_moderation(
            payload.action,
            payload.target_peer_id,
            payload.allow_guest_control,
            payload.locked,
        )
        .await
    {
        Ok(snapshot) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "data": snapshot })),
        ),
        Err(error) => (
            StatusCode::FORBIDDEN,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

async fn post_queue(
    State(rooms): State<RoomManager>,
    Json(payload): Json<RoomQueueRequest>,
) -> impl IntoResponse {
    match rooms
        .send_queue_action(
            &payload.action,
            payload.item_id,
            payload.anilist_id,
            payload.episode_number,
            payload.anime_title,
            payload.anime_poster,
            payload.preferred_source_id,
            payload.preferred_source_name,
        )
        .await
    {
        Ok(snapshot) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "data": snapshot })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

async fn post_poll(
    State(rooms): State<RoomManager>,
    Json(payload): Json<RoomPollRequest>,
) -> impl IntoResponse {
    match rooms
        .send_poll_action(
            &payload.action,
            payload.poll_id,
            payload.question,
            payload.options,
            payload.option_index,
        )
        .await
    {
        Ok(snapshot) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "data": snapshot })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

async fn post_floating_reaction(
    State(rooms): State<RoomManager>,
    Json(payload): Json<RoomFloatingReactionRequest>,
) -> impl IntoResponse {
    match rooms
        .send_floating_reaction(payload.kind, payload.value)
        .await
    {
        Ok(snapshot) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "data": snapshot })),
        ),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": error })),
        ),
    }
}

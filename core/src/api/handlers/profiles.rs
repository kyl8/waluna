use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post, put},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::Deserialize;
use serde_json::json;

use crate::{
    error::{AppError, AppResult},
    infra::{
        cosmetics::{CosmeticsManager, NameStyleConfig, ProfileThemeConfig},
        external::{fanarttv::FanartTvClient, tmdb::TmdbClient},
        library::anilist_sync::{
            self, ConnectAnilistAuthRequest, ResolveConflictsRequest, SaveAnilistClientIdRequest,
            UpsertAnilistSyncRequest,
        },
        profiles::{
            analytics::{
                self, AddCollectionItemRequest, CreateCollectionRequest,
                ReorderCollectionItemsRequest, UpdateCollectionRequest, UpsertReviewRequest,
            },
            manager::MAX_PROFILE_MEDIA_BYTES,
            types::{
                CreateProfileRequest, SetPinRequest, UpdateProfileRequest,
                UploadMediaBase64Request, UpsertProfileTrackerRequest, VerifyPinRequest,
            },
            ProfileManager,
        },
    },
    plugins::{
        services::{ProfileAvatarRegistry, ProfileBannerRegistry, ProfilePackSyncService},
        PluginManager,
    },
};

#[derive(Clone)]
struct ProfilesApiState {
    manager: ProfileManager,
    cosmetics: CosmeticsManager,
    avatar_registry: ProfileAvatarRegistry,
    banner_registry: ProfileBannerRegistry,
    pack_sync: ProfilePackSyncService,
    plugin_manager: PluginManager,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TriggerPackSyncRequest {
    #[serde(default)]
    plugin_id: Option<String>,
    #[serde(default)]
    retry_failed: bool,
}

#[derive(Debug, Deserialize)]
struct CompareQuery {
    a: String,
    b: String,
}

#[derive(Debug, Deserialize)]
struct BannerSearchQuery {
    #[serde(default)]
    q: String,
}

#[derive(Debug, Deserialize)]
struct TimelineQuery {
    #[serde(default)]
    date: Option<String>,
    #[serde(default)]
    limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClearPinQuery {
    #[serde(default)]
    current_pin: Option<String>,
}

pub fn profiles_router(
    manager: ProfileManager,
    cosmetics: CosmeticsManager,
    avatar_registry: ProfileAvatarRegistry,
    banner_registry: ProfileBannerRegistry,
    pack_sync: ProfilePackSyncService,
    plugin_manager: PluginManager,
) -> Router {
    let state = ProfilesApiState {
        manager,
        cosmetics,
        avatar_registry,
        banner_registry,
        pack_sync,
        plugin_manager,
    };

    Router::new()
        .route("/", get(list_profiles).post(create_profile))
        .route("/active", get(get_active_profile))
        .route("/avatars", get(list_avatar_groups))
        .route("/banners", get(list_banner_groups))
        .route("/banners/search", get(search_profile_banners))
        .route("/packs/status", get(get_profile_packs_status))
        .route("/packs/sync", post(trigger_profile_packs_sync))
        .route("/compare", get(compare_profiles))
        .route(
            "/:id",
            get(get_profile)
                .patch(update_profile)
                .delete(delete_profile),
        )
        .route("/:id/activate", post(activate_profile))
        .route("/:id/theme", patch(update_profile_theme))
        .route("/:id/name-style", patch(update_profile_name_style))
        // PIN
        .route("/:id/pin", post(set_profile_pin).delete(clear_profile_pin))
        .route("/:id/verify-pin", post(verify_profile_pin))
        // Local media (avatar & banner upload + static serve)
        // Explicit 24 MB body limit overrides Axum's 2 MiB default so animated GIFs
        // (up to 15 MB binary or ~20 MB base64 JSON) never hit length limit errors.
        .route(
            "/:id/avatar",
            post(upload_profile_avatar).layer(DefaultBodyLimit::max(24 * 1024 * 1024)),
        )
        .route(
            "/:id/banner",
            post(upload_profile_banner).layer(DefaultBodyLimit::max(24 * 1024 * 1024)),
        )
        .route("/:id/media/:file", get(serve_profile_media))
        // Profile-scoped trackers
        .route("/:id/trackers", get(list_profile_trackers))
        .route(
            "/:id/trackers/:provider",
            put(upsert_profile_tracker).delete(delete_profile_tracker),
        )
        // Stats, heatmap, badges & timeline
        .route("/:id/stats", get(get_profile_stats))
        .route("/:id/timeline", get(get_profile_timeline))
        // Reviews / Diary
        .route("/:id/reviews", get(list_profile_reviews))
        .route(
            "/:id/reviews/:anime_id",
            put(upsert_profile_review).delete(delete_profile_review),
        )
        // Custom collections
        .route(
            "/:id/collections",
            get(list_profile_collections).post(create_profile_collection),
        )
        .route(
            "/:id/collections/:cid",
            put(update_profile_collection).delete(delete_profile_collection),
        )
        .route(
            "/:id/collections/:cid/items",
            post(add_profile_collection_item),
        )
        .route(
            "/:id/collections/:cid/items/:anime_id",
            delete(remove_profile_collection_item),
        )
        .route(
            "/:id/collections/:cid/reorder",
            put(reorder_profile_collection_items),
        )
        // Periodic & Bidirectional AniList sync
        .route(
            "/:id/anilist-sync",
            get(get_profile_anilist_sync)
                .put(upsert_profile_anilist_sync)
                .delete(delete_profile_anilist_sync),
        )
        .route("/:id/anilist-sync/run", post(run_profile_anilist_sync))
        .route(
            "/:id/anilist-sync/auth",
            post(connect_profile_anilist_auth).delete(disconnect_profile_anilist_auth),
        )
        .route(
            "/:id/anilist-sync/client-id",
            put(save_profile_anilist_client_id),
        )
        .route(
            "/:id/anilist-sync/conflicts",
            get(list_profile_anilist_conflicts),
        )
        .route(
            "/:id/anilist-sync/conflicts/resolve",
            post(resolve_profile_anilist_conflicts),
        )
        .with_state(state)
}

async fn attach_profile_cosmetics(
    cosmetics: &CosmeticsManager,
    profile: &mut crate::infra::profiles::types::UserProfile,
) {
    if let Ok(st) = cosmetics.get_profile_cosmetics_state(&profile.id).await {
        profile.avatar_decoration = st.avatar_decoration;
        profile.nameplate = st.nameplate;
        profile.profile_effect = st.profile_effect;
        profile.profile_theme = st.profile_theme;
        profile.name_style = st.name_style;
    }
}

async fn update_profile_theme(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<Option<ProfileThemeConfig>>,
) -> AppResult<impl IntoResponse> {
    let saved = state
        .cosmetics
        .set_profile_theme(&id, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "profileId": id,
        "profileTheme": saved,
    })))
}

async fn update_profile_name_style(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<Option<NameStyleConfig>>,
) -> AppResult<impl IntoResponse> {
    let saved = state
        .cosmetics
        .set_profile_name_style(&id, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "profileId": id,
        "nameStyle": saved,
    })))
}

async fn list_profiles(State(state): State<ProfilesApiState>) -> impl IntoResponse {
    let active_profile_id = state.manager.active_profile_id().await;
    if !active_profile_id.is_empty() {
        let _ = analytics::record_daily_checkin(state.manager.pool(), &active_profile_id).await;
    }
    let mut profiles = state.manager.list_profiles().await;
    if let Ok(states) = state.cosmetics.get_all_profile_cosmetics_states().await {
        for profile in &mut profiles {
            if let Some(st) = states.get(&profile.id) {
                profile.avatar_decoration = st.avatar_decoration.clone();
                profile.nameplate = st.nameplate.clone();
                profile.profile_effect = st.profile_effect.clone();
                profile.profile_theme = st.profile_theme.clone();
                profile.name_style = st.name_style.clone();
            }
        }
    }
    let is_first_entry = profiles.is_empty();
    Json(json!({
        "ok": true,
        "activeProfileId": active_profile_id,
        "isFirstEntry": is_first_entry,
        "data": profiles,
    }))
}

async fn get_active_profile(State(state): State<ProfilesApiState>) -> AppResult<impl IntoResponse> {
    let mut profile = state
        .manager
        .active_profile()
        .await
        .ok_or_else(|| AppError::NotFound("Perfil ativo não encontrado".to_string()))?;
    let _ = analytics::record_daily_checkin(state.manager.pool(), &profile.id).await;
    attach_profile_cosmetics(&state.cosmetics, &mut profile).await;

    Ok(Json(json!({
        "ok": true,
        "data": profile,
    })))
}

async fn list_avatar_groups(State(state): State<ProfilesApiState>) -> impl IntoResponse {
    let groups = state.avatar_registry.list_groups().await;
    Json(json!({
        "ok": true,
        "count": groups.len(),
        "data": groups,
    }))
}

async fn list_banner_groups(State(state): State<ProfilesApiState>) -> impl IntoResponse {
    let groups = state.banner_registry.list_groups().await;
    Json(json!({
        "ok": true,
        "count": groups.len(),
        "data": groups,
    }))
}

async fn get_profile_packs_status(State(state): State<ProfilesApiState>) -> impl IntoResponse {
    let status = state.pack_sync.status_all().await;
    Json(json!({
        "ok": true,
        "data": status,
    }))
}

async fn trigger_profile_packs_sync(
    State(state): State<ProfilesApiState>,
    body: Option<Json<TriggerPackSyncRequest>>,
) -> AppResult<impl IntoResponse> {
    let req = body.map(|b| b.0).unwrap_or(TriggerPackSyncRequest {
        plugin_id: None,
        retry_failed: false,
    });
    let targets: Vec<String> = match req.plugin_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(id) => vec![id.to_string()],
        None => vec!["cr_avatars".to_string(), "cr_banners".to_string()],
    };

    let mut started = Vec::new();
    for id in targets {
        if let Some(plugin) = state.plugin_manager.get_plugin(&id).await {
            if plugin.manifest.enabled {
                let did_start = state
                    .pack_sync
                    .trigger_sync(&id, plugin.plugin_dir, req.retry_failed)
                    .await
                    .map_err(AppError::BadRequest)?;
                if did_start {
                    started.push(id);
                }
            }
        }
    }

    let status = state.pack_sync.status_all().await;
    Ok(Json(json!({
        "ok": true,
        "started": started,
        "data": status,
    })))
}

async fn search_profile_banners(
    Query(query): Query<BannerSearchQuery>,
) -> impl IntoResponse {
    let trimmed = query.q.trim().to_string();
    let tmdb = TmdbClient::new().await;
    let fanarttv = FanartTvClient::new().await;
    let providers = json!({
        "tmdb": tmdb.is_enabled(),
        "fanartTv": fanarttv.is_enabled(),
    });

    if trimmed.len() < 2 {
        return Json(json!({
            "ok": true,
            "query": trimmed,
            "providers": providers,
            "data": [],
        }));
    }

    if !tmdb.is_enabled() && !fanarttv.is_enabled() {
        return Json(json!({
            "ok": true,
            "query": trimmed,
            "providers": providers,
            "data": [],
        }));
    }

    let titles = vec![trimmed.clone()];
    let resolved = tmdb.resolve_ids_by_title(&titles, None, "tv").await;
    let Some(resolved) = resolved else {
        return Json(json!({
            "ok": true,
            "query": trimmed,
            "providers": providers,
            "data": [],
        }));
    };

    let tmdb_id = resolved.tmdb_id.as_deref();
    let type_hint = if tmdb_id.is_some_and(|id| id.starts_with("movie/")) {
        "movie"
    } else {
        "tv"
    };

    let (fanart_urls, tmdb_urls) = tokio::join!(
        fanarttv.fetch_clean_backgrounds(resolved.tvdb_id, tmdb_id, type_hint, 12),
        async {
            if let Some(id) = tmdb_id {
                tmdb.fetch_clean_backdrops(id, type_hint, 12).await
            } else {
                Vec::new()
            }
        }
    );

    let mut seen = std::collections::HashSet::new();
    let mut results = Vec::new();
    for url in fanart_urls {
        if seen.insert(url.clone()) {
            results.push(json!({ "url": url, "source": "fanarttv" }));
        }
    }
    for url in tmdb_urls {
        if seen.insert(url.clone()) {
            results.push(json!({ "url": url, "source": "tmdb" }));
        }
    }

    Json(json!({
        "ok": true,
        "query": trimmed,
        "providers": providers,
        "data": results,
    }))
}

async fn compare_profiles(
    State(state): State<ProfilesApiState>,
    Query(query): Query<CompareQuery>,
) -> AppResult<impl IntoResponse> {
    if query.a.trim().is_empty() || query.b.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Parâmetros 'a' e 'b' são obrigatórios".to_string(),
        ));
    }
    let comparison = analytics::compare_profiles(state.manager.pool(), &query.a, &query.b)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": comparison,
    })))
}

async fn get_profile(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let mut profile = state
        .manager
        .get_profile(&id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?
        .ok_or_else(|| AppError::NotFound(format!("Perfil '{}' não encontrado", id)))?;
    attach_profile_cosmetics(&state.cosmetics, &mut profile).await;

    Ok(Json(json!({
        "ok": true,
        "data": profile,
    })))
}

async fn create_profile(
    State(state): State<ProfilesApiState>,
    Json(payload): Json<CreateProfileRequest>,
) -> AppResult<impl IntoResponse> {
    let profile = state
        .manager
        .create_profile(payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "data": profile,
    })))
}

async fn update_profile(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<UpdateProfileRequest>,
) -> AppResult<impl IntoResponse> {
    let mut profile = state
        .manager
        .update_profile(&id, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    attach_profile_cosmetics(&state.cosmetics, &mut profile).await;

    Ok(Json(json!({
        "ok": true,
        "data": profile,
    })))
}

async fn activate_profile(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let mut profile = state
        .manager
        .set_active_profile(&id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    let _ = analytics::record_daily_checkin(state.manager.pool(), &profile.id).await;
    attach_profile_cosmetics(&state.cosmetics, &mut profile).await;

    Ok(Json(json!({
        "ok": true,
        "data": profile,
    })))
}

async fn delete_profile(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let deleted = state
        .manager
        .delete_profile(&id)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "deleted": deleted,
        "activeProfileId": state.manager.active_profile_id().await,
    })))
}

// ============================================================================
// PIN Endpoints
// ============================================================================

async fn set_profile_pin(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<SetPinRequest>,
) -> AppResult<impl IntoResponse> {
    let profile = state
        .manager
        .set_pin(&id, &payload.pin, payload.current_pin.as_deref())
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "data": profile,
    })))
}

async fn clear_profile_pin(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Query(query): Query<ClearPinQuery>,
) -> AppResult<impl IntoResponse> {
    let profile = state
        .manager
        .clear_pin(&id, query.current_pin.as_deref())
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "data": profile,
    })))
}

async fn verify_profile_pin(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<VerifyPinRequest>,
) -> AppResult<impl IntoResponse> {
    let valid = state
        .manager
        .verify_pin(&id, &payload.pin)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "valid": valid,
    })))
}

// ============================================================================
// Local Media Upload & Static Serve (Avatar & Banner)
// ============================================================================

async fn upload_profile_avatar(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<impl IntoResponse> {
    handle_media_upload(state, &id, "avatar", headers, body).await
}

async fn upload_profile_banner(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<impl IntoResponse> {
    handle_media_upload(state, &id, "banner", headers, body).await
}

async fn handle_media_upload(
    state: ProfilesApiState,
    profile_id: &str,
    kind: &str,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<impl IntoResponse> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let raw_bytes: Vec<u8> = if content_type.starts_with("application/json")
        || body.first().copied() == Some(b'{')
    {
        let req: UploadMediaBase64Request = serde_json::from_slice(&body)
            .map_err(|_| AppError::BadRequest("Payload de imagem inválido".to_string()))?;
        if let Some(url) = req.url.as_deref().map(str::trim).filter(|u| !u.is_empty()) {
            // Allow setting banner/avatar directly from an existing anime cover URL
            let update = if kind == "banner" {
                UpdateProfileRequest {
                    banner: Some(Some(url.to_string())),
                    ..Default::default()
                }
            } else {
                UpdateProfileRequest {
                    avatar: Some(Some(url.to_string())),
                    ..Default::default()
                }
            };
            let profile = state
                .manager
                .update_profile(profile_id, update)
                .await
                .map_err(|err| AppError::BadRequest(err.to_string()))?;
            return Ok(Json(json!({
                "ok": true,
                "url": url,
                "data": profile,
            })));
        }

        let b64 = req
            .data_base64
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::BadRequest("Envie dataBase64 ou url da imagem".to_string()))?;
        let cleaned = b64
            .split_once(',')
            .filter(|(prefix, _)| prefix.starts_with("data:"))
            .map(|(_, data)| data)
            .unwrap_or(b64);
        BASE64_STANDARD
            .decode(cleaned)
            .map_err(|_| AppError::BadRequest("Imagem base64 inválida".to_string()))?
    } else {
        if body.len() > MAX_PROFILE_MEDIA_BYTES {
            return Err(AppError::BadRequest(
                "Imagem ou GIF excede o limite de 15 MB".to_string(),
            ));
        }
        body.to_vec()
    };

    let (url, mut profile) = state
        .manager
        .save_profile_media(profile_id, kind, &raw_bytes)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    attach_profile_cosmetics(&state.cosmetics, &mut profile).await;

    Ok(Json(json!({
        "ok": true,
        "url": url,
        "data": profile,
    })))
}

async fn serve_profile_media(
    State(state): State<ProfilesApiState>,
    Path((id, file)): Path<(String, String)>,
) -> Response {
    let Ok((path, content_type)) = state.manager.resolve_profile_media_path(&id, &file) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(bytes) = tokio::fs::read(&path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
        ],
        bytes,
    )
        .into_response()
}

// ============================================================================
// Trackers / Scrobbler Endpoints
// ============================================================================

async fn list_profile_trackers(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let trackers = state
        .manager
        .list_trackers(&id)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": trackers })))
}

async fn upsert_profile_tracker(
    State(state): State<ProfilesApiState>,
    Path((id, provider)): Path<(String, String)>,
    Json(payload): Json<UpsertProfileTrackerRequest>,
) -> AppResult<impl IntoResponse> {
    let tracker = state
        .manager
        .upsert_tracker(&id, &provider, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": tracker })))
}

async fn delete_profile_tracker(
    State(state): State<ProfilesApiState>,
    Path((id, provider)): Path<(String, String)>,
) -> AppResult<impl IntoResponse> {
    let deleted = state
        .manager
        .delete_tracker(&id, &provider)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "deleted": deleted })))
}

// ============================================================================
// Stats, Heatmap, Badges & Timeline
// ============================================================================

async fn get_profile_stats(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let active_id = state.manager.active_profile_id().await;
    if id == active_id {
        let _ = analytics::record_daily_checkin(state.manager.pool(), &id).await;
    }
    let stats = analytics::compute_profile_stats(state.manager.pool(), &id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": stats })))
}

async fn get_profile_timeline(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Query(query): Query<TimelineQuery>,
) -> AppResult<impl IntoResponse> {
    let events = analytics::get_timeline(
        state.manager.pool(),
        &id,
        query.date.as_deref().filter(|s| !s.trim().is_empty()),
        query.limit.unwrap_or(80),
    )
    .await
    .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": events })))
}

// ============================================================================
// Reviews / Diary
// ============================================================================

async fn list_profile_reviews(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let reviews = analytics::list_reviews(state.manager.pool(), &id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": reviews })))
}

async fn upsert_profile_review(
    State(state): State<ProfilesApiState>,
    Path((id, anime_id)): Path<(String, String)>,
    Json(payload): Json<UpsertReviewRequest>,
) -> AppResult<impl IntoResponse> {
    let review = analytics::upsert_review(state.manager.pool(), &id, &anime_id, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": review })))
}

async fn delete_profile_review(
    State(state): State<ProfilesApiState>,
    Path((id, anime_id)): Path<(String, String)>,
) -> AppResult<impl IntoResponse> {
    let deleted = analytics::delete_review(state.manager.pool(), &id, &anime_id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "deleted": deleted })))
}

// ============================================================================
// Collections CRUD
// ============================================================================

async fn list_profile_collections(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let collections = analytics::list_collections(state.manager.pool(), &id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": collections })))
}

async fn create_profile_collection(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<CreateCollectionRequest>,
) -> AppResult<impl IntoResponse> {
    let collection = analytics::create_collection(state.manager.pool(), &id, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": collection })))
}

async fn update_profile_collection(
    State(state): State<ProfilesApiState>,
    Path((id, cid)): Path<(String, String)>,
    Json(payload): Json<UpdateCollectionRequest>,
) -> AppResult<impl IntoResponse> {
    let collection = analytics::update_collection(state.manager.pool(), &id, &cid, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": collection })))
}

async fn delete_profile_collection(
    State(state): State<ProfilesApiState>,
    Path((id, cid)): Path<(String, String)>,
) -> AppResult<impl IntoResponse> {
    let deleted = analytics::delete_collection(state.manager.pool(), &id, &cid)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "deleted": deleted })))
}

async fn add_profile_collection_item(
    State(state): State<ProfilesApiState>,
    Path((id, cid)): Path<(String, String)>,
    Json(payload): Json<AddCollectionItemRequest>,
) -> AppResult<impl IntoResponse> {
    let collection = analytics::add_collection_item(state.manager.pool(), &id, &cid, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": collection })))
}

async fn remove_profile_collection_item(
    State(state): State<ProfilesApiState>,
    Path((id, cid, anime_id)): Path<(String, String, String)>,
) -> AppResult<impl IntoResponse> {
    let collection = analytics::remove_collection_item(state.manager.pool(), &id, &cid, &anime_id)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": collection })))
}

async fn reorder_profile_collection_items(
    State(state): State<ProfilesApiState>,
    Path((id, cid)): Path<(String, String)>,
    Json(payload): Json<ReorderCollectionItemsRequest>,
) -> AppResult<impl IntoResponse> {
    let collection =
        analytics::reorder_collection_items(state.manager.pool(), &id, &cid, payload)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": collection })))
}

// ============================================================================
// Periodic AniList Sync
// ============================================================================

async fn get_profile_anilist_sync(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let status = anilist_sync::get_sync_status(state.manager.pool(), &id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": status })))
}

async fn upsert_profile_anilist_sync(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<UpsertAnilistSyncRequest>,
) -> AppResult<impl IntoResponse> {
    let _ = state
        .manager
        .get_profile_or_err(&id)
        .await
        .map_err(|err| AppError::NotFound(err.to_string()))?;
    let status = anilist_sync::upsert_sync_config(state.manager.pool(), &id, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": status })))
}

async fn run_profile_anilist_sync(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let _ = state
        .manager
        .get_profile_or_err(&id)
        .await
        .map_err(|err| AppError::NotFound(err.to_string()))?;
    let res = anilist_sync::run_sync_now(state.manager.pool(), &id, false)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": res })))
}

async fn delete_profile_anilist_sync(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let deleted = anilist_sync::delete_sync_config(state.manager.pool(), &id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "deleted": deleted })))
}

async fn connect_profile_anilist_auth(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<ConnectAnilistAuthRequest>,
) -> AppResult<impl IntoResponse> {
    let _ = state
        .manager
        .get_profile_or_err(&id)
        .await
        .map_err(|err| AppError::NotFound(err.to_string()))?;
    let status = anilist_sync::connect_anilist_auth(state.manager.pool(), &id, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": status })))
}

async fn disconnect_profile_anilist_auth(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let _ = state
        .manager
        .get_profile_or_err(&id)
        .await
        .map_err(|err| AppError::NotFound(err.to_string()))?;
    let status = anilist_sync::disconnect_anilist_auth(state.manager.pool(), &id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": status })))
}

async fn save_profile_anilist_client_id(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<SaveAnilistClientIdRequest>,
) -> AppResult<impl IntoResponse> {
    let _ = anilist_sync::save_oauth_client_id(state.manager.pool(), &payload.client_id)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    let status = anilist_sync::get_sync_status(state.manager.pool(), &id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": status })))
}

async fn list_profile_anilist_conflicts(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let conflicts = anilist_sync::list_conflicts(state.manager.pool(), &id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": conflicts })))
}

async fn resolve_profile_anilist_conflicts(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
    Json(payload): Json<ResolveConflictsRequest>,
) -> AppResult<impl IntoResponse> {
    let _ = state
        .manager
        .get_profile_or_err(&id)
        .await
        .map_err(|err| AppError::NotFound(err.to_string()))?;
    let res = anilist_sync::resolve_conflicts(state.manager.pool(), &id, payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": res })))
}

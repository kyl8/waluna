use axum::{
    extract::{Path, State},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde_json::json;

use crate::{
    error::{AppError, AppResult},
    infra::profiles::{
        types::{CreateProfileRequest, UpdateProfileRequest},
        ProfileManager,
    },
    plugins::services::ProfileAvatarRegistry,
};

#[derive(Clone)]
struct ProfilesApiState {
    manager: ProfileManager,
    avatar_registry: ProfileAvatarRegistry,
}

pub fn profiles_router(manager: ProfileManager, avatar_registry: ProfileAvatarRegistry) -> Router {
    let state = ProfilesApiState {
        manager,
        avatar_registry,
    };

    Router::new()
        .route("/", get(list_profiles).post(create_profile))
        .route("/active", get(get_active_profile))
        .route("/avatars", get(list_avatar_groups))
        .route(
            "/:id",
            get(get_profile)
                .patch(update_profile)
                .delete(delete_profile),
        )
        .route("/:id/activate", post(activate_profile))
        .with_state(state)
}

async fn list_profiles(State(state): State<ProfilesApiState>) -> impl IntoResponse {
    let active_profile_id = state.manager.active_profile_id().await;
    let profiles = state.manager.list_profiles().await;
    let is_first_entry = profiles.is_empty();
    Json(json!({
        "ok": true,
        "activeProfileId": active_profile_id,
        "isFirstEntry": is_first_entry,
        "data": profiles,
    }))
}

async fn get_active_profile(State(state): State<ProfilesApiState>) -> AppResult<impl IntoResponse> {
    let profile = state
        .manager
        .active_profile()
        .await
        .ok_or_else(|| AppError::NotFound("Perfil ativo não encontrado".to_string()))?;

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

async fn get_profile(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let profile = state
        .manager
        .list_profiles()
        .await
        .into_iter()
        .find(|profile| profile.id == id)
        .ok_or_else(|| AppError::NotFound(format!("Perfil '{}' não encontrado", id)))?;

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
        .map_err(|err| AppError::Internal(err.to_string()))?;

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
    let profile = state
        .manager
        .update_profile(&id, payload)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "data": profile,
    })))
}

async fn activate_profile(
    State(state): State<ProfilesApiState>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let profile = state
        .manager
        .set_active_profile(&id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;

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
        .map_err(|err| AppError::Internal(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "deleted": deleted,
        "activeProfileId": state.manager.active_profile_id().await,
    })))
}

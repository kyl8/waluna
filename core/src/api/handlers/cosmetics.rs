use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::Deserialize;
use serde_json::json;

use crate::{
    error::{AppError, AppResult},
    infra::cosmetics::{
        CosmeticsManager, NameStyleConfig, MAX_CUSTOM_COSMETIC_BYTES, MAX_CUSTOM_FONT_BYTES,
        MAX_CUSTOM_PROFILE_EFFECT_BYTES,
    },
};

#[derive(Debug, Deserialize)]
struct FontUploadQuery {
    #[serde(default)]
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadFontBase64Request {
    #[serde(default)]
    name: Option<String>,
    data_base64: String,
}

#[derive(Debug, Deserialize)]
struct PacksQuery {
    #[serde(default)]
    include_disabled: bool,
    #[serde(default, rename = "type")]
    item_type: Option<String>,
}

#[derive(Debug, Deserialize)]
struct BinarySlotQuery {
    #[serde(default)]
    slot: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddPackRequest {
    url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TogglePackRequest {
    enabled: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EquipSlotRequest {
    #[serde(default)]
    pack_id: Option<String>,
    #[serde(default)]
    item_id: Option<String>,
    #[serde(default)]
    custom_file_base64: Option<String>,
    #[serde(default)]
    clear: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProfileCosmeticsRequest {
    #[serde(default)]
    decoration: Option<Option<EquipSlotRequest>>,
    #[serde(default)]
    nameplate: Option<Option<EquipSlotRequest>>,
    #[serde(default)]
    profile_effect: Option<Option<EquipSlotRequest>>,
    #[serde(default)]
    name_style: Option<Option<NameStyleConfig>>,
}

pub fn cosmetics_router(manager: CosmeticsManager) -> Router {
    Router::new()
        .route("/packs", get(list_packs).post(add_pack))
        .route("/packs/:id/refresh", post(refresh_pack))
        .route("/packs/:id", patch(toggle_pack).delete(delete_pack))
        .route("/profiles/:id", get(get_profile_cosmetics))
        .route(
            "/profiles/:id/decoration",
            post(set_profile_decoration).layer(DefaultBodyLimit::max(14 * 1024 * 1024)),
        )
        .route(
            "/profiles/:id/nameplate",
            post(set_profile_nameplate).layer(DefaultBodyLimit::max(14 * 1024 * 1024)),
        )
        .route(
            "/profiles/:id/profile-effect",
            post(set_profile_effect).layer(DefaultBodyLimit::max(18 * 1024 * 1024)),
        )
        .route(
            "/profiles/:id/cosmetics",
            post(update_profile_cosmetics).layer(DefaultBodyLimit::max(18 * 1024 * 1024)),
        )
        .route("/assets/:key", get(serve_asset))
        .route("/custom/:profile_id/:filename", get(serve_custom_file))
        .route(
            "/fonts",
            get(list_fonts)
                .post(upload_custom_font)
                .layer(DefaultBodyLimit::max(8 * 1024 * 1024)),
        )
        .route("/fonts/:id", delete(delete_custom_font))
        .route("/fonts/:id/file", get(serve_custom_font))
        .with_state(manager)
}

async fn list_packs(
    State(manager): State<CosmeticsManager>,
    Query(query): Query<PacksQuery>,
) -> AppResult<impl IntoResponse> {
    let payload = manager
        .list_packs(query.include_disabled, query.item_type.as_deref())
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "enabled": payload.enabled,
        "animateOnHoverOnly": payload.animate_on_hover_only,
        "packs": payload.packs,
        "items": payload.items,
    })))
}

async fn add_pack(
    State(manager): State<CosmeticsManager>,
    Json(req): Json<AddPackRequest>,
) -> AppResult<impl IntoResponse> {
    let pack = manager
        .add_pack_from_url(&req.url)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": pack,
    })))
}

async fn refresh_pack(
    State(manager): State<CosmeticsManager>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let result = manager
        .refresh_pack(&id)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "notModified": result.not_modified,
        "data": result.pack,
    })))
}

async fn toggle_pack(
    State(manager): State<CosmeticsManager>,
    Path(id): Path<String>,
    Json(req): Json<TogglePackRequest>,
) -> AppResult<impl IntoResponse> {
    let updated = manager
        .set_pack_enabled(&id, req.enabled)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    if !updated {
        return Err(AppError::NotFound(format!("Pacote '{}' não encontrado", id)));
    }
    Ok(Json(json!({
        "ok": true,
        "enabled": req.enabled,
    })))
}

async fn delete_pack(
    State(manager): State<CosmeticsManager>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let (deleted, pruned_assets) = manager
        .delete_pack(&id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    if !deleted {
        return Err(AppError::NotFound(format!("Pacote '{}' não encontrado", id)));
    }
    Ok(Json(json!({
        "ok": true,
        "deleted": true,
        "prunedAssets": pruned_assets,
    })))
}

async fn get_profile_cosmetics(
    State(manager): State<CosmeticsManager>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let settings = manager.settings().await;
    let state = manager
        .get_profile_cosmetics_state(&id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    let (
        custom_decoration_path,
        custom_nameplate_path,
        custom_profile_effect_path,
        animated_avatar_path,
        animated_banner_path,
    ) = manager
        .get_profile_cosmetic_paths(&id)
        .await
        .unwrap_or((None, None, None, None, None));

    Ok(Json(json!({
        "ok": true,
        "enabled": settings.enable_profile_cosmetics,
        "animateOnHoverOnly": settings.animate_cosmetics_on_hover_only,
        "data": {
            "decoration": state.avatar_decoration,
            "nameplate": state.nameplate,
            "profileEffect": state.profile_effect,
            "nameStyle": state.name_style,
            "customDecorationPath": custom_decoration_path,
            "customNameplatePath": custom_nameplate_path,
            "customProfileEffectPath": custom_profile_effect_path,
            "animatedAvatarPath": animated_avatar_path,
            "animatedBannerPath": animated_banner_path,
        }
    })))
}

async fn set_profile_decoration(
    State(manager): State<CosmeticsManager>,
    Path(profile_id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<impl IntoResponse> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if content_type.starts_with("image/") || content_type.starts_with("application/octet-stream") {
        let decoration = manager
            .upload_custom_decoration(&profile_id, &body)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Json(json!({
            "ok": true,
            "data": decoration,
        })));
    }

    let trimmed = std::str::from_utf8(&body).unwrap_or("").trim();
    if trimmed.is_empty() || trimmed == "null" {
        manager
            .unequip_decoration(&profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Json(json!({
            "ok": true,
            "data": serde_json::Value::Null,
        })));
    }

    let req: EquipSlotRequest = serde_json::from_str(trimmed)
        .map_err(|err| AppError::BadRequest(format!("Payload inválido: {err}")))?;

    let applied = apply_decoration_slot(&manager, &profile_id, Some(req)).await?;
    Ok(Json(json!({
        "ok": true,
        "data": applied,
    })))
}

async fn set_profile_nameplate(
    State(manager): State<CosmeticsManager>,
    Path(profile_id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<impl IntoResponse> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if content_type.starts_with("image/")
        || content_type.starts_with("video/")
        || content_type.starts_with("application/octet-stream")
    {
        let nameplate = manager
            .upload_custom_nameplate(&profile_id, &body)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Json(json!({
            "ok": true,
            "data": nameplate,
        })));
    }

    let trimmed = std::str::from_utf8(&body).unwrap_or("").trim();
    if trimmed.is_empty() || trimmed == "null" {
        manager
            .unequip_nameplate(&profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Json(json!({
            "ok": true,
            "data": serde_json::Value::Null,
        })));
    }

    let req: EquipSlotRequest = serde_json::from_str(trimmed)
        .map_err(|err| AppError::BadRequest(format!("Payload inválido: {err}")))?;

    let applied = apply_nameplate_slot(&manager, &profile_id, Some(req)).await?;
    Ok(Json(json!({
        "ok": true,
        "data": applied,
    })))
}

async fn set_profile_effect(
    State(manager): State<CosmeticsManager>,
    Path(profile_id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<impl IntoResponse> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if content_type.starts_with("image/") || content_type.starts_with("application/octet-stream") {
        let effect = manager
            .upload_custom_profile_effect(&profile_id, &body)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Json(json!({
            "ok": true,
            "data": effect,
        })));
    }

    let trimmed = std::str::from_utf8(&body).unwrap_or("").trim();
    if trimmed.is_empty() || trimmed == "null" {
        manager
            .unequip_profile_effect(&profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Json(json!({
            "ok": true,
            "data": serde_json::Value::Null,
        })));
    }

    let req: EquipSlotRequest = serde_json::from_str(trimmed)
        .map_err(|err| AppError::BadRequest(format!("Payload inválido: {err}")))?;

    let applied = apply_profile_effect_slot(&manager, &profile_id, Some(req)).await?;
    Ok(Json(json!({
        "ok": true,
        "data": applied,
    })))
}

async fn update_profile_cosmetics(
    State(manager): State<CosmeticsManager>,
    Path(profile_id): Path<String>,
    Query(slot_query): Query<BinarySlotQuery>,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<impl IntoResponse> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if content_type.starts_with("image/")
        || content_type.starts_with("video/")
        || content_type.starts_with("application/octet-stream")
    {
        let slot = slot_query.slot.as_deref().unwrap_or("decoration");
        if slot.eq_ignore_ascii_case("nameplate") {
            let nameplate = manager
                .upload_custom_nameplate(&profile_id, &body)
                .await
                .map_err(|err| AppError::BadRequest(err.to_string()))?;
            return Ok(Json(json!({
                "ok": true,
                "data": { "nameplate": nameplate },
            })));
        }
        if slot.eq_ignore_ascii_case("profile_effect")
            || slot.eq_ignore_ascii_case("profile-effect")
            || slot.eq_ignore_ascii_case("effect")
        {
            let effect = manager
                .upload_custom_profile_effect(&profile_id, &body)
                .await
                .map_err(|err| AppError::BadRequest(err.to_string()))?;
            return Ok(Json(json!({
                "ok": true,
                "data": { "profileEffect": effect },
            })));
        }
        let decoration = manager
            .upload_custom_decoration(&profile_id, &body)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Json(json!({
            "ok": true,
            "data": { "decoration": decoration },
        })));
    }

    let trimmed = std::str::from_utf8(&body).unwrap_or("").trim();
    let req: UpdateProfileCosmeticsRequest = serde_json::from_str(trimmed)
        .map_err(|err| AppError::BadRequest(format!("Payload inválido: {err}")))?;

    if let Some(decoration_patch) = req.decoration {
        let _ = apply_decoration_slot(&manager, &profile_id, decoration_patch).await?;
    }
    if let Some(nameplate_patch) = req.nameplate {
        let _ = apply_nameplate_slot(&manager, &profile_id, nameplate_patch).await?;
    }
    if let Some(effect_patch) = req.profile_effect {
        let _ = apply_profile_effect_slot(&manager, &profile_id, effect_patch).await?;
    }
    if let Some(name_style_patch) = req.name_style {
        let _ = manager
            .set_profile_name_style(&profile_id, name_style_patch)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
    }

    let state = manager
        .get_profile_cosmetics_state(&profile_id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": {
            "decoration": state.avatar_decoration,
            "nameplate": state.nameplate,
            "profileEffect": state.profile_effect,
            "nameStyle": state.name_style,
        }
    })))
}

async fn apply_decoration_slot(
    manager: &CosmeticsManager,
    profile_id: &str,
    slot: Option<EquipSlotRequest>,
) -> AppResult<Option<crate::infra::cosmetics::ResolvedAvatarDecoration>> {
    let Some(req) = slot else {
        manager
            .unequip_decoration(profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(None);
    };
    if req.clear
        || (req.pack_id.is_none() && req.item_id.is_none() && req.custom_file_base64.is_none())
    {
        manager
            .unequip_decoration(profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(None);
    }
    if let Some(raw_b64) = req.custom_file_base64.as_deref() {
        let decoded = decode_limited_base64(raw_b64)?;
        let decoration = manager
            .upload_custom_decoration(profile_id, &decoded)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Some(decoration));
    }
    let (Some(pack_id), Some(item_id)) = (req.pack_id.as_deref(), req.item_id.as_deref()) else {
        return Err(AppError::BadRequest(
            "Informe packId e itemId, customFileBase64, ou null para remover".to_string(),
        ));
    };
    let decoration = manager
        .equip_pack_decoration(profile_id, pack_id, item_id)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Some(decoration))
}

async fn apply_nameplate_slot(
    manager: &CosmeticsManager,
    profile_id: &str,
    slot: Option<EquipSlotRequest>,
) -> AppResult<Option<crate::infra::cosmetics::ResolvedNameplate>> {
    let Some(req) = slot else {
        manager
            .unequip_nameplate(profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(None);
    };
    if req.clear
        || (req.pack_id.is_none() && req.item_id.is_none() && req.custom_file_base64.is_none())
    {
        manager
            .unequip_nameplate(profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(None);
    }
    if let Some(raw_b64) = req.custom_file_base64.as_deref() {
        let decoded = decode_limited_base64(raw_b64)?;
        let nameplate = manager
            .upload_custom_nameplate(profile_id, &decoded)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Some(nameplate));
    }
    let (Some(pack_id), Some(item_id)) = (req.pack_id.as_deref(), req.item_id.as_deref()) else {
        return Err(AppError::BadRequest(
            "Informe packId e itemId, customFileBase64, ou null para remover".to_string(),
        ));
    };
    let nameplate = manager
        .equip_pack_nameplate(profile_id, pack_id, item_id)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Some(nameplate))
}

async fn apply_profile_effect_slot(
    manager: &CosmeticsManager,
    profile_id: &str,
    slot: Option<EquipSlotRequest>,
) -> AppResult<Option<crate::infra::cosmetics::ResolvedProfileEffect>> {
    let Some(req) = slot else {
        manager
            .unequip_profile_effect(profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(None);
    };
    if req.clear
        || (req.pack_id.is_none() && req.item_id.is_none() && req.custom_file_base64.is_none())
    {
        manager
            .unequip_profile_effect(profile_id)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(None);
    }
    if let Some(raw_b64) = req.custom_file_base64.as_deref() {
        let decoded = decode_limited_base64_with_cap(raw_b64, MAX_CUSTOM_PROFILE_EFFECT_BYTES)?;
        let effect = manager
            .upload_custom_profile_effect(profile_id, &decoded)
            .await
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
        return Ok(Some(effect));
    }
    let (Some(pack_id), Some(item_id)) = (req.pack_id.as_deref(), req.item_id.as_deref()) else {
        return Err(AppError::BadRequest(
            "Informe packId e itemId, customFileBase64, ou null para remover".to_string(),
        ));
    };
    let effect = manager
        .equip_pack_profile_effect(profile_id, pack_id, item_id)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Some(effect))
}

fn decode_limited_base64(raw_b64: &str) -> AppResult<Vec<u8>> {
    decode_limited_base64_with_cap(raw_b64, MAX_CUSTOM_COSMETIC_BYTES)
}

fn decode_limited_base64_with_cap(raw_b64: &str, max_bytes: usize) -> AppResult<Vec<u8>> {
    let stripped = raw_b64
        .trim()
        .split_once(',')
        .map(|(_, data)| data)
        .unwrap_or(raw_b64.trim());
    let decoded = BASE64_STANDARD
        .decode(stripped)
        .map_err(|_| AppError::BadRequest("Base64 inválido".to_string()))?;
    if decoded.len() > max_bytes {
        return Err(AppError::BadRequest(format!(
            "Arquivo excede o limite máximo de {} MB",
            max_bytes / (1024 * 1024)
        )));
    }
    Ok(decoded)
}

async fn serve_asset(
    State(manager): State<CosmeticsManager>,
    Path(key): Path<String>,
) -> Response {
    match manager.serve_cached_asset(&key).await {
        Ok((bytes, mime)) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, mime),
                (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
                (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            ],
            bytes,
        )
            .into_response(),
        Err(err) => {
            let msg = err.to_string();
            let status = if msg.contains("desativados") {
                StatusCode::FORBIDDEN
            } else {
                StatusCode::NOT_FOUND
            };
            (status, Json(json!({ "ok": false, "error": msg }))).into_response()
        }
    }
}

async fn serve_custom_file(
    State(manager): State<CosmeticsManager>,
    Path((profile_id, filename)): Path<(String, String)>,
) -> Response {
    match manager.serve_custom_file(&profile_id, &filename).await {
        Ok((bytes, mime)) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, mime),
                (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
                (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            ],
            bytes,
        )
            .into_response(),
        Err(err) => {
            let msg = err.to_string();
            let status = if msg.contains("desativados") {
                StatusCode::FORBIDDEN
            } else {
                StatusCode::NOT_FOUND
            };
            (status, Json(json!({ "ok": false, "error": msg }))).into_response()
        }
    }
}

async fn list_fonts(State(manager): State<CosmeticsManager>) -> AppResult<impl IntoResponse> {
    let fonts = manager
        .list_fonts()
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": fonts,
    })))
}

async fn upload_custom_font(
    State(manager): State<CosmeticsManager>,
    Query(query): Query<FontUploadQuery>,
    headers: HeaderMap,
    body: Bytes,
) -> AppResult<impl IntoResponse> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let header_name = headers
        .get("x-font-name")
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);

    let (font_name, raw_bytes) = if content_type.starts_with("application/json")
        || body.first().copied() == Some(b'{')
    {
        let req: UploadFontBase64Request = serde_json::from_slice(&body)
            .map_err(|err| AppError::BadRequest(format!("Payload de fonte inválido: {err}")))?;
        let decoded = decode_limited_base64_with_cap(&req.data_base64, MAX_CUSTOM_FONT_BYTES)?;
        (req.name.or(query.name).or(header_name), decoded)
    } else {
        if body.len() > MAX_CUSTOM_FONT_BYTES {
            return Err(AppError::BadRequest(
                "Arquivo de fonte excede o limite máximo de 5 MB".to_string(),
            ));
        }
        (query.name.or(header_name), body.to_vec())
    };

    let saved = manager
        .upload_custom_font(font_name.as_deref(), &raw_bytes)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "data": saved,
    })))
}

async fn serve_custom_font(
    State(manager): State<CosmeticsManager>,
    Path(id): Path<String>,
) -> Response {
    match manager.serve_custom_font(&id).await {
        Ok((bytes, mime)) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, mime),
                (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
                (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            ],
            bytes,
        )
            .into_response(),
        Err(err) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn delete_custom_font(
    State(manager): State<CosmeticsManager>,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let deleted = manager
        .delete_custom_font(&id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    if !deleted {
        return Err(AppError::NotFound(format!("Fonte '{}' não encontrada", id)));
    }
    Ok(Json(json!({
        "ok": true,
        "deleted": true,
    })))
}

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use chrono::Utc;
use reqwest::header::{ETAG, IF_NONE_MATCH};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use url::Url;

use crate::api::handlers::settings::{load_cosmetics_settings, CosmeticsSettings};
use crate::infra::image_cache::is_forbidden_image_ip;

use super::media::{
    inspect_cached_cosmetic_asset, inspect_cosmetic_media, inspect_nameplate_media,
    inspect_profile_effect_media, sha256_hex, MAX_CUSTOM_PROFILE_EFFECT_BYTES,
};

const MAX_PACK_JSON_BYTES: usize = 8 * 1024 * 1024;
const MAX_PACK_ITEMS: usize = 5_000;
const MAX_EFFECT_LAYERS: usize = 16;
const HTTP_TIMEOUT_SECS: u64 = 15;
const DEFAULT_DECORATION_SCALE: f32 = 1.2;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticPackCredit {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticPackManifest {
    pub id: String,
    pub name: String,
    #[serde(default = "default_version")]
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_base_url: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub credits: Vec<CosmeticPackCredit>,
    #[serde(default)]
    pub items: Vec<CosmeticPackItem>,
}

fn default_version() -> String {
    "1.0.0".to_string()
}

fn default_scale() -> f32 {
    DEFAULT_DECORATION_SCALE
}

fn default_item_type() -> String {
    "decoration".to_string()
}

fn default_z_order() -> i32 {
    1
}

fn default_layer_duration_ms() -> u32 {
    3000
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticEffectLayer {
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_url: Option<String>,
    #[serde(default = "default_z_order")]
    pub z_order: i32,
    #[serde(default)]
    pub start_ms: u32,
    #[serde(default = "default_layer_duration_ms")]
    pub duration_ms: u32,
    #[serde(default, rename = "loop")]
    pub loop_anim: bool,
    #[serde(default)]
    pub loop_delay_ms: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticPackItem {
    pub id: String,
    #[serde(default = "default_item_type", rename = "type")]
    pub item_type: String,
    pub name: String,
    #[serde(default = "default_category")]
    pub category: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub animated: bool,
    #[serde(default)]
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub static_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_static_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reduced_motion_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_reduced_motion_url: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub layers: Vec<CosmeticEffectLayer>,
    #[serde(default = "default_scale")]
    pub scale: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub palette_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
}

fn default_category() -> String {
    "general".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticPackSummary {
    pub id: String,
    pub name: String,
    pub version: String,
    pub source_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub etag: Option<String>,
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_synced_at: Option<i64>,
    pub item_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub credits: Vec<CosmeticPackCredit>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedProfileEffectLayer {
    pub url: String,
    pub z_order: i32,
    pub start_ms: u32,
    pub duration_ms: u32,
    #[serde(rename = "loop")]
    pub loop_anim: bool,
    pub loop_delay_ms: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedProfileEffect {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pack_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub static_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reduced_motion_url: Option<String>,
    #[serde(default)]
    pub layers: Vec<ResolvedProfileEffectLayer>,
    pub animated: bool,
    pub is_custom: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedCosmeticItem {
    pub id: String,
    #[serde(rename = "type")]
    pub item_type: String,
    pub pack_id: String,
    pub pack_name: String,
    pub name: String,
    pub category: String,
    pub source: String,
    pub animated: bool,
    #[serde(default)]
    pub is_video: bool,
    /// Local Waluna cache endpoint (`/api/v1/cosmetics/assets/<key>`)
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub static_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reduced_motion_url: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub layers: Vec<ResolvedProfileEffectLayer>,
    pub scale: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub palette_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticsPacksPayload {
    pub enabled: bool,
    pub animate_on_hover_only: bool,
    pub packs: Vec<CosmeticPackSummary>,
    pub items: Vec<ResolvedCosmeticItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedAvatarDecoration {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pack_id: Option<String>,
    /// Local URL served by Waluna core (`/api/v1/cosmetics/assets/...` or `/api/v1/cosmetics/custom/...`)
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub static_url: Option<String>,
    pub scale: f32,
    pub animated: bool,
    pub is_custom: bool,
    /// Optional public HTTPS URL used only when sharing presence in WatchTogether rooms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remote_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedNameplate {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pack_id: Option<String>,
    /// Local URL served by Waluna core (`/api/v1/cosmetics/assets/...` or `/api/v1/cosmetics/custom/...`)
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub static_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub palette_color: Option<String>,
    pub animated: bool,
    pub is_custom: bool,
    pub is_video: bool,
    /// Optional public HTTPS URL used when sharing presence in WatchTogether rooms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remote_url: Option<String>,
}

fn default_name_style_font() -> String {
    "default".to_string()
}

fn default_name_style_glow_intensity() -> f32 {
    1.0
}

fn default_name_style_speed() -> f32 {
    1.0
}

fn default_outline_width() -> f32 {
    2.0
}

pub const MAX_CUSTOM_FONT_BYTES: usize = 5 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NameStyleOutlineConfig {
    #[serde(default)]
    pub enabled: bool,
    pub color: String,
    #[serde(default = "default_outline_width")]
    pub width: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CosmeticFontInfo {
    pub id: String,
    pub name: String,
    pub family: String,
    pub category: String,
    pub is_custom: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct CustomFontRow {
    id: String,
    name: String,
    filename: String,
    format: String,
    #[allow(dead_code)]
    size_bytes: i64,
    #[allow(dead_code)]
    created_at: i64,
}

fn default_profile_theme_intensity() -> f32 {
    0.85
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProfileThemeConfig {
    #[serde(default)]
    pub enabled: bool,
    pub primary_color: String,
    pub accent_color: String,
    #[serde(default = "default_profile_theme_intensity")]
    pub intensity: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset_id: Option<String>,
}

/// Validates and normalizes a `ProfileThemeConfig` (`#RRGGBB` colors, `intensity` in `0.2..=1.0`).
pub fn sanitize_profile_theme(input: ProfileThemeConfig) -> Result<ProfileThemeConfig> {
    let normalize_hex = |raw: &str, label: &str| -> Result<String> {
        let trimmed = raw.trim();
        let bytes = trimmed.as_bytes();
        if bytes.len() == 7
            && bytes[0] == b'#'
            && bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
        {
            Ok(trimmed.to_ascii_lowercase())
        } else {
            Err(anyhow!("{label} deve estar no formato #RRGGBB"))
        }
    };

    let primary_color = normalize_hex(&input.primary_color, "primaryColor")?;
    let accent_color = normalize_hex(&input.accent_color, "accentColor")?;
    let intensity = if input.intensity.is_finite() {
        input.intensity.clamp(0.2, 1.0)
    } else {
        0.85
    };
    let preset_id = input.preset_id.and_then(|raw| {
        let clean: String = raw
            .trim()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .take(48)
            .collect();
        if clean.is_empty() {
            None
        } else {
            Some(clean)
        }
    });

    Ok(ProfileThemeConfig {
        enabled: input.enabled,
        primary_color,
        accent_color,
        intensity,
        preset_id,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NameStyleConfig {
    pub effect: String,
    #[serde(default)]
    pub colors: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outline: Option<NameStyleOutlineConfig>,
    #[serde(default = "default_name_style_font")]
    pub font: String,
    #[serde(default = "default_name_style_glow_intensity")]
    pub glow_intensity: f32,
    #[serde(default = "default_name_style_speed")]
    pub speed: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedProfileCosmeticsState {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_decoration: Option<ResolvedAvatarDecoration>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nameplate: Option<ResolvedNameplate>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_effect: Option<ResolvedProfileEffect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_theme: Option<ProfileThemeConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_style: Option<NameStyleConfig>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct PackRow {
    id: String,
    name: String,
    source_url: String,
    etag: Option<String>,
    enabled: i64,
    last_synced_at: Option<i64>,
    raw_json: String,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct ProfileCosmeticRow {
    profile_id: String,
    decoration_pack_id: Option<String>,
    decoration_item_id: Option<String>,
    custom_decoration_path: Option<String>,
    nameplate_pack_id: Option<String>,
    nameplate_item_id: Option<String>,
    custom_nameplate_path: Option<String>,
    profile_effect_pack_id: Option<String>,
    profile_effect_item_id: Option<String>,
    custom_profile_effect_path: Option<String>,
    profile_theme_json: Option<String>,
    name_style_json: Option<String>,
    animated_avatar_path: Option<String>,
    animated_banner_path: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RefreshPackResult {
    pub not_modified: bool,
    pub pack: CosmeticPackSummary,
}

#[derive(Clone)]
pub struct CosmeticsManager {
    pool: SqlitePool,
    cache_dir: PathBuf,
    data_dir: PathBuf,
    client: reqwest::Client,
}

impl CosmeticsManager {
    pub fn new(pool: SqlitePool, cache_dir: PathBuf, data_dir: PathBuf) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(HTTP_TIMEOUT_SECS))
            .user_agent("Waluna-Cosmetics/1.0")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            pool,
            cache_dir,
            data_dir,
            client,
        }
    }

    pub fn assets_dir(&self) -> PathBuf {
        self.cache_dir.join("cosmetics").join("assets")
    }

    pub fn custom_dir(&self, profile_id: &str) -> PathBuf {
        self.data_dir
            .join("cosmetics")
            .join("custom")
            .join(sanitize_segment(profile_id))
    }

    pub fn fonts_dir(&self) -> PathBuf {
        self.data_dir.join("fonts")
    }

    pub async fn list_fonts(&self) -> Result<Vec<CosmeticFontInfo>> {
        let mut fonts = builtin_cosmetic_fonts();
        let rows = sqlx::query_as::<_, CustomFontRow>(
            "SELECT id, name, filename, format, size_bytes, created_at
             FROM cosmetic_custom_fonts ORDER BY created_at DESC",
        )
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let dir = self.fonts_dir();
        for row in rows {
            if dir.join(&row.filename).is_file() {
                fonts.push(CosmeticFontInfo {
                    id: format!("custom:{}", row.id),
                    name: row.name.clone(),
                    family: format!("WalunaCustomFont_{}", sanitize_segment(&row.id)),
                    category: "custom".to_string(),
                    is_custom: true,
                    url: Some(format!("/api/v1/cosmetics/fonts/{}/file", row.id)),
                    format: Some(row.format),
                });
            }
        }
        Ok(fonts)
    }

    pub async fn upload_custom_font(
        &self,
        raw_name: Option<&str>,
        bytes: &[u8],
    ) -> Result<CosmeticFontInfo> {
        if bytes.is_empty() {
            return Err(anyhow!("Arquivo de fonte vazio"));
        }
        if bytes.len() > MAX_CUSTOM_FONT_BYTES {
            return Err(anyhow!("Arquivo de fonte excede o limite de 5 MB"));
        }
        let (ext, format_name) = detect_font_format(bytes)?;

        let id = format!("f_{}", &sha256_hex(bytes)[..12]);
        let clean_name = raw_name
            .map(|n| {
                let stem = n
                    .rsplit(['/', '\\'])
                    .next()
                    .unwrap_or(n)
                    .split('.')
                    .next()
                    .unwrap_or(n);
                sanitize_label(stem, 48)
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Custom Font {}", &id[2..6]));

        let filename = format!("{id}.{ext}");
        let dir = self.fonts_dir();
        tokio::fs::create_dir_all(&dir).await?;
        let final_path = dir.join(&filename);
        let tmp_path = dir.join(format!(".{filename}.tmp"));
        tokio::fs::write(&tmp_path, bytes).await?;
        tokio::fs::rename(&tmp_path, &final_path).await?;

        let now = Utc::now().timestamp_millis();
        sqlx::query(
            "INSERT INTO cosmetic_custom_fonts (id, name, filename, format, size_bytes, created_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               filename = excluded.filename,
               format = excluded.format,
               size_bytes = excluded.size_bytes",
        )
        .bind(&id)
        .bind(&clean_name)
        .bind(&filename)
        .bind(format_name)
        .bind(bytes.len() as i64)
        .bind(now)
        .execute(&self.pool)
        .await?;

        Ok(CosmeticFontInfo {
            id: format!("custom:{id}"),
            name: clean_name,
            family: format!("WalunaCustomFont_{id}"),
            category: "custom".to_string(),
            is_custom: true,
            url: Some(format!("/api/v1/cosmetics/fonts/{id}/file")),
            format: Some(format_name.to_string()),
        })
    }

    pub async fn serve_custom_font(&self, raw_id: &str) -> Result<(Vec<u8>, &'static str)> {
        let id = sanitize_segment(raw_id.trim_start_matches("custom:"));
        if id.is_empty() {
            return Err(anyhow!("ID de fonte inválido"));
        }
        let row = sqlx::query_as::<_, CustomFontRow>(
            "SELECT id, name, filename, format, size_bytes, created_at
             FROM cosmetic_custom_fonts WHERE id = ?",
        )
        .bind(&id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(row) = row else {
            return Err(anyhow!("Fonte customizada não encontrada"));
        };
        let path = self.fonts_dir().join(&row.filename);
        if !path.is_file() {
            return Err(anyhow!("Arquivo de fonte não encontrado no disco"));
        }
        let mime = match row.format.as_str() {
            "woff2" => "font/woff2",
            "opentype" => "font/otf",
            _ => "font/ttf",
        };
        let bytes = tokio::fs::read(&path).await?;
        Ok((bytes, mime))
    }

    pub async fn delete_custom_font(&self, raw_id: &str) -> Result<bool> {
        let id = sanitize_segment(raw_id.trim_start_matches("custom:"));
        if id.is_empty() {
            return Ok(false);
        }
        let row = sqlx::query_as::<_, CustomFontRow>(
            "SELECT id, name, filename, format, size_bytes, created_at
             FROM cosmetic_custom_fonts WHERE id = ?",
        )
        .bind(&id)
        .fetch_optional(&self.pool)
        .await?;
        let Some(row) = row else {
            return Ok(false);
        };
        sqlx::query("DELETE FROM cosmetic_custom_fonts WHERE id = ?")
            .bind(&id)
            .execute(&self.pool)
            .await?;
        let path = self.fonts_dir().join(&row.filename);
        let _ = tokio::fs::remove_file(&path).await;
        Ok(true)
    }

    pub async fn settings(&self) -> CosmeticsSettings {
        load_cosmetics_settings(&self.pool).await
    }

    pub async fn list_packs(
        &self,
        include_disabled: bool,
        item_type_filter: Option<&str>,
    ) -> Result<CosmeticsPacksPayload> {
        let settings = self.settings().await;
        if !settings.enable_profile_cosmetics && !include_disabled {
            return Ok(CosmeticsPacksPayload {
                enabled: false,
                animate_on_hover_only: settings.animate_cosmetics_on_hover_only,
                packs: Vec::new(),
                items: Vec::new(),
            });
        }

        let normalized_filter = item_type_filter
            .map(|s| normalize_item_type(s).to_string())
            .filter(|_| {
                item_type_filter.is_some_and(|raw| {
                    matches!(
                        raw.trim().to_ascii_lowercase().as_str(),
                        "decoration" | "nameplate" | "profile_effect" | "profile-effect" | "effect"
                    )
                })
            });

        let rows = self.load_pack_rows().await?;
        let assets_dir = self.assets_dir();
        let mut packs = Vec::with_capacity(rows.len());
        let mut items = Vec::new();
        let mut seen_sha = HashSet::new();

        for row in rows {
            let Ok(manifest) = serde_json::from_str::<CosmeticPackManifest>(&row.raw_json) else {
                continue;
            };
            let pack_enabled = row.enabled != 0;
            packs.push(CosmeticPackSummary {
                id: row.id.clone(),
                name: row.name.clone(),
                version: manifest.version.clone(),
                source_url: row.source_url.clone(),
                etag: row.etag.clone(),
                enabled: pack_enabled,
                last_synced_at: row.last_synced_at,
                item_count: manifest.items.len(),
                credits: manifest.credits.clone(),
            });

            if !pack_enabled {
                continue;
            }

            for item in &manifest.items {
                let item_type = normalize_item_type(&item.item_type);
                if let Some(ref filter) = normalized_filter {
                    if item_type != filter.as_str() {
                        continue;
                    }
                }

                if let Some(sha) = item.sha256.as_deref().filter(|s| is_valid_sha256(s)) {
                    if !seen_sha.insert(format!("{item_type}:{}", sha.to_ascii_lowercase())) {
                        continue;
                    }
                }

                let static_local = resolve_static_candidates(item, &manifest, &row.source_url)
                    .first()
                    .map(|remote_static| {
                        let static_key = asset_cache_key(None, remote_static);
                        format!("/api/v1/cosmetics/assets/{static_key}")
                    });

                if item_type == "profile_effect" {
                    let resolved_layers =
                        resolve_effect_layers(item, &manifest, &row.source_url);
                    let reduced_local =
                        resolve_reduced_motion_candidates(item, &manifest, &row.source_url)
                            .first()
                            .map(|remote_red| {
                                let key = asset_cache_key(None, remote_red);
                                format!("/api/v1/cosmetics/assets/{key}")
                            });

                    if resolved_layers.is_empty() && static_local.is_none() && reduced_local.is_none()
                    {
                        continue;
                    }

                    let cached = !resolved_layers.is_empty()
                        && resolved_layers.iter().all(|l| {
                            l.url
                                .rsplit('/')
                                .next()
                                .is_some_and(|k| find_cached_asset_file(&assets_dir, k).is_some())
                        });
                    let preview_url = static_local
                        .clone()
                        .or_else(|| reduced_local.clone())
                        .or_else(|| resolved_layers.first().map(|l| l.url.clone()))
                        .unwrap_or_default();

                    items.push(ResolvedCosmeticItem {
                        id: item.id.clone(),
                        item_type: item_type.to_string(),
                        pack_id: row.id.clone(),
                        pack_name: row.name.clone(),
                        name: item.name.clone(),
                        category: item.category.clone(),
                        source: item.source.clone(),
                        animated: item.animated || !resolved_layers.is_empty(),
                        is_video: false,
                        url: preview_url,
                        static_url: static_local,
                        reduced_motion_url: reduced_local,
                        layers: resolved_layers,
                        scale: 1.0,
                        palette_color: sanitize_hex_color(item.palette_color.as_deref()),
                        sha256: item.sha256.clone(),
                        cached,
                    });
                    continue;
                }

                let candidates = resolve_primary_candidates(item, &manifest, &row.source_url);
                let Some(primary_url) = candidates.first() else {
                    continue;
                };
                let asset_key = asset_cache_key(item.sha256.as_deref(), primary_url);
                let cached_info = find_cached_asset_file(&assets_dir, &asset_key);
                let cached = cached_info.is_some();
                let is_video = cached_info
                    .as_ref()
                    .is_some_and(|(_, mime)| *mime == "video/webm")
                    || primary_url
                        .split('?')
                        .next()
                        .unwrap_or(primary_url)
                        .to_ascii_lowercase()
                        .ends_with(".webm");

                items.push(ResolvedCosmeticItem {
                    id: item.id.clone(),
                    item_type: item_type.to_string(),
                    pack_id: row.id.clone(),
                    pack_name: row.name.clone(),
                    name: item.name.clone(),
                    category: item.category.clone(),
                    source: item.source.clone(),
                    animated: item.animated || is_video,
                    is_video,
                    url: format!("/api/v1/cosmetics/assets/{asset_key}"),
                    static_url: static_local,
                    reduced_motion_url: None,
                    layers: Vec::new(),
                    scale: clamp_scale(item.scale),
                    palette_color: sanitize_hex_color(item.palette_color.as_deref()),
                    sha256: item.sha256.clone(),
                    cached,
                });
            }
        }

        Ok(CosmeticsPacksPayload {
            enabled: settings.enable_profile_cosmetics,
            animate_on_hover_only: settings.animate_cosmetics_on_hover_only,
            packs,
            items,
        })
    }

    pub async fn add_pack_from_url(&self, raw_url: &str) -> Result<CosmeticPackSummary> {
        let settings = self.settings().await;
        if !settings.enable_profile_cosmetics {
            return Err(anyhow!(
                "Cosméticos de perfil estão desativados nas configurações"
            ));
        }

        let url = validate_remote_url(raw_url)?;
        let response = self
            .client
            .get(url.as_str())
            .send()
            .await
            .with_context(|| format!("Falha ao baixar pack.json de {url}"))?;
        if !response.status().is_success() {
            return Err(anyhow!(
                "Servidor retornou HTTP {} ao baixar pack.json",
                response.status().as_u16()
            ));
        }
        let etag = response
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let bytes = read_limited_bytes(response, MAX_PACK_JSON_BYTES).await?;
        let manifest: CosmeticPackManifest =
            serde_json::from_slice(&bytes).context("pack.json inválido ou malformado")?;
        self.import_pack_manifest(url.as_str(), manifest, etag)
            .await
    }

    pub async fn import_pack_manifest(
        &self,
        source_url: &str,
        manifest: CosmeticPackManifest,
        etag: Option<String>,
    ) -> Result<CosmeticPackSummary> {
        let normalized = validate_and_dedup_manifest(manifest, source_url)?;
        let now = Utc::now().timestamp_millis();
        let raw_json = serde_json::to_string(&normalized)?;
        let item_count = normalized.items.len();

        sqlx::query(
            "INSERT INTO cosmetic_packs (id, name, source_url, etag, enabled, last_synced_at, raw_json)
             VALUES (?, ?, ?, ?, 1, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               source_url = excluded.source_url,
               etag = excluded.etag,
               enabled = 1,
               last_synced_at = excluded.last_synced_at,
               raw_json = excluded.raw_json",
        )
        .bind(&normalized.id)
        .bind(&normalized.name)
        .bind(source_url)
        .bind(&etag)
        .bind(now)
        .bind(&raw_json)
        .execute(&self.pool)
        .await?;

        Ok(CosmeticPackSummary {
            id: normalized.id,
            name: normalized.name,
            version: normalized.version,
            source_url: source_url.to_string(),
            etag,
            enabled: true,
            last_synced_at: Some(now),
            item_count,
            credits: normalized.credits,
        })
    }

    pub async fn register_plugin_pack(
        &self,
        plugin_id: &str,
        mut manifest: CosmeticPackManifest,
        source_url: Option<&str>,
    ) -> Result<usize> {
        let pack_id = plugin_pack_id(plugin_id)?;
        manifest.id = pack_id;
        let fallback_src = format!("plugin://{}/inline", sanitize_identifier(plugin_id));
        let src = source_url
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&fallback_src);
        let summary = self.import_pack_manifest(src, manifest, None).await?;
        Ok(summary.item_count)
    }

    pub async fn register_plugin_manifest_file(
        &self,
        plugin_id: &str,
        plugin_dir: &Path,
        manifest_file: &str,
    ) -> Result<usize> {
        let path = resolve_safe_plugin_manifest_path(plugin_dir, manifest_file)?;
        let metadata = tokio::fs::metadata(&path)
            .await
            .with_context(|| format!("Manifest '{}' não encontrado no plugin '{}'", manifest_file, plugin_id))?;
        if !metadata.is_file() {
            return Err(anyhow!("Caminho do manifest não é um arquivo válido"));
        }
        if metadata.len() as usize > MAX_PACK_JSON_BYTES {
            return Err(anyhow!("pack.json do plugin excede o limite de {} bytes", MAX_PACK_JSON_BYTES));
        }

        let bytes = tokio::fs::read(&path)
            .await
            .with_context(|| format!("Falha ao ler manifest '{}'", manifest_file))?;
        let manifest: CosmeticPackManifest =
            serde_json::from_slice(&bytes).context("pack.json do plugin inválido ou malformado")?;
        let clean_rel = manifest_file.trim().replace('\\', "/").trim_start_matches('/').to_string();
        let src = format!("plugin://{}/{}", sanitize_identifier(plugin_id), clean_rel);
        self.register_plugin_pack(plugin_id, manifest, Some(&src)).await
    }

    pub async fn register_plugin_pack_url(&self, plugin_id: &str, raw_url: &str) -> Result<usize> {
        let settings = self.settings().await;
        if !settings.enable_profile_cosmetics {
            return Ok(0);
        }
        let pack_id = plugin_pack_id(plugin_id)?;
        let url = validate_remote_url(raw_url)?;
        let response = self
            .client
            .get(url.as_str())
            .send()
            .await
            .with_context(|| format!("Falha ao baixar pack.json de {url}"))?;
        if !response.status().is_success() {
            return Err(anyhow!(
                "Servidor retornou HTTP {} ao baixar pack.json",
                response.status().as_u16()
            ));
        }
        let etag = response
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let bytes = read_limited_bytes(response, MAX_PACK_JSON_BYTES).await?;
        let mut manifest: CosmeticPackManifest =
            serde_json::from_slice(&bytes).context("pack.json inválido ou malformado")?;
        manifest.id = pack_id;
        let summary = self
            .import_pack_manifest(url.as_str(), manifest, etag)
            .await?;
        Ok(summary.item_count)
    }

    pub async fn unregister_plugin_pack(&self, plugin_id: &str) {
        let Ok(pack_id) = plugin_pack_id(plugin_id) else {
            return;
        };
        let res = sqlx::query("DELETE FROM cosmetic_packs WHERE id = ?")
            .bind(&pack_id)
            .execute(&self.pool)
            .await;
        if let Ok(done) = res {
            if done.rows_affected() > 0 {
                let _ = self.prune_unreferenced_assets().await;
            }
        }
    }

    pub async fn refresh_pack(&self, pack_id: &str) -> Result<RefreshPackResult> {
        let settings = self.settings().await;
        if !settings.enable_profile_cosmetics {
            return Err(anyhow!(
                "Cosméticos de perfil estão desativados nas configurações"
            ));
        }

        let row = sqlx::query_as::<_, PackRow>(
            "SELECT id, name, source_url, etag, enabled, last_synced_at, raw_json
             FROM cosmetic_packs WHERE id = ?",
        )
        .bind(pack_id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or_else(|| anyhow!("Pacote '{}' não encontrado", pack_id))?;

        if row.source_url.starts_with("plugin://") {
            let manifest = serde_json::from_str::<CosmeticPackManifest>(&row.raw_json)
                .unwrap_or(CosmeticPackManifest {
                    id: row.id.clone(),
                    name: row.name.clone(),
                    version: default_version(),
                    base_url: None,
                    fallback_base_url: None,
                    credits: Vec::new(),
                    items: Vec::new(),
                });
            return Ok(RefreshPackResult {
                not_modified: true,
                pack: CosmeticPackSummary {
                    id: row.id,
                    name: row.name,
                    version: manifest.version,
                    source_url: row.source_url,
                    etag: row.etag,
                    enabled: row.enabled != 0,
                    last_synced_at: row.last_synced_at,
                    item_count: manifest.items.len(),
                    credits: manifest.credits,
                },
            });
        }

        let url = validate_remote_url(&row.source_url)?;
        let mut req = self.client.get(url.as_str());
        if let Some(etag) = row.etag.as_deref().filter(|s| !s.trim().is_empty()) {
            req = req.header(IF_NONE_MATCH, etag);
        }

        let response = req
            .send()
            .await
            .with_context(|| format!("Falha ao atualizar pacote '{}'", row.name))?;

        let now = Utc::now().timestamp_millis();
        if response.status() == reqwest::StatusCode::NOT_MODIFIED {
            sqlx::query("UPDATE cosmetic_packs SET last_synced_at = ? WHERE id = ?")
                .bind(now)
                .bind(&row.id)
                .execute(&self.pool)
                .await?;
            let manifest = serde_json::from_str::<CosmeticPackManifest>(&row.raw_json)
                .unwrap_or(CosmeticPackManifest {
                    id: row.id.clone(),
                    name: row.name.clone(),
                    version: default_version(),
                    base_url: None,
                    fallback_base_url: None,
                    credits: Vec::new(),
                    items: Vec::new(),
                });
            return Ok(RefreshPackResult {
                not_modified: true,
                pack: CosmeticPackSummary {
                    id: row.id,
                    name: row.name,
                    version: manifest.version,
                    source_url: row.source_url,
                    etag: row.etag,
                    enabled: row.enabled != 0,
                    last_synced_at: Some(now),
                    item_count: manifest.items.len(),
                    credits: manifest.credits,
                },
            });
        }

        if !response.status().is_success() {
            return Err(anyhow!(
                "Servidor retornou HTTP {} ao atualizar pack.json",
                response.status().as_u16()
            ));
        }

        let next_etag = response
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or(row.etag.clone());

        let bytes = read_limited_bytes(response, MAX_PACK_JSON_BYTES).await?;
        let mut manifest: CosmeticPackManifest =
            serde_json::from_slice(&bytes).context("pack.json inválido")?;
        manifest.id = row.id.clone();
        let normalized = validate_and_dedup_manifest(manifest, &row.source_url)?;
        let raw_json = serde_json::to_string(&normalized)?;
        let item_count = normalized.items.len();

        sqlx::query(
            "UPDATE cosmetic_packs
             SET name = ?, etag = ?, last_synced_at = ?, raw_json = ?
             WHERE id = ?",
        )
        .bind(&normalized.name)
        .bind(&next_etag)
        .bind(now)
        .bind(&raw_json)
        .bind(&row.id)
        .execute(&self.pool)
        .await?;

        let _ = self.prune_unreferenced_assets().await;

        Ok(RefreshPackResult {
            not_modified: false,
            pack: CosmeticPackSummary {
                id: row.id,
                name: normalized.name,
                version: normalized.version,
                source_url: row.source_url,
                etag: next_etag,
                enabled: row.enabled != 0,
                last_synced_at: Some(now),
                item_count,
                credits: normalized.credits,
            },
        })
    }

    pub async fn set_pack_enabled(&self, pack_id: &str, enabled: bool) -> Result<bool> {
        let res = sqlx::query("UPDATE cosmetic_packs SET enabled = ? WHERE id = ?")
            .bind(if enabled { 1i64 } else { 0i64 })
            .bind(pack_id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn delete_pack(&self, pack_id: &str) -> Result<(bool, usize)> {
        let res = sqlx::query("DELETE FROM cosmetic_packs WHERE id = ?")
            .bind(pack_id)
            .execute(&self.pool)
            .await?;
        if res.rows_affected() == 0 {
            return Ok((false, 0));
        }

        let _ = sqlx::query(
            "UPDATE profile_cosmetics
             SET decoration_pack_id = CASE WHEN decoration_pack_id = ? THEN NULL ELSE decoration_pack_id END,
                 decoration_item_id = CASE WHEN decoration_pack_id = ? THEN NULL ELSE decoration_item_id END,
                 nameplate_pack_id = CASE WHEN nameplate_pack_id = ? THEN NULL ELSE nameplate_pack_id END,
                 nameplate_item_id = CASE WHEN nameplate_pack_id = ? THEN NULL ELSE nameplate_item_id END,
                 profile_effect_pack_id = CASE WHEN profile_effect_pack_id = ? THEN NULL ELSE profile_effect_pack_id END,
                 profile_effect_item_id = CASE WHEN profile_effect_pack_id = ? THEN NULL ELSE profile_effect_item_id END
             WHERE decoration_pack_id = ? OR nameplate_pack_id = ? OR profile_effect_pack_id = ?",
        )
        .bind(pack_id)
        .bind(pack_id)
        .bind(pack_id)
        .bind(pack_id)
        .bind(pack_id)
        .bind(pack_id)
        .bind(pack_id)
        .bind(pack_id)
        .bind(pack_id)
        .execute(&self.pool)
        .await;

        let pruned = self.prune_unreferenced_assets().await.unwrap_or(0);
        Ok((true, pruned))
    }

    pub async fn equip_pack_decoration(
        &self,
        profile_id: &str,
        pack_id: &str,
        item_id: &str,
    ) -> Result<ResolvedAvatarDecoration> {
        self.ensure_profile_exists(profile_id).await?;
        let row = sqlx::query_as::<_, PackRow>(
            "SELECT id, name, source_url, etag, enabled, last_synced_at, raw_json
             FROM cosmetic_packs WHERE id = ?",
        )
        .bind(pack_id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or_else(|| anyhow!("Pacote '{}' não encontrado", pack_id))?;

        let manifest: CosmeticPackManifest =
            serde_json::from_str(&row.raw_json).context("Pacote corrompido")?;
        let item = manifest
            .items
            .iter()
            .find(|i| i.id == item_id)
            .ok_or_else(|| anyhow!("Decoração '{}' não encontrada no pacote", item_id))?;

        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, decoration_pack_id, decoration_item_id, custom_decoration_path)
             VALUES (?, ?, ?, NULL)
             ON CONFLICT(profile_id) DO UPDATE SET
               decoration_pack_id = excluded.decoration_pack_id,
               decoration_item_id = excluded.decoration_item_id,
               custom_decoration_path = NULL",
        )
        .bind(profile_id)
        .bind(pack_id)
        .bind(item_id)
        .execute(&self.pool)
        .await?;

        // Warm both primary and static asset onto local disk so offline rendering works immediately.
        let settings = self.settings().await;
        if settings.enable_profile_cosmetics {
            let primary_candidates = resolve_primary_candidates(item, &manifest, &row.source_url);
            if let Some(primary_url) = primary_candidates.first() {
                let key = asset_cache_key(item.sha256.as_deref(), primary_url);
                let _ = self
                    .ensure_asset_cached_from_candidates(&key, &primary_candidates)
                    .await;
            }
            let static_candidates = resolve_static_candidates(item, &manifest, &row.source_url);
            if let Some(static_url) = static_candidates.first() {
                let static_key = asset_cache_key(None, static_url);
                let _ = self
                    .ensure_asset_cached_from_candidates(&static_key, &static_candidates)
                    .await;
            }
        }

        self.resolve_pack_item_decoration(&row, &manifest, item)
    }

    pub async fn upload_custom_decoration(
        &self,
        profile_id: &str,
        bytes: &[u8],
    ) -> Result<ResolvedAvatarDecoration> {
        self.ensure_profile_exists(profile_id).await?;
        let inspected = inspect_cosmetic_media(bytes)?;

        let dir = self.custom_dir(profile_id);
        fs::create_dir_all(&dir).context("Falha ao criar pasta de decorações customizadas")?;

        // Clean previous custom decoration files for this profile
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str() {
                    if name.starts_with("decoration-") {
                        let _ = fs::remove_file(entry.path());
                    }
                }
            }
        }

        let short_hash = &inspected.sha256[..16];
        let anim_tag = if inspected.animated { "anim" } else { "static" };
        let filename = format!("decoration-{anim_tag}-{short_hash}.{}", inspected.ext);
        let target = dir.join(&filename);
        let tmp = dir.join(format!(".{filename}.tmp"));
        fs::write(&tmp, bytes).context("Falha ao gravar decoração customizada")?;
        fs::rename(&tmp, &target).context("Falha ao finalizar decoração customizada")?;

        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, decoration_pack_id, decoration_item_id, custom_decoration_path)
             VALUES (?, NULL, NULL, ?)
             ON CONFLICT(profile_id) DO UPDATE SET
               decoration_pack_id = NULL,
               decoration_item_id = NULL,
               custom_decoration_path = excluded.custom_decoration_path",
        )
        .bind(profile_id)
        .bind(&filename)
        .execute(&self.pool)
        .await?;

        Ok(build_custom_decoration(profile_id, &filename, inspected.animated))
    }

    pub async fn unequip_decoration(&self, profile_id: &str) -> Result<()> {
        self.ensure_profile_exists(profile_id).await?;
        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, decoration_pack_id, decoration_item_id, custom_decoration_path)
             VALUES (?, NULL, NULL, NULL)
             ON CONFLICT(profile_id) DO UPDATE SET
               decoration_pack_id = NULL,
               decoration_item_id = NULL,
               custom_decoration_path = NULL",
        )
        .bind(profile_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn equip_pack_nameplate(
        &self,
        profile_id: &str,
        pack_id: &str,
        item_id: &str,
    ) -> Result<ResolvedNameplate> {
        self.ensure_profile_exists(profile_id).await?;
        let row = sqlx::query_as::<_, PackRow>(
            "SELECT id, name, source_url, etag, enabled, last_synced_at, raw_json
             FROM cosmetic_packs WHERE id = ?",
        )
        .bind(pack_id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or_else(|| anyhow!("Pacote '{}' não encontrado", pack_id))?;

        let manifest: CosmeticPackManifest =
            serde_json::from_str(&row.raw_json).context("Pacote corrompido")?;
        let item = manifest
            .items
            .iter()
            .find(|i| i.id == item_id && normalize_item_type(&i.item_type) == "nameplate")
            .ok_or_else(|| anyhow!("Nameplate '{}' não encontrado no pacote", item_id))?;

        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, nameplate_pack_id, nameplate_item_id, custom_nameplate_path)
             VALUES (?, ?, ?, NULL)
             ON CONFLICT(profile_id) DO UPDATE SET
               nameplate_pack_id = excluded.nameplate_pack_id,
               nameplate_item_id = excluded.nameplate_item_id,
               custom_nameplate_path = NULL",
        )
        .bind(profile_id)
        .bind(pack_id)
        .bind(item_id)
        .execute(&self.pool)
        .await?;

        let settings = self.settings().await;
        if settings.enable_profile_cosmetics {
            let primary_candidates = resolve_primary_candidates(item, &manifest, &row.source_url);
            if let Some(primary_url) = primary_candidates.first() {
                let key = asset_cache_key(item.sha256.as_deref(), primary_url);
                let _ = self
                    .ensure_asset_cached_from_candidates(&key, &primary_candidates)
                    .await;
            }
            let static_candidates = resolve_static_candidates(item, &manifest, &row.source_url);
            if let Some(static_url) = static_candidates.first() {
                let static_key = asset_cache_key(None, static_url);
                let _ = self
                    .ensure_asset_cached_from_candidates(&static_key, &static_candidates)
                    .await;
            }
        }

        self.resolve_pack_item_nameplate(&row, &manifest, item)
    }

    pub async fn upload_custom_nameplate(
        &self,
        profile_id: &str,
        bytes: &[u8],
    ) -> Result<ResolvedNameplate> {
        self.ensure_profile_exists(profile_id).await?;
        let inspected = inspect_nameplate_media(bytes)?;

        let dir = self.custom_dir(profile_id);
        fs::create_dir_all(&dir).context("Falha ao criar pasta de cosméticos customizados")?;

        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str() {
                    if name.starts_with("nameplate-") {
                        let _ = fs::remove_file(entry.path());
                    }
                }
            }
        }

        let short_hash = &inspected.sha256[..16];
        let anim_tag = if inspected.animated { "anim" } else { "static" };
        let filename = format!("nameplate-{anim_tag}-{short_hash}.{}", inspected.ext);
        let target = dir.join(&filename);
        let tmp = dir.join(format!(".{filename}.tmp"));
        fs::write(&tmp, bytes).context("Falha ao gravar nameplate customizado")?;
        fs::rename(&tmp, &target).context("Falha ao finalizar nameplate customizado")?;

        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, nameplate_pack_id, nameplate_item_id, custom_nameplate_path)
             VALUES (?, NULL, NULL, ?)
             ON CONFLICT(profile_id) DO UPDATE SET
               nameplate_pack_id = NULL,
               nameplate_item_id = NULL,
               custom_nameplate_path = excluded.custom_nameplate_path",
        )
        .bind(profile_id)
        .bind(&filename)
        .execute(&self.pool)
        .await?;

        Ok(build_custom_nameplate(
            profile_id,
            &filename,
            inspected.animated,
            inspected.ext == "webm",
        ))
    }

    pub async fn unequip_nameplate(&self, profile_id: &str) -> Result<()> {
        self.ensure_profile_exists(profile_id).await?;
        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, nameplate_pack_id, nameplate_item_id, custom_nameplate_path)
             VALUES (?, NULL, NULL, NULL)
             ON CONFLICT(profile_id) DO UPDATE SET
               nameplate_pack_id = NULL,
               nameplate_item_id = NULL,
               custom_nameplate_path = NULL",
        )
        .bind(profile_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn equip_pack_profile_effect(
        &self,
        profile_id: &str,
        pack_id: &str,
        item_id: &str,
    ) -> Result<ResolvedProfileEffect> {
        self.ensure_profile_exists(profile_id).await?;
        let row = sqlx::query_as::<_, PackRow>(
            "SELECT id, name, source_url, etag, enabled, last_synced_at, raw_json
             FROM cosmetic_packs WHERE id = ?",
        )
        .bind(pack_id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or_else(|| anyhow!("Pacote '{}' não encontrado", pack_id))?;

        let manifest: CosmeticPackManifest =
            serde_json::from_str(&row.raw_json).context("Pacote corrompido")?;
        let item = manifest
            .items
            .iter()
            .find(|i| i.id == item_id && normalize_item_type(&i.item_type) == "profile_effect")
            .ok_or_else(|| anyhow!("Efeito de perfil '{}' não encontrado no pacote", item_id))?;

        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, profile_effect_pack_id, profile_effect_item_id, custom_profile_effect_path)
             VALUES (?, ?, ?, NULL)
             ON CONFLICT(profile_id) DO UPDATE SET
               profile_effect_pack_id = excluded.profile_effect_pack_id,
               profile_effect_item_id = excluded.profile_effect_item_id,
               custom_profile_effect_path = NULL",
        )
        .bind(profile_id)
        .bind(pack_id)
        .bind(item_id)
        .execute(&self.pool)
        .await?;

        // Pre-warm every layer + static + reduced-motion asset to local disk for 100% offline playback.
        let settings = self.settings().await;
        if settings.enable_profile_cosmetics {
            let static_candidates = resolve_static_candidates(item, &manifest, &row.source_url);
            if let Some(static_url) = static_candidates.first() {
                let key = asset_cache_key(None, static_url);
                let _ = self
                    .ensure_asset_cached_from_candidates(&key, &static_candidates)
                    .await;
            }
            let reduced_candidates =
                resolve_reduced_motion_candidates(item, &manifest, &row.source_url);
            if let Some(red_url) = reduced_candidates.first() {
                let key = asset_cache_key(None, red_url);
                let _ = self
                    .ensure_asset_cached_from_candidates(&key, &reduced_candidates)
                    .await;
            }
            for layer in &item.layers {
                let layer_candidates = resolve_layer_candidates(layer, &manifest, &row.source_url);
                if let Some(primary) = layer_candidates.first() {
                    let key = asset_cache_key(layer.sha256.as_deref(), primary);
                    let _ = self
                        .ensure_asset_cached_from_candidates(&key, &layer_candidates)
                        .await;
                }
            }
        }

        self.resolve_pack_item_profile_effect(&row, &manifest, item)
    }

    pub async fn upload_custom_profile_effect(
        &self,
        profile_id: &str,
        bytes: &[u8],
    ) -> Result<ResolvedProfileEffect> {
        self.ensure_profile_exists(profile_id).await?;
        let inspected = inspect_profile_effect_media(bytes)?;

        let dir = self.custom_dir(profile_id);
        fs::create_dir_all(&dir).context("Falha ao criar pasta de cosméticos customizados")?;

        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str() {
                    if name.starts_with("effect-") {
                        let _ = fs::remove_file(entry.path());
                    }
                }
            }
        }

        let short_hash = &inspected.sha256[..16];
        let anim_tag = if inspected.animated { "anim" } else { "static" };
        let filename = format!("effect-{anim_tag}-{short_hash}.{}", inspected.ext);
        let target = dir.join(&filename);
        let tmp = dir.join(format!(".{filename}.tmp"));
        fs::write(&tmp, bytes).context("Falha ao gravar efeito de perfil customizado")?;
        fs::rename(&tmp, &target).context("Falha ao finalizar efeito de perfil customizado")?;

        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, profile_effect_pack_id, profile_effect_item_id, custom_profile_effect_path)
             VALUES (?, NULL, NULL, ?)
             ON CONFLICT(profile_id) DO UPDATE SET
               profile_effect_pack_id = NULL,
               profile_effect_item_id = NULL,
               custom_profile_effect_path = excluded.custom_profile_effect_path",
        )
        .bind(profile_id)
        .bind(&filename)
        .execute(&self.pool)
        .await?;

        Ok(build_custom_profile_effect(
            profile_id,
            &filename,
            inspected.animated,
        ))
    }

    pub async fn unequip_profile_effect(&self, profile_id: &str) -> Result<()> {
        self.ensure_profile_exists(profile_id).await?;
        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, profile_effect_pack_id, profile_effect_item_id, custom_profile_effect_path)
             VALUES (?, NULL, NULL, NULL)
             ON CONFLICT(profile_id) DO UPDATE SET
               profile_effect_pack_id = NULL,
               profile_effect_item_id = NULL,
               custom_profile_effect_path = NULL",
        )
        .bind(profile_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn set_profile_name_style(
        &self,
        profile_id: &str,
        style: Option<NameStyleConfig>,
    ) -> Result<Option<NameStyleConfig>> {
        self.ensure_profile_exists(profile_id).await?;
        let cleaned = style.and_then(sanitize_name_style);
        let serialized = cleaned
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;

        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, name_style_json)
             VALUES (?, ?)
             ON CONFLICT(profile_id) DO UPDATE SET
               name_style_json = excluded.name_style_json",
        )
        .bind(profile_id)
        .bind(&serialized)
        .execute(&self.pool)
        .await?;

        Ok(cleaned)
    }

    pub async fn record_animated_profile_media(
        pool: &SqlitePool,
        profile_id: &str,
        kind: &str,
        animated_path: Option<&str>,
    ) {
        let column = match kind {
            "avatar" => "animated_avatar_path",
            "banner" => "animated_banner_path",
            _ => return,
        };
        let query = format!(
            "INSERT INTO profile_cosmetics (profile_id, {column})
             VALUES (?, ?)
             ON CONFLICT(profile_id) DO UPDATE SET {column} = excluded.{column}"
        );
        let _ = sqlx::query(&query)
            .bind(profile_id)
            .bind(animated_path)
            .execute(pool)
            .await;
    }

    pub async fn get_profile_decoration(
        &self,
        profile_id: &str,
    ) -> Result<Option<ResolvedAvatarDecoration>> {
        Ok(self
            .get_profile_cosmetics_state(profile_id)
            .await?
            .avatar_decoration)
    }

    pub async fn set_profile_theme(
        &self,
        profile_id: &str,
        theme: Option<ProfileThemeConfig>,
    ) -> Result<Option<ProfileThemeConfig>> {
        self.ensure_profile_exists(profile_id).await?;
        let sanitized = match theme {
            Some(cfg) => Some(sanitize_profile_theme(cfg)?),
            None => None,
        };
        let raw_json = sanitized
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;
        sqlx::query(
            "INSERT INTO profile_cosmetics (profile_id, profile_theme_json)
             VALUES (?, ?)
             ON CONFLICT(profile_id) DO UPDATE SET
               profile_theme_json = excluded.profile_theme_json",
        )
        .bind(profile_id)
        .bind(&raw_json)
        .execute(&self.pool)
        .await?;
        Ok(sanitized)
    }

    pub async fn get_profile_cosmetics_state(
        &self,
        profile_id: &str,
    ) -> Result<ResolvedProfileCosmeticsState> {
        let settings = self.settings().await;
        if !settings.enable_profile_cosmetics {
            return Ok(ResolvedProfileCosmeticsState::default());
        }
        let row = sqlx::query_as::<_, ProfileCosmeticRow>(
            "SELECT profile_id, decoration_pack_id, decoration_item_id, custom_decoration_path,
                    nameplate_pack_id, nameplate_item_id, custom_nameplate_path,
                    profile_effect_pack_id, profile_effect_item_id, custom_profile_effect_path,
                    profile_theme_json, name_style_json, animated_avatar_path, animated_banner_path
             FROM profile_cosmetics WHERE profile_id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await?;

        let Some(row) = row else {
            return Ok(ResolvedProfileCosmeticsState::default());
        };
        let avatar_decoration = self.resolve_profile_decoration_row(&row, None).await?;
        let nameplate = self.resolve_profile_nameplate_row(&row, None).await?;
        let profile_effect = self.resolve_profile_effect_row(&row, None).await?;
        let profile_theme = row
            .profile_theme_json
            .as_deref()
            .and_then(|raw| serde_json::from_str::<ProfileThemeConfig>(raw).ok())
            .and_then(|cfg| sanitize_profile_theme(cfg).ok());
        let name_style = row
            .name_style_json
            .as_deref()
            .and_then(|raw| serde_json::from_str::<NameStyleConfig>(raw).ok())
            .and_then(sanitize_name_style);
        Ok(ResolvedProfileCosmeticsState {
            avatar_decoration,
            nameplate,
            profile_effect,
            profile_theme,
            name_style,
        })
    }

    pub async fn get_profile_cosmetic_paths(
        &self,
        profile_id: &str,
    ) -> Result<(
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    )> {
        let row = sqlx::query_as::<_, ProfileCosmeticRow>(
            "SELECT profile_id, decoration_pack_id, decoration_item_id, custom_decoration_path,
                    nameplate_pack_id, nameplate_item_id, custom_nameplate_path,
                    profile_effect_pack_id, profile_effect_item_id, custom_profile_effect_path,
                    profile_theme_json, name_style_json, animated_avatar_path, animated_banner_path
             FROM profile_cosmetics WHERE profile_id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(match row {
            Some(r) => (
                r.custom_decoration_path,
                r.custom_nameplate_path,
                r.custom_profile_effect_path,
                r.animated_avatar_path,
                r.animated_banner_path,
            ),
            None => (None, None, None, None, None),
        })
    }

    pub async fn get_all_profile_decorations(
        &self,
    ) -> Result<HashMap<String, ResolvedAvatarDecoration>> {
        let states = self.get_all_profile_cosmetics_states().await?;
        Ok(states
            .into_iter()
            .filter_map(|(id, st)| st.avatar_decoration.map(|d| (id, d)))
            .collect())
    }

    pub async fn get_all_profile_cosmetics_states(
        &self,
    ) -> Result<HashMap<String, ResolvedProfileCosmeticsState>> {
        let settings = self.settings().await;
        if !settings.enable_profile_cosmetics {
            return Ok(HashMap::new());
        }

        let rows = sqlx::query_as::<_, ProfileCosmeticRow>(
            "SELECT profile_id, decoration_pack_id, decoration_item_id, custom_decoration_path,
                    nameplate_pack_id, nameplate_item_id, custom_nameplate_path,
                    profile_effect_pack_id, profile_effect_item_id, custom_profile_effect_path,
                    profile_theme_json, name_style_json, animated_avatar_path, animated_banner_path
             FROM profile_cosmetics",
        )
        .fetch_all(&self.pool)
        .await?;

        if rows.is_empty() {
            return Ok(HashMap::new());
        }

        let pack_rows = self.load_pack_rows().await?;
        let mut pack_map: HashMap<String, (PackRow, CosmeticPackManifest)> = HashMap::new();
        for pr in pack_rows {
            if pr.enabled == 0 {
                continue;
            }
            if let Ok(manifest) = serde_json::from_str::<CosmeticPackManifest>(&pr.raw_json) {
                pack_map.insert(pr.id.clone(), (pr, manifest));
            }
        }

        let mut out = HashMap::new();
        for row in rows {
            let avatar_decoration = self
                .resolve_profile_decoration_row(&row, Some(&pack_map))
                .await
                .ok()
                .flatten();
            let nameplate = self
                .resolve_profile_nameplate_row(&row, Some(&pack_map))
                .await
                .ok()
                .flatten();
            let profile_effect = self
                .resolve_profile_effect_row(&row, Some(&pack_map))
                .await
                .ok()
                .flatten();
            let profile_theme = row
                .profile_theme_json
                .as_deref()
                .and_then(|raw| serde_json::from_str::<ProfileThemeConfig>(raw).ok())
                .and_then(|cfg| sanitize_profile_theme(cfg).ok());
            let name_style = row
                .name_style_json
                .as_deref()
                .and_then(|raw| serde_json::from_str::<NameStyleConfig>(raw).ok())
                .and_then(sanitize_name_style);
            if avatar_decoration.is_some()
                || nameplate.is_some()
                || profile_effect.is_some()
                || profile_theme.is_some()
                || name_style.is_some()
            {
                out.insert(
                    row.profile_id,
                    ResolvedProfileCosmeticsState {
                        avatar_decoration,
                        nameplate,
                        profile_effect,
                        profile_theme,
                        name_style,
                    },
                );
            }
        }
        Ok(out)
    }

    /// Serves a cached cosmetic asset by sha256 key.
    /// 100% offline when present on disk; downloads and caches on miss only when cosmetics are enabled.
    pub async fn serve_cached_asset(&self, raw_key: &str) -> Result<(Vec<u8>, &'static str)> {
        let settings = self.settings().await;
        if !settings.enable_profile_cosmetics {
            return Err(anyhow!("Cosméticos de perfil desativados"));
        }

        let key = raw_key.trim().to_ascii_lowercase();
        if !is_valid_sha256(&key) {
            return Err(anyhow!("Chave de asset inválida"));
        }

        let dir = self.assets_dir();
        if let Some((path, mime)) = find_cached_asset_file(&dir, &key) {
            if let Ok(bytes) = tokio::fs::read(&path).await {
                return Ok((bytes, mime));
            }
        }

        let candidates = self.find_remote_urls_for_key(&key).await?;
        if candidates.is_empty() {
            return Err(anyhow!(
                "Asset de decoração não encontrado nos pacotes instalados"
            ));
        }

        self.ensure_asset_cached_from_candidates(&key, &candidates)
            .await
    }

    pub async fn serve_custom_file(
        &self,
        profile_id: &str,
        filename: &str,
    ) -> Result<(Vec<u8>, &'static str)> {
        let settings = self.settings().await;
        if !settings.enable_profile_cosmetics {
            return Err(anyhow!("Cosméticos de perfil desativados"));
        }
        if filename.is_empty()
            || filename.contains('/')
            || filename.contains('\\')
            || filename.contains("..")
            || sanitize_filename(filename) != filename
        {
            return Err(anyhow!("Nome de arquivo inválido"));
        }
        let ext = filename.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
        let mime = match ext.as_str() {
            "png" => "image/png",
            "webp" => "image/webp",
            "gif" => "image/gif",
            "webm" => "video/webm",
            _ => return Err(anyhow!("Formato não suportado")),
        };
        let path = self.custom_dir(profile_id).join(filename);
        if !path.is_file() {
            return Err(anyhow!("Decoração customizada não encontrada"));
        }
        let bytes = tokio::fs::read(&path).await?;
        Ok((bytes, mime))
    }

    pub async fn prune_unreferenced_assets(&self) -> Result<usize> {
        let dir = self.assets_dir();
        if !dir.exists() {
            return Ok(0);
        }

        let rows = self.load_pack_rows().await?;
        let mut referenced = HashSet::new();
        for row in rows {
            if let Ok(manifest) = serde_json::from_str::<CosmeticPackManifest>(&row.raw_json) {
                for item in &manifest.items {
                    if let Some(primary) =
                        resolve_primary_candidates(item, &manifest, &row.source_url).first()
                    {
                        referenced.insert(asset_cache_key(item.sha256.as_deref(), primary));
                    }
                    if let Some(static_primary) =
                        resolve_static_candidates(item, &manifest, &row.source_url).first()
                    {
                        referenced.insert(asset_cache_key(None, static_primary));
                    }
                    if let Some(reduced_primary) =
                        resolve_reduced_motion_candidates(item, &manifest, &row.source_url).first()
                    {
                        referenced.insert(asset_cache_key(None, reduced_primary));
                    }
                    for layer in &item.layers {
                        if let Some(layer_primary) =
                            resolve_layer_candidates(layer, &manifest, &row.source_url).first()
                        {
                            referenced.insert(asset_cache_key(layer.sha256.as_deref(), layer_primary));
                        }
                    }
                }
            }
        }

        let mut removed = 0usize;
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                    continue;
                };
                if !referenced.contains(&stem.to_ascii_lowercase()) && fs::remove_file(&path).is_ok()
                {
                    removed += 1;
                }
            }
        }
        Ok(removed)
    }

    // --- Internal helpers ---

    async fn ensure_profile_exists(&self, profile_id: &str) -> Result<()> {
        let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM profiles WHERE id = ?")
            .bind(profile_id)
            .fetch_one(&self.pool)
            .await?;
        if exists == 0 {
            return Err(anyhow!("Perfil '{}' não encontrado", profile_id));
        }
        Ok(())
    }

    async fn load_pack_rows(&self) -> Result<Vec<PackRow>> {
        let rows = sqlx::query_as::<_, PackRow>(
            "SELECT id, name, source_url, etag, enabled, last_synced_at, raw_json
             FROM cosmetic_packs ORDER BY name ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    async fn resolve_profile_decoration_row(
        &self,
        row: &ProfileCosmeticRow,
        preloaded_packs: Option<&HashMap<String, (PackRow, CosmeticPackManifest)>>,
    ) -> Result<Option<ResolvedAvatarDecoration>> {
        if let Some(custom_file) = row
            .custom_decoration_path
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            let full = self.custom_dir(&row.profile_id).join(custom_file);
            if full.is_file() {
                let animated = custom_file.starts_with("decoration-anim-");
                return Ok(Some(build_custom_decoration(
                    &row.profile_id,
                    custom_file,
                    animated,
                )));
            }
        }

        let (Some(pack_id), Some(item_id)) = (
            row.decoration_pack_id.as_deref(),
            row.decoration_item_id.as_deref(),
        ) else {
            return Ok(None);
        };

        if let Some(map) = preloaded_packs {
            if let Some((pack_row, manifest)) = map.get(pack_id) {
                if let Some(item) = manifest.items.iter().find(|i| i.id == item_id) {
                    return Ok(self
                        .resolve_pack_item_decoration(pack_row, manifest, item)
                        .ok());
                }
            }
            return Ok(None);
        }

        let pack_row = sqlx::query_as::<_, PackRow>(
            "SELECT id, name, source_url, etag, enabled, last_synced_at, raw_json
             FROM cosmetic_packs WHERE id = ? AND enabled = 1",
        )
        .bind(pack_id)
        .fetch_optional(&self.pool)
        .await?;

        let Some(pack_row) = pack_row else {
            return Ok(None);
        };
        let Ok(manifest) = serde_json::from_str::<CosmeticPackManifest>(&pack_row.raw_json) else {
            return Ok(None);
        };
        let Some(item) = manifest.items.iter().find(|i| i.id == item_id) else {
            return Ok(None);
        };
        Ok(self
            .resolve_pack_item_decoration(&pack_row, &manifest, item)
            .ok())
    }

    async fn resolve_profile_nameplate_row(
        &self,
        row: &ProfileCosmeticRow,
        preloaded_packs: Option<&HashMap<String, (PackRow, CosmeticPackManifest)>>,
    ) -> Result<Option<ResolvedNameplate>> {
        if let Some(custom_file) = row
            .custom_nameplate_path
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            let full = self.custom_dir(&row.profile_id).join(custom_file);
            if full.is_file() {
                let animated = custom_file.starts_with("nameplate-anim-");
                let is_video = custom_file.to_ascii_lowercase().ends_with(".webm");
                return Ok(Some(build_custom_nameplate(
                    &row.profile_id,
                    custom_file,
                    animated,
                    is_video,
                )));
            }
        }

        let (Some(pack_id), Some(item_id)) = (
            row.nameplate_pack_id.as_deref(),
            row.nameplate_item_id.as_deref(),
        ) else {
            return Ok(None);
        };

        if let Some(map) = preloaded_packs {
            if let Some((pack_row, manifest)) = map.get(pack_id) {
                if let Some(item) = manifest
                    .items
                    .iter()
                    .find(|i| i.id == item_id && normalize_item_type(&i.item_type) == "nameplate")
                {
                    return Ok(self
                        .resolve_pack_item_nameplate(pack_row, manifest, item)
                        .ok());
                }
            }
            return Ok(None);
        }

        let pack_row = sqlx::query_as::<_, PackRow>(
            "SELECT id, name, source_url, etag, enabled, last_synced_at, raw_json
             FROM cosmetic_packs WHERE id = ? AND enabled = 1",
        )
        .bind(pack_id)
        .fetch_optional(&self.pool)
        .await?;

        let Some(pack_row) = pack_row else {
            return Ok(None);
        };
        let Ok(manifest) = serde_json::from_str::<CosmeticPackManifest>(&pack_row.raw_json) else {
            return Ok(None);
        };
        let Some(item) = manifest
            .items
            .iter()
            .find(|i| i.id == item_id && normalize_item_type(&i.item_type) == "nameplate")
        else {
            return Ok(None);
        };
        Ok(self
            .resolve_pack_item_nameplate(&pack_row, &manifest, item)
            .ok())
    }

    async fn resolve_profile_effect_row(
        &self,
        row: &ProfileCosmeticRow,
        preloaded_packs: Option<&HashMap<String, (PackRow, CosmeticPackManifest)>>,
    ) -> Result<Option<ResolvedProfileEffect>> {
        if let Some(custom_file) = row
            .custom_profile_effect_path
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            let full = self.custom_dir(&row.profile_id).join(custom_file);
            if full.is_file() {
                let animated = custom_file.starts_with("effect-anim-");
                return Ok(Some(build_custom_profile_effect(
                    &row.profile_id,
                    custom_file,
                    animated,
                )));
            }
        }

        let (Some(pack_id), Some(item_id)) = (
            row.profile_effect_pack_id.as_deref(),
            row.profile_effect_item_id.as_deref(),
        ) else {
            return Ok(None);
        };

        if let Some(map) = preloaded_packs {
            if let Some((pack_row, manifest)) = map.get(pack_id) {
                if let Some(item) = manifest
                    .items
                    .iter()
                    .find(|i| i.id == item_id && normalize_item_type(&i.item_type) == "profile_effect")
                {
                    return Ok(self
                        .resolve_pack_item_profile_effect(pack_row, manifest, item)
                        .ok());
                }
            }
            return Ok(None);
        }

        let pack_row = sqlx::query_as::<_, PackRow>(
            "SELECT id, name, source_url, etag, enabled, last_synced_at, raw_json
             FROM cosmetic_packs WHERE id = ? AND enabled = 1",
        )
        .bind(pack_id)
        .fetch_optional(&self.pool)
        .await?;

        let Some(pack_row) = pack_row else {
            return Ok(None);
        };
        let Ok(manifest) = serde_json::from_str::<CosmeticPackManifest>(&pack_row.raw_json) else {
            return Ok(None);
        };
        let Some(item) = manifest
            .items
            .iter()
            .find(|i| i.id == item_id && normalize_item_type(&i.item_type) == "profile_effect")
        else {
            return Ok(None);
        };
        Ok(self
            .resolve_pack_item_profile_effect(&pack_row, &manifest, item)
            .ok())
    }

    fn resolve_pack_item_profile_effect(
        &self,
        pack_row: &PackRow,
        manifest: &CosmeticPackManifest,
        item: &CosmeticPackItem,
    ) -> Result<ResolvedProfileEffect> {
        let layers = resolve_effect_layers(item, manifest, &pack_row.source_url);
        let static_url = resolve_static_candidates(item, manifest, &pack_row.source_url)
            .first()
            .map(|remote_static| {
                let static_key = asset_cache_key(None, remote_static);
                format!("/api/v1/cosmetics/assets/{static_key}")
            });
        let reduced_motion_url =
            resolve_reduced_motion_candidates(item, manifest, &pack_row.source_url)
                .first()
                .map(|remote_red| {
                    let key = asset_cache_key(None, remote_red);
                    format!("/api/v1/cosmetics/assets/{key}")
                });

        if layers.is_empty() && static_url.is_none() && reduced_motion_url.is_none() {
            return Err(anyhow!("Efeito de perfil sem camadas ou URL válida"));
        }

        Ok(ResolvedProfileEffect {
            id: item.id.clone(),
            name: item.name.clone(),
            pack_id: Some(pack_row.id.clone()),
            static_url,
            reduced_motion_url,
            animated: item.animated || !layers.is_empty(),
            layers,
            is_custom: false,
        })
    }

    fn resolve_pack_item_nameplate(
        &self,
        pack_row: &PackRow,
        manifest: &CosmeticPackManifest,
        item: &CosmeticPackItem,
    ) -> Result<ResolvedNameplate> {
        let candidates = resolve_primary_candidates(item, manifest, &pack_row.source_url);
        let remote_url = candidates
            .into_iter()
            .next()
            .ok_or_else(|| anyhow!("URL de nameplate inválida"))?;
        let key = asset_cache_key(item.sha256.as_deref(), &remote_url);
        let static_url = resolve_static_candidates(item, manifest, &pack_row.source_url)
            .first()
            .map(|remote_static| {
                let static_key = asset_cache_key(None, remote_static);
                format!("/api/v1/cosmetics/assets/{static_key}")
            });
        let cached_is_video = find_cached_asset_file(&self.assets_dir(), &key)
            .is_some_and(|(_, mime)| mime == "video/webm");
        let is_video = cached_is_video
            || remote_url
                .split('?')
                .next()
                .unwrap_or(&remote_url)
                .to_ascii_lowercase()
                .ends_with(".webm");

        Ok(ResolvedNameplate {
            id: item.id.clone(),
            name: item.name.clone(),
            pack_id: Some(pack_row.id.clone()),
            url: format!("/api/v1/cosmetics/assets/{key}"),
            static_url,
            palette_color: sanitize_hex_color(item.palette_color.as_deref()),
            animated: item.animated || is_video,
            is_custom: false,
            is_video,
            remote_url: remote_url.starts_with("https://").then_some(remote_url),
        })
    }

    fn resolve_pack_item_decoration(
        &self,
        pack_row: &PackRow,
        manifest: &CosmeticPackManifest,
        item: &CosmeticPackItem,
    ) -> Result<ResolvedAvatarDecoration> {
        let candidates = resolve_primary_candidates(item, manifest, &pack_row.source_url);
        let remote_url = candidates
            .into_iter()
            .next()
            .ok_or_else(|| anyhow!("URL de decoração inválida"))?;
        let key = asset_cache_key(item.sha256.as_deref(), &remote_url);
        let static_url = resolve_static_candidates(item, manifest, &pack_row.source_url)
            .first()
            .map(|remote_static| {
                let static_key = asset_cache_key(None, remote_static);
                format!("/api/v1/cosmetics/assets/{static_key}")
            });

        Ok(ResolvedAvatarDecoration {
            id: item.id.clone(),
            name: item.name.clone(),
            pack_id: Some(pack_row.id.clone()),
            url: format!("/api/v1/cosmetics/assets/{key}"),
            static_url,
            scale: clamp_scale(item.scale),
            animated: item.animated,
            is_custom: false,
            remote_url: remote_url.starts_with("https://").then_some(remote_url),
        })
    }

    async fn find_remote_urls_for_key(&self, key: &str) -> Result<Vec<String>> {
        let rows = self.load_pack_rows().await?;
        for row in rows {
            if row.enabled == 0 {
                continue;
            }
            let Ok(manifest) = serde_json::from_str::<CosmeticPackManifest>(&row.raw_json) else {
                continue;
            };
            for item in &manifest.items {
                let primary_candidates = resolve_primary_candidates(item, &manifest, &row.source_url);
                if let Some(primary) = primary_candidates.first() {
                    if asset_cache_key(item.sha256.as_deref(), primary) == key {
                        return Ok(primary_candidates);
                    }
                }
                let static_candidates = resolve_static_candidates(item, &manifest, &row.source_url);
                if let Some(static_primary) = static_candidates.first() {
                    if asset_cache_key(None, static_primary) == key {
                        return Ok(static_candidates);
                    }
                }
                let reduced_candidates =
                    resolve_reduced_motion_candidates(item, &manifest, &row.source_url);
                if let Some(reduced_primary) = reduced_candidates.first() {
                    if asset_cache_key(None, reduced_primary) == key {
                        return Ok(reduced_candidates);
                    }
                }
                for layer in &item.layers {
                    let layer_candidates =
                        resolve_layer_candidates(layer, &manifest, &row.source_url);
                    if let Some(layer_primary) = layer_candidates.first() {
                        if asset_cache_key(layer.sha256.as_deref(), layer_primary) == key {
                            return Ok(layer_candidates);
                        }
                    }
                }
            }
        }
        Ok(Vec::new())
    }

    async fn ensure_asset_cached_from_candidates(
        &self,
        key: &str,
        candidates: &[String],
    ) -> Result<(Vec<u8>, &'static str)> {
        let dir = self.assets_dir();
        if let Some((path, mime)) = find_cached_asset_file(&dir, key) {
            if let Ok(bytes) = tokio::fs::read(&path).await {
                return Ok((bytes, mime));
            }
        }

        let mut last_err: Option<anyhow::Error> = None;
        for (idx, remote_url) in candidates.iter().enumerate() {
            match self.fetch_and_store_asset(&dir, key, remote_url).await {
                Ok(result) => {
                    if idx > 0 {
                        tracing::info!(
                            key = %key,
                            fallback_url = %remote_url,
                            "Cosmetic asset served via fallback URL after upstream failure"
                        );
                    }
                    return Ok(result);
                }
                Err(err) => {
                    tracing::debug!(
                        key = %key,
                        attempt = idx + 1,
                        url = %remote_url,
                        error = %err,
                        "Cosmetic asset candidate failed"
                    );
                    last_err = Some(err);
                }
            }
        }

        Err(last_err.unwrap_or_else(|| anyhow!("Nenhuma URL válida para baixar asset de decoração")))
    }

    async fn fetch_and_store_asset(
        &self,
        dir: &Path,
        key: &str,
        remote_url: &str,
    ) -> Result<(Vec<u8>, &'static str)> {
        let validated = validate_remote_url(remote_url)?;
        let response = self
            .client
            .get(validated.as_str())
            .send()
            .await
            .with_context(|| format!("Falha ao baixar asset de decoração ({validated})"))?;
        if !response.status().is_success() {
            return Err(anyhow!(
                "Falha ao baixar asset de decoração (HTTP {})",
                response.status().as_u16()
            ));
        }

        let bytes = read_limited_bytes(response, MAX_CUSTOM_PROFILE_EFFECT_BYTES).await?;
        let inspected = inspect_cached_cosmetic_asset(&bytes)?;

        tokio::fs::create_dir_all(dir).await?;
        let final_path = dir.join(format!("{key}.{}", inspected.ext));
        let tmp_path = dir.join(format!(".{key}.{}.tmp", inspected.ext));
        tokio::fs::write(&tmp_path, &bytes).await?;
        tokio::fs::rename(&tmp_path, &final_path).await?;

        Ok((bytes, inspected.mime_type))
    }
}

fn build_custom_decoration(
    profile_id: &str,
    filename: &str,
    animated: bool,
) -> ResolvedAvatarDecoration {
    let safe_profile = sanitize_segment(profile_id);
    let url = format!("/api/v1/cosmetics/custom/{safe_profile}/{filename}");
    ResolvedAvatarDecoration {
        id: format!("custom:{filename}"),
        name: "Personalizada".to_string(),
        pack_id: None,
        url,
        static_url: None,
        scale: DEFAULT_DECORATION_SCALE,
        animated,
        is_custom: true,
        remote_url: None,
    }
}

fn build_custom_nameplate(
    profile_id: &str,
    filename: &str,
    animated: bool,
    is_video: bool,
) -> ResolvedNameplate {
    let safe_profile = sanitize_segment(profile_id);
    let url = format!("/api/v1/cosmetics/custom/{safe_profile}/{filename}");
    ResolvedNameplate {
        id: format!("custom:{filename}"),
        name: "Personalizado".to_string(),
        pack_id: None,
        url,
        static_url: None,
        palette_color: None,
        animated,
        is_custom: true,
        is_video,
        remote_url: None,
    }
}

fn build_custom_profile_effect(
    profile_id: &str,
    filename: &str,
    animated: bool,
) -> ResolvedProfileEffect {
    let safe_profile = sanitize_segment(profile_id);
    let url = format!("/api/v1/cosmetics/custom/{safe_profile}/{filename}");
    ResolvedProfileEffect {
        id: format!("custom:{filename}"),
        name: "Personalizado".to_string(),
        pack_id: None,
        static_url: Some(url.clone()),
        reduced_motion_url: Some(url.clone()),
        layers: vec![ResolvedProfileEffectLayer {
            url,
            z_order: 1,
            start_ms: 0,
            duration_ms: 6000,
            loop_anim: animated,
            loop_delay_ms: 0,
            position: Some("loop".to_string()),
        }],
        animated,
        is_custom: true,
    }
}

fn normalize_item_type(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "nameplate" => "nameplate",
        "profile_effect" | "profile-effect" | "profileeffect" | "effect" => "profile_effect",
        _ => "decoration",
    }
}

pub fn sanitize_hex_color(raw: Option<&str>) -> Option<String> {
    let value = raw?.trim();
    if value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        Some(value.to_ascii_lowercase())
    } else {
        None
    }
}

const ALLOWED_NAME_STYLE_EFFECTS: &[&str] = &[
    "none",
    "solid",
    "gradient",
    "neon",
    "toon",
    "pop",
    "gummy",
    "prism",
    "glow",
    "rainbow",
    "hue-cycle",
    "aurora",
    "shiny",
    "sparkles",
    "glitch",
];

fn detect_font_format(bytes: &[u8]) -> Result<(&'static str, &'static str)> {
    if bytes.len() < 4 {
        return Err(anyhow!("Arquivo de fonte inválido"));
    }
    let magic = &bytes[..4];
    if magic == b"wOF2" {
        Ok(("woff2", "woff2"))
    } else if magic == b"OTTO" {
        Ok(("otf", "opentype"))
    } else if magic == [0x00, 0x01, 0x00, 0x00] || magic == b"true" {
        Ok(("ttf", "truetype"))
    } else {
        Err(anyhow!(
            "Formato de fonte não suportado (envie .ttf, .otf ou .woff2)"
        ))
    }
}

fn builtin_cosmetic_fonts() -> Vec<CosmeticFontInfo> {
    let entries: &[(&str, &str, &str, &str)] = &[
        ("default", "Default", "Poppins", "discord"),
        ("zilla-slab", "Tempo", "Zilla Slab", "discord"),
        ("cherry-bomb-one", "Sakura", "Cherry Bomb One", "discord"),
        ("chicle", "Jellybean", "Chicle", "discord"),
        ("museo-moderno", "Modern", "MuseoModerno", "discord"),
        ("cinzel-decorative", "Medieval", "Cinzel Decorative", "discord"),
        ("pixelify-sans", "8Bit", "Pixelify Sans", "discord"),
        ("unifraktur-maguntia", "Vampyre", "UnifrakturMaguntia", "discord"),
        ("bangers", "Monkey Bars", "Bangers", "discord"),
        ("orbitron", "Mainframe", "Orbitron", "discord"),
        ("metal-mania", "Headbang", "Metal Mania", "discord"),
        ("permanent-marker", "Journal", "Permanent Marker", "discord"),
        ("biorhyme", "BioRhyme", "BioRhyme", "discord"),
        ("love-letter-tw", "Love Letter Tw", "Love Letter Tw", "lain"),
        ("trixie-cyrg-plain", "TrixieCyrG Plain", "TrixieCyrG Plain", "lain"),
        ("narrowband-prime", "Narrowband Prime ICG", "Narrowband Prime ICG", "lain"),
        ("moms-typewriter", "Mom's Typewriter", "Mom's Typewriter", "lain"),
    ];
    entries
        .iter()
        .map(|(id, name, family, category)| CosmeticFontInfo {
            id: (*id).to_string(),
            name: (*name).to_string(),
            family: (*family).to_string(),
            category: (*category).to_string(),
            is_custom: false,
            url: None,
            format: None,
        })
        .collect()
}

pub fn sanitize_name_style(config: NameStyleConfig) -> Option<NameStyleConfig> {
    let effect = config.effect.trim().to_ascii_lowercase();
    if effect.is_empty() || !ALLOWED_NAME_STYLE_EFFECTS.contains(&effect.as_str()) {
        return None;
    }
    let font_raw = config.font.trim();
    let font = if let Some(rest) = font_raw.strip_prefix("custom:") {
        let clean = sanitize_identifier(rest);
        if clean.is_empty() {
            default_name_style_font()
        } else {
            format!("custom:{clean}")
        }
    } else {
        let clean = sanitize_identifier(font_raw);
        if clean.is_empty() {
            default_name_style_font()
        } else {
            clean
        }
    };
    let outline = config.outline.and_then(|o| {
        let color = sanitize_hex_color(Some(o.color.as_str()))?;
        let width = if o.width.is_finite() {
            o.width.clamp(1.0, 4.0)
        } else {
            default_outline_width()
        };
        Some(NameStyleOutlineConfig {
            enabled: o.enabled,
            color,
            width,
        })
    });
    let has_outline = outline.as_ref().is_some_and(|o| o.enabled);
    if effect == "none" && font == "default" && !has_outline {
        return None;
    }
    let colors: Vec<String> = config
        .colors
        .iter()
        .filter_map(|c| sanitize_hex_color(Some(c.as_str())))
        .take(5)
        .collect();
    let glow_intensity = if config.glow_intensity.is_finite() {
        config.glow_intensity.clamp(0.5, 1.5)
    } else {
        default_name_style_glow_intensity()
    };
    let speed = if config.speed.is_finite() && config.speed > 0.0 {
        config.speed.clamp(0.5, 2.0)
    } else {
        default_name_style_speed()
    };
    let preset_id = config.preset_id.and_then(|raw| {
        let clean = sanitize_identifier(&raw);
        if clean.is_empty() {
            None
        } else {
            Some(clean)
        }
    });
    Some(NameStyleConfig {
        effect,
        colors,
        outline,
        font,
        glow_intensity,
        speed,
        preset_id,
    })
}

pub fn validate_and_dedup_manifest(
    manifest: CosmeticPackManifest,
    source_url: &str,
) -> Result<CosmeticPackManifest> {
    let id = sanitize_identifier(&manifest.id);
    if id.is_empty() {
        return Err(anyhow!("pack.json precisa informar um 'id' válido"));
    }
    let name = sanitize_label(&manifest.name, 80);
    if name.is_empty() {
        return Err(anyhow!("pack.json precisa informar um 'name' válido"));
    }
    let version = sanitize_label(&manifest.version, 32);
    let version = if version.is_empty() {
        default_version()
    } else {
        version
    };
    let base_url = match manifest.base_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(validate_remote_url(raw)?.to_string()),
        None => None,
    };
    let fallback_base_url = match manifest
        .fallback_base_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(validate_remote_url(raw)?.to_string()),
        None => None,
    };
    let primary_base = base_url.as_deref().or(fallback_base_url.as_deref());
    let fallback_base = fallback_base_url.as_deref().or(base_url.as_deref());

    let mut seen_ids = HashSet::new();
    let mut seen_sha = HashSet::new();
    let mut deduped = Vec::with_capacity(manifest.items.len().min(MAX_PACK_ITEMS));

    for item in manifest.items.into_iter().take(MAX_PACK_ITEMS) {
        let item_type = normalize_item_type(&item.item_type);
        let item_id = sanitize_identifier(&item.id);
        if item_id.is_empty() || !seen_ids.insert(format!("{item_type}:{item_id}")) {
            continue;
        }
        let item_sha = item
            .sha256
            .as_deref()
            .map(str::trim)
            .filter(|s| is_valid_sha256(s))
            .map(|s| s.to_ascii_lowercase());
        if let Some(ref sha) = item_sha {
            if !seen_sha.insert(format!("{item_type}:{sha}")) {
                continue;
            }
        }
        let primary_ok = !item.url.trim().is_empty()
            && resolve_item_url(&item.url, primary_base, source_url).is_ok();
        let fallback_url = item
            .fallback_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .filter(|s| resolve_item_url(s, fallback_base, source_url).is_ok())
            .map(ToOwned::to_owned);
        let static_url = item
            .static_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .filter(|s| resolve_item_url(s, primary_base, source_url).is_ok())
            .map(ToOwned::to_owned);
        let fallback_static_url = item
            .fallback_static_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .filter(|s| resolve_item_url(s, fallback_base, source_url).is_ok())
            .map(ToOwned::to_owned);
        let reduced_motion_url = item
            .reduced_motion_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .filter(|s| resolve_item_url(s, primary_base, source_url).is_ok())
            .map(ToOwned::to_owned);
        let fallback_reduced_motion_url = item
            .fallback_reduced_motion_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .filter(|s| resolve_item_url(s, fallback_base, source_url).is_ok())
            .map(ToOwned::to_owned);

        let mut layers = Vec::new();
        if item_type == "profile_effect" {
            for layer in item.layers.into_iter().take(MAX_EFFECT_LAYERS) {
                let layer_url_ok = resolve_item_url(&layer.url, primary_base, source_url).is_ok();
                let layer_fallback = layer
                    .fallback_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .filter(|s| resolve_item_url(s, fallback_base, source_url).is_ok())
                    .map(ToOwned::to_owned);
                if !layer_url_ok && layer_fallback.is_none() {
                    continue;
                }
                let layer_sha = layer
                    .sha256
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| is_valid_sha256(s))
                    .map(|s| s.to_ascii_lowercase());
                let pos = layer
                    .position
                    .as_deref()
                    .map(|s| sanitize_label(s, 24))
                    .filter(|s| !s.is_empty());
                layers.push(CosmeticEffectLayer {
                    url: layer.url.trim().to_string(),
                    fallback_url: layer_fallback,
                    z_order: layer.z_order.clamp(-50, 500),
                    start_ms: layer.start_ms.min(60_000),
                    duration_ms: if layer.duration_ms == 0 {
                        default_layer_duration_ms()
                    } else {
                        layer.duration_ms.clamp(100, 120_000)
                    },
                    loop_anim: layer.loop_anim,
                    loop_delay_ms: layer.loop_delay_ms.min(60_000),
                    position: pos,
                    sha256: layer_sha,
                });
            }
            if layers.is_empty() && static_url.is_none() && reduced_motion_url.is_none() && !primary_ok {
                continue;
            }
        } else if !primary_ok && fallback_url.is_none() {
            continue;
        }

        let item_name = sanitize_label(&item.name, 80);
        let category = sanitize_label(&item.category, 40);
        let source = sanitize_label(&item.source, 40);

        deduped.push(CosmeticPackItem {
            id: item_id,
            item_type: item_type.to_string(),
            name: if item_name.is_empty() {
                match item_type {
                    "nameplate" => "Nameplate".to_string(),
                    "profile_effect" => "Profile Effect".to_string(),
                    _ => "Decoration".to_string(),
                }
            } else {
                item_name
            },
            category: if category.is_empty() {
                default_category()
            } else {
                category
            },
            source,
            animated: item.animated,
            url: item.url.trim().to_string(),
            fallback_url,
            static_url,
            fallback_static_url,
            reduced_motion_url,
            fallback_reduced_motion_url,
            layers,
            scale: clamp_scale(item.scale),
            palette_color: sanitize_hex_color(item.palette_color.as_deref()),
            sha256: item_sha,
        });
    }

    let credits: Vec<CosmeticPackCredit> = manifest
        .credits
        .into_iter()
        .take(32)
        .filter_map(|c| {
            let cname = sanitize_label(&c.name, 100);
            if cname.is_empty() {
                return None;
            }
            let curl = c
                .url
                .as_deref()
                .map(str::trim)
                .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
                .and_then(|s| validate_remote_url(s).ok())
                .map(|u| u.to_string());
            let cnote = c
                .note
                .as_deref()
                .map(|s| sanitize_label(s, 200))
                .filter(|s| !s.is_empty());
            Some(CosmeticPackCredit {
                name: cname,
                url: curl,
                note: cnote,
            })
        })
        .collect();

    Ok(CosmeticPackManifest {
        id,
        name,
        version,
        base_url,
        fallback_base_url,
        credits,
        items: deduped,
    })
}

pub fn resolve_primary_candidates(
    item: &CosmeticPackItem,
    manifest: &CosmeticPackManifest,
    source_url: &str,
) -> Vec<String> {
    let mut urls = Vec::with_capacity(2);
    let primary_base = manifest
        .base_url
        .as_deref()
        .or(manifest.fallback_base_url.as_deref());
    let fallback_base = manifest
        .fallback_base_url
        .as_deref()
        .or(manifest.base_url.as_deref());
    if let Ok(primary) = resolve_item_url(&item.url, primary_base, source_url) {
        urls.push(primary);
    }
    if let Some(raw_fallback) = item.fallback_url.as_deref() {
        if let Ok(fallback) = resolve_item_url(raw_fallback, fallback_base, source_url) {
            if !urls.iter().any(|existing| existing == &fallback) {
                urls.push(fallback);
            }
        }
    }
    urls
}

pub fn resolve_static_candidates(
    item: &CosmeticPackItem,
    manifest: &CosmeticPackManifest,
    source_url: &str,
) -> Vec<String> {
    let mut urls = Vec::with_capacity(2);
    let primary_base = manifest
        .base_url
        .as_deref()
        .or(manifest.fallback_base_url.as_deref());
    let fallback_base = manifest
        .fallback_base_url
        .as_deref()
        .or(manifest.base_url.as_deref());
    if let Some(raw_static) = item.static_url.as_deref() {
        if let Ok(primary) = resolve_item_url(raw_static, primary_base, source_url) {
            urls.push(primary);
        }
    }
    if let Some(raw_fallback) = item.fallback_static_url.as_deref() {
        if let Ok(fallback) = resolve_item_url(raw_fallback, fallback_base, source_url) {
            if !urls.iter().any(|existing| existing == &fallback) {
                urls.push(fallback);
            }
        }
    }
    urls
}

pub fn resolve_reduced_motion_candidates(
    item: &CosmeticPackItem,
    manifest: &CosmeticPackManifest,
    source_url: &str,
) -> Vec<String> {
    let mut urls = Vec::with_capacity(2);
    let primary_base = manifest
        .base_url
        .as_deref()
        .or(manifest.fallback_base_url.as_deref());
    let fallback_base = manifest
        .fallback_base_url
        .as_deref()
        .or(manifest.base_url.as_deref());
    if let Some(raw_red) = item.reduced_motion_url.as_deref() {
        if let Ok(primary) = resolve_item_url(raw_red, primary_base, source_url) {
            urls.push(primary);
        }
    }
    if let Some(raw_fallback) = item.fallback_reduced_motion_url.as_deref() {
        if let Ok(fallback) = resolve_item_url(raw_fallback, fallback_base, source_url) {
            if !urls.iter().any(|existing| existing == &fallback) {
                urls.push(fallback);
            }
        }
    }
    urls
}

pub fn resolve_layer_candidates(
    layer: &CosmeticEffectLayer,
    manifest: &CosmeticPackManifest,
    source_url: &str,
) -> Vec<String> {
    let mut urls = Vec::with_capacity(2);
    let primary_base = manifest
        .base_url
        .as_deref()
        .or(manifest.fallback_base_url.as_deref());
    let fallback_base = manifest
        .fallback_base_url
        .as_deref()
        .or(manifest.base_url.as_deref());
    if let Ok(primary) = resolve_item_url(&layer.url, primary_base, source_url) {
        urls.push(primary);
    }
    if let Some(raw_fallback) = layer.fallback_url.as_deref() {
        if let Ok(fallback) = resolve_item_url(raw_fallback, fallback_base, source_url) {
            if !urls.iter().any(|existing| existing == &fallback) {
                urls.push(fallback);
            }
        }
    }
    urls
}

fn resolve_effect_layers(
    item: &CosmeticPackItem,
    manifest: &CosmeticPackManifest,
    source_url: &str,
) -> Vec<ResolvedProfileEffectLayer> {
    let mut out = Vec::with_capacity(item.layers.len());
    for layer in &item.layers {
        let candidates = resolve_layer_candidates(layer, manifest, source_url);
        let Some(primary) = candidates.first() else {
            continue;
        };
        let key = asset_cache_key(layer.sha256.as_deref(), primary);
        out.push(ResolvedProfileEffectLayer {
            url: format!("/api/v1/cosmetics/assets/{key}"),
            z_order: layer.z_order,
            start_ms: layer.start_ms,
            duration_ms: layer.duration_ms,
            loop_anim: layer.loop_anim,
            loop_delay_ms: layer.loop_delay_ms,
            position: layer.position.clone(),
        });
    }
    out.sort_by_key(|l| (l.z_order, l.start_ms));
    out
}

fn plugin_pack_id(plugin_id: &str) -> Result<String> {
    let clean = sanitize_identifier(plugin_id);
    if clean.is_empty() {
        return Err(anyhow!("plugin_id inválido"));
    }
    Ok(format!("plugin-{clean}"))
}

fn resolve_safe_plugin_manifest_path(plugin_dir: &Path, manifest_file: &str) -> Result<PathBuf> {
    let trimmed = manifest_file.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || trimmed.contains("..")
        || trimmed.contains(':')
    {
        return Err(anyhow!("Caminho de manifest inválido no plugin"));
    }
    let root = fs::canonicalize(plugin_dir).context("Pasta do plugin inválida")?;
    let joined = root.join(trimmed);
    let canonical = fs::canonicalize(&joined)
        .with_context(|| format!("Arquivo '{}' não encontrado na pasta do plugin", trimmed))?;
    if !canonical.starts_with(&root) {
        return Err(anyhow!("Caminho do manifest escapa da pasta do plugin"));
    }
    Ok(canonical)
}

/// Resolves an absolute URL or a relative path against `base_url` (or the `pack.json` parent URL).
pub fn resolve_item_url(raw: &str, base_url: Option<&str>, source_url: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 1024 || trimmed.chars().any(|c| c.is_control()) {
        return Err(anyhow!("URL de item inválida"));
    }

    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Ok(validate_remote_url(trimmed)?.to_string());
    }

    if trimmed.contains("://")
        || trimmed.starts_with("javascript:")
        || trimmed.starts_with("data:")
        || trimmed.starts_with("//")
    {
        return Err(anyhow!("Esquema de URL não permitido"));
    }

    let base_raw = match base_url.map(str::trim).filter(|s| !s.is_empty()) {
        Some(b) => {
            if b.ends_with('/') {
                b.to_string()
            } else {
                format!("{b}/")
            }
        }
        None => source_url.trim().to_string(),
    };

    let base = Url::parse(&base_raw).context("Base URL inválida")?;
    let joined = base
        .join(trimmed.trim_start_matches('/'))
        .context("Falha ao resolver caminho relativo do item")?;
    Ok(validate_remote_url(joined.as_str())?.to_string())
}

pub fn validate_remote_url(raw: &str) -> Result<Url> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 1024 {
        return Err(anyhow!("URL inválida"));
    }
    let parsed = Url::parse(trimmed).context("URL malformada")?;
    match parsed.scheme() {
        "https" => {}
        "http" => {
            // Allow plain http for local dev / LAN / tests; reject non-http(s).
        }
        _ => return Err(anyhow!("Apenas URLs http:// ou https:// são permitidas")),
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| anyhow!("URL sem host"))?
        .to_ascii_lowercase();

    #[cfg(not(test))]
    {
        let allow_loopback = cfg!(debug_assertions)
            || std::env::var("WALUNA_ALLOW_LOCAL_COSMETIC_PACKS")
                .is_ok_and(|v| v == "1" || v.eq_ignore_ascii_case("true"));
        let is_loopback = host == "localhost"
            || host
                .parse::<std::net::IpAddr>()
                .is_ok_and(|ip| ip.is_loopback());

        if host == "metadata.google.internal"
            || host.ends_with(".local")
            || (!allow_loopback && is_loopback)
            || (!is_loopback
                && host
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(is_forbidden_image_ip))
        {
            return Err(anyhow!("Host de destino não permitido por segurança"));
        }
    }
    #[cfg(test)]
    let _ = (&host, is_forbidden_image_ip);

    Ok(parsed)
}

pub fn asset_cache_key(sha256: Option<&str>, resolved_url: &str) -> String {
    if let Some(sha) = sha256.map(str::trim).filter(|s| is_valid_sha256(s)) {
        return sha.to_ascii_lowercase();
    }
    sha256_hex(resolved_url.as_bytes())
}

fn find_cached_asset_file(dir: &Path, key: &str) -> Option<(PathBuf, &'static str)> {
    for (ext, mime) in [
        ("webp", "image/webp"),
        ("png", "image/png"),
        ("gif", "image/gif"),
        ("webm", "video/webm"),
    ] {
        let candidate = dir.join(format!("{key}.{ext}"));
        if candidate.is_file() {
            return Some((candidate, mime));
        }
    }
    None
}

async fn read_limited_bytes(response: reqwest::Response, max_bytes: usize) -> Result<Vec<u8>> {
    if let Some(len) = response.content_length() {
        if len as usize > max_bytes {
            return Err(anyhow!("Resposta excede limite de {} bytes", max_bytes));
        }
    }
    let bytes = response.bytes().await?;
    if bytes.len() > max_bytes {
        return Err(anyhow!("Resposta excede limite de {} bytes", max_bytes));
    }
    Ok(bytes.to_vec())
}

fn is_valid_sha256(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit())
}

fn clamp_scale(scale: f32) -> f32 {
    if !scale.is_finite() || scale <= 0.0 {
        DEFAULT_DECORATION_SCALE
    } else {
        scale.clamp(1.0, 1.5)
    }
}

fn sanitize_identifier(raw: &str) -> String {
    raw.trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .take(80)
        .collect()
}

fn sanitize_label(raw: &str, max_chars: usize) -> String {
    raw.trim()
        .chars()
        .filter(|c| !c.is_control() && *c != '<' && *c != '>')
        .take(max_chars)
        .collect::<String>()
        .trim()
        .to_string()
}

fn sanitize_segment(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    if cleaned.is_empty() {
        "default".to_string()
    } else {
        cleaned
    }
}

fn sanitize_filename(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .take(128)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::handlers::settings::set_cosmetics_settings_for_test;
    use crate::db;

    struct TestTempDir(PathBuf);
    impl TestTempDir {
        fn new(tag: &str) -> Self {
            let n: u64 = rand::random();
            let dir = std::env::temp_dir().join(format!("waluna_cosmetics_test_{tag}_{n:016x}"));
            fs::create_dir_all(&dir).expect("create test tempdir");
            Self(dir)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for TestTempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    async fn setup_test_manager() -> (CosmeticsManager, TestTempDir) {
        let temp = TestTempDir::new("mgr");
        let db_path = temp.path().join("test.db");
        let pool = db::init_pool(&db_path).await.expect("init db");
        let now = Utc::now().timestamp_millis();
        sqlx::query("INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('default', 'Default', ?, ?)")
            .bind(now)
            .bind(now)
            .execute(&pool)
            .await
            .expect("seed default profile");
        let mgr = CosmeticsManager::new(
            pool,
            temp.path().join("cache"),
            temp.path().join("data"),
        );
        (mgr, temp)
    }

    fn sample_apng() -> Vec<u8> {
        let mut buf = b"\x89PNG\r\n\x1a\n".to_vec();
        let chunk = |t: &[u8; 4], d: &[u8]| {
            let mut c = Vec::new();
            c.extend_from_slice(&(d.len() as u32).to_be_bytes());
            c.extend_from_slice(t);
            c.extend_from_slice(d);
            c.extend_from_slice(&0u32.to_be_bytes());
            c
        };
        buf.extend(chunk(b"IHDR", &[0u8; 13]));
        let mut actl = Vec::new();
        actl.extend_from_slice(&3u32.to_be_bytes());
        actl.extend_from_slice(&0u32.to_be_bytes());
        buf.extend(chunk(b"acTL", &actl));
        buf.extend(chunk(b"IDAT", &[1, 2, 3]));
        buf.extend(chunk(b"IEND", &[]));
        buf
    }

    #[test]
    fn resolves_relative_and_absolute_pack_urls() {
        let rel_with_base = resolve_item_url(
            "assets/star.webp",
            Some("https://cdn.example.com/cosmetics"),
            "https://other.example.com/pack.json",
        )
        .unwrap();
        assert_eq!(
            rel_with_base,
            "https://cdn.example.com/cosmetics/assets/star.webp"
        );

        let rel_parent = resolve_item_url(
            "assets/halo.png",
            None,
            "https://cdn.example.com/packs/main/pack.json",
        )
        .unwrap();
        assert_eq!(
            rel_parent,
            "https://cdn.example.com/packs/main/assets/halo.png"
        );

        let abs = resolve_item_url(
            "https://assets.example.org/a.webp",
            Some("https://cdn.example.com/cosmetics"),
            "https://cdn.example.com/pack.json",
        )
        .unwrap();
        assert_eq!(abs, "https://assets.example.org/a.webp");

        assert!(resolve_item_url("javascript:alert(1)", None, "https://cdn.example.com/p.json").is_err());
        assert!(resolve_item_url("file:///etc/passwd", None, "https://cdn.example.com/p.json").is_err());
    }

    #[tokio::test]
    async fn master_kill_switch_hides_packs_and_decorations_non_destructively() {
        let (mgr, _tmp) = setup_test_manager().await;
        let sha = sha256_hex(b"sample-item");
        let manifest = CosmeticPackManifest {
            id: "waluna-test".to_string(),
            name: "Waluna Test".to_string(),
            version: "1.0.0".to_string(),
            base_url: Some("https://cdn.example.com/cosmetics".to_string()),
            fallback_base_url: None,
            credits: Vec::new(),
            items: vec![
                CosmeticPackItem {
                    id: "halo".to_string(),
                    item_type: "decoration".to_string(),
                    name: "Star Halo".to_string(),
                    category: "anime".to_string(),
                    source: "custom".to_string(),
                    animated: true,
                    url: "assets/halo.webp".to_string(),
                    fallback_url: None,
                    static_url: Some("assets/halo-static.png".to_string()),
                    fallback_static_url: None,
                    reduced_motion_url: None,
                    fallback_reduced_motion_url: None,
                    layers: Vec::new(),
                    scale: 1.2,
                    palette_color: None,
                    sha256: Some(sha.clone()),
                },
                // Duplicate by sha256 must be deduplicated
                CosmeticPackItem {
                    id: "halo-dupe".to_string(),
                    item_type: "decoration".to_string(),
                    name: "Duplicate Halo".to_string(),
                    category: "anime".to_string(),
                    source: "decor".to_string(),
                    animated: true,
                    url: "assets/halo2.webp".to_string(),
                    fallback_url: None,
                    static_url: None,
                    fallback_static_url: None,
                    reduced_motion_url: None,
                    fallback_reduced_motion_url: None,
                    layers: Vec::new(),
                    scale: 1.2,
                    palette_color: None,
                    sha256: Some(sha.clone()),
                },
            ],
        };

        let summary = mgr
            .import_pack_manifest("https://cdn.example.com/cosmetics/pack.json", manifest, Some("\"v1\"".into()))
            .await
            .expect("import pack");
        assert_eq!(summary.item_count, 1);

        // Upload custom animated APNG decoration
        let uploaded = mgr
            .upload_custom_decoration("default", &sample_apng())
            .await
            .expect("upload custom apng");
        assert!(uploaded.animated);
        assert!(uploaded.is_custom);
        assert_eq!(uploaded.scale, 1.2);

        // Enabled by default: visible
        assert!(mgr.get_profile_decoration("default").await.unwrap().is_some());
        let listed = mgr.list_packs(false, None).await.unwrap();
        assert!(listed.enabled);
        assert_eq!(listed.packs.len(), 1);
        assert_eq!(listed.items.len(), 1);

        // Disable master switch: zero packs/items, zero decoration, asset serving blocked
        set_cosmetics_settings_for_test(&mgr.pool, false, false).await;
        let disabled_list = mgr.list_packs(false, None).await.unwrap();
        assert!(!disabled_list.enabled);
        assert!(disabled_list.packs.is_empty());
        assert!(disabled_list.items.is_empty());
        assert!(mgr.get_profile_decoration("default").await.unwrap().is_none());
        assert!(mgr.serve_cached_asset(&sha).await.is_err());

        // Settings UI can still read pack metadata with include_disabled=true
        let settings_view = mgr.list_packs(true, None).await.unwrap();
        assert!(!settings_view.enabled);
        assert_eq!(settings_view.packs.len(), 1);

        // Re-enable master switch: non-destructively restored immediately!
        set_cosmetics_settings_for_test(&mgr.pool, true, true).await;
        let restored_dec = mgr.get_profile_decoration("default").await.unwrap();
        assert!(restored_dec.is_some());
        assert_eq!(restored_dec.unwrap().url, uploaded.url);
    }

    #[tokio::test]
    async fn delete_pack_prunes_unreferenced_cached_assets() {
        let (mgr, _tmp) = setup_test_manager().await;
        let sha = sha256_hex(b"cached-bytes");
        let manifest = CosmeticPackManifest {
            id: "pack-prune".to_string(),
            name: "Prune Pack".to_string(),
            version: "1.0.0".to_string(),
            base_url: Some("https://cdn.example.com/p".to_string()),
            fallback_base_url: None,
            credits: Vec::new(),
            items: vec![CosmeticPackItem {
                id: "item-1".to_string(),
                item_type: "decoration".to_string(),
                name: "Item 1".to_string(),
                category: "anime".to_string(),
                source: "custom".to_string(),
                animated: false,
                url: "a.png".to_string(),
                fallback_url: None,
                static_url: None,
                fallback_static_url: None,
                reduced_motion_url: None,
                fallback_reduced_motion_url: None,
                layers: Vec::new(),
                scale: 1.2,
                palette_color: None,
                sha256: Some(sha.clone()),
            }],
        };
        mgr.import_pack_manifest("https://cdn.example.com/p/pack.json", manifest, None)
            .await
            .unwrap();

        // Simulate cached file on disk
        let assets_dir = mgr.assets_dir();
        fs::create_dir_all(&assets_dir).unwrap();
        let cached_file = assets_dir.join(format!("{sha}.png"));
        fs::write(&cached_file, sample_apng()).unwrap();
        assert!(cached_file.is_file());

        // Serves 100% offline from disk without hitting network!
        let (served, mime) = mgr.serve_cached_asset(&sha).await.expect("offline hit");
        assert_eq!(mime, "image/png");
        assert!(!served.is_empty());

        // Delete pack -> file is pruned!
        let (deleted, pruned) = mgr.delete_pack("pack-prune").await.unwrap();
        assert!(deleted);
        assert_eq!(pruned, 1);
        assert!(!cached_file.exists());
    }

    #[tokio::test]
    async fn plugin_manifest_registers_with_upstream_primary_and_git_fallback() {
        let (mgr, tmp) = setup_test_manager().await;
        let plugin_dir = tmp.path().join("plugin_avatar_decorations");
        fs::create_dir_all(&plugin_dir).unwrap();

        let sha = sha256_hex(b"upstream-item");
        let pack_json = serde_json::json!({
            "id": "waluna-cosmetics",
            "name": "Avatar Decorations",
            "version": "1.0.0",
            "fallbackBaseUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/cosmetics",
            "items": [
                {
                    "id": "cat-ears-123456",
                    "name": "Cat Ears",
                    "category": "anime",
                    "source": "wickstudio",
                    "animated": true,
                    "url": "https://cdn.discordapp.com/avatar-decoration-presets/a_deadbeef.png?size=288&passthrough=true",
                    "fallbackUrl": "assets/cat-ears-123456.webp",
                    "staticUrl": "assets/cat-ears-123456-static.png",
                    "scale": 1.2,
                    "sha256": sha
                }
            ]
        });
        fs::write(
            plugin_dir.join("pack.json"),
            serde_json::to_vec_pretty(&pack_json).unwrap(),
        )
        .unwrap();

        // Rejects path traversal attempts
        assert!(mgr
            .register_plugin_manifest_file("avatar_decorations", &plugin_dir, "../test.db")
            .await
            .is_err());

        // Registers cleanly from plugin folder
        let count = mgr
            .register_plugin_manifest_file("avatar_decorations", &plugin_dir, "pack.json")
            .await
            .expect("register plugin manifest");
        assert_eq!(count, 1);

        // Candidate URLs put upstream first, Git /assets fallback second
        let urls = mgr.find_remote_urls_for_key(&sha).await.unwrap();
        assert_eq!(urls.len(), 2);
        assert!(urls[0].starts_with("https://cdn.discordapp.com/avatar-decoration-presets/"));
        assert_eq!(
            urls[1],
            "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/cosmetics/assets/cat-ears-123456.webp"
        );

        // Unregister removes pack cleanly
        mgr.unregister_plugin_pack("avatar_decorations").await;
        let after = mgr.list_packs(true, None).await.unwrap();
        assert!(after.packs.is_empty());
    }

    #[tokio::test]
    async fn nameplates_and_name_style_persist_and_respect_kill_switch() {
        let (mgr, _tmp) = setup_test_manager().await;
        let np_sha = sha256_hex(b"cherry-nameplate");
        let manifest = CosmeticPackManifest {
            id: "suite-pack".to_string(),
            name: "Suite Pack".to_string(),
            version: "1.0.0".to_string(),
            base_url: Some("https://cdn.example.com/cosmetics".to_string()),
            fallback_base_url: None,
            credits: Vec::new(),
            items: vec![CosmeticPackItem {
                id: "cherry-blossoms".to_string(),
                item_type: "nameplate".to_string(),
                name: "Cherry Blossoms".to_string(),
                category: "nature".to_string(),
                source: "juleszytb".to_string(),
                animated: true,
                url: "assets/nameplates/cherry.webm".to_string(),
                fallback_url: None,
                static_url: Some("assets/nameplates/cherry-static.png".to_string()),
                fallback_static_url: None,
                reduced_motion_url: None,
                fallback_reduced_motion_url: None,
                layers: Vec::new(),
                scale: 1.2,
                palette_color: Some("#f472b6".to_string()),
                sha256: Some(np_sha),
            }],
        };
        mgr.import_pack_manifest("https://cdn.example.com/cosmetics/pack.json", manifest, None)
            .await
            .unwrap();

        let only_np = mgr.list_packs(false, Some("nameplate")).await.unwrap();
        assert_eq!(only_np.items.len(), 1);
        assert_eq!(only_np.items[0].item_type, "nameplate");
        assert_eq!(only_np.items[0].palette_color.as_deref(), Some("#f472b6"));

        let only_dec = mgr.list_packs(false, Some("decoration")).await.unwrap();
        assert!(only_dec.items.is_empty());

        // Custom WebM nameplate upload
        let mut webm = vec![0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84];
        webm.extend_from_slice(b"webm");
        webm.extend_from_slice(&[0x42, 0x87, 0x81, 0x04]);
        let uploaded_np = mgr
            .upload_custom_nameplate("default", &webm)
            .await
            .expect("upload custom webm nameplate");
        assert!(uploaded_np.is_video);
        assert!(uploaded_np.animated);

        // Save Name Style backend payload
        let saved_style = mgr
            .set_profile_name_style(
                "default",
                Some(NameStyleConfig {
                    effect: "neon".to_string(),
                    colors: vec!["#ff6ec7".to_string(), "#a855f7".to_string()],
                    outline: None,
                    font: "default".to_string(),
                    glow_intensity: 1.0,
                    speed: 1.2,
                    preset_id: None,
                }),
            )
            .await
            .unwrap()
            .expect("saved name style");
        assert_eq!(saved_style.effect, "neon");
        assert_eq!(saved_style.colors.len(), 2);

        let state_on = mgr.get_profile_cosmetics_state("default").await.unwrap();
        assert!(state_on.nameplate.is_some());
        assert_eq!(state_on.name_style, Some(saved_style.clone()));

        // Master kill-switch OFF: strips both nameplate and nameStyle non-destructively
        set_cosmetics_settings_for_test(&mgr.pool, false, false).await;
        let state_off = mgr.get_profile_cosmetics_state("default").await.unwrap();
        assert!(state_off.nameplate.is_none());
        assert!(state_off.name_style.is_none());

        // Re-enable: immediately restored
        set_cosmetics_settings_for_test(&mgr.pool, true, false).await;
        let state_restored = mgr.get_profile_cosmetics_state("default").await.unwrap();
        assert!(state_restored.nameplate.is_some());
        assert_eq!(state_restored.name_style, Some(saved_style));
    }

    #[tokio::test]
    async fn profile_effects_layers_cache_offline_and_respect_kill_switch() {
        let (mgr, _tmp) = setup_test_manager().await;
        let l0_sha = sha256_hex(b"sakura-layer-0");
        let l1_sha = sha256_hex(b"sakura-layer-1");
        let eff_sha = sha256_hex(b"sakura-effect-bundle");
        let manifest = CosmeticPackManifest {
            id: "effects-pack".to_string(),
            name: "Waluna Effects".to_string(),
            version: "1.0.0".to_string(),
            base_url: Some("https://cdn.example.com/cosmetics".to_string()),
            fallback_base_url: None,
            credits: vec![CosmeticPackCredit {
                name: "3limssmile — Discord-Profile-Editor".to_string(),
                url: Some("https://github.com/3limssmile/Discord-Profile-Editor".to_string()),
                note: Some("Catalog reference".to_string()),
            }],
            items: vec![CosmeticPackItem {
                id: "sakura-petals-9a21f4".to_string(),
                item_type: "profile_effect".to_string(),
                name: "Sakura Petals".to_string(),
                category: "anime".to_string(),
                source: "3limssmile".to_string(),
                animated: true,
                url: String::new(),
                fallback_url: None,
                static_url: Some("assets/profile_effects/sakura-petals-9a21f4/static.png".to_string()),
                fallback_static_url: None,
                reduced_motion_url: Some(
                    "assets/profile_effects/sakura-petals-9a21f4/reduced.png".to_string(),
                ),
                fallback_reduced_motion_url: None,
                layers: vec![
                    CosmeticEffectLayer {
                        url: "assets/profile_effects/sakura-petals-9a21f4/layer_0.webp".to_string(),
                        fallback_url: None,
                        z_order: 1,
                        start_ms: 0,
                        duration_ms: 2800,
                        loop_anim: false,
                        loop_delay_ms: 0,
                        position: Some("intro".to_string()),
                        sha256: Some(l0_sha.clone()),
                    },
                    CosmeticEffectLayer {
                        url: "assets/profile_effects/sakura-petals-9a21f4/layer_1.webp".to_string(),
                        fallback_url: None,
                        z_order: 2,
                        start_ms: 2400,
                        duration_ms: 4000,
                        loop_anim: true,
                        loop_delay_ms: 0,
                        position: Some("loop".to_string()),
                        sha256: Some(l1_sha.clone()),
                    },
                ],
                scale: 1.0,
                palette_color: None,
                sha256: Some(eff_sha),
            }],
        };

        let summary = mgr
            .import_pack_manifest("https://cdn.example.com/cosmetics/pack.json", manifest, None)
            .await
            .expect("import profile_effect pack");
        assert_eq!(summary.item_count, 1);
        assert_eq!(summary.credits.len(), 1);
        assert_eq!(
            summary.credits[0].url.as_deref(),
            Some("https://github.com/3limssmile/Discord-Profile-Editor")
        );

        let only_effects = mgr.list_packs(false, Some("profile_effect")).await.unwrap();
        assert_eq!(only_effects.items.len(), 1);
        assert_eq!(only_effects.items[0].item_type, "profile_effect");
        assert_eq!(only_effects.items[0].layers.len(), 2);
        assert!(only_effects.items[0].static_url.is_some());
        assert!(only_effects.items[0].reduced_motion_url.is_some());

        // Pre-populate cached layer files on disk -> 100% offline serving works!
        let assets_dir = mgr.assets_dir();
        fs::create_dir_all(&assets_dir).unwrap();
        fs::write(assets_dir.join(format!("{l0_sha}.png")), sample_apng()).unwrap();
        fs::write(assets_dir.join(format!("{l1_sha}.png")), sample_apng()).unwrap();

        let (b0, m0) = mgr.serve_cached_asset(&l0_sha).await.expect("offline l0");
        assert_eq!(m0, "image/png");
        assert!(!b0.is_empty());

        // Remote URL lookup finds both layer keys
        let l0_urls = mgr.find_remote_urls_for_key(&l0_sha).await.unwrap();
        assert_eq!(
            l0_urls,
            vec!["https://cdn.example.com/cosmetics/assets/profile_effects/sakura-petals-9a21f4/layer_0.webp"]
        );

        // Equip custom APNG single-layer profile effect
        let custom = mgr
            .upload_custom_profile_effect("default", &sample_apng())
            .await
            .expect("upload custom profile effect");
        assert!(custom.animated);
        assert!(custom.is_custom);
        assert_eq!(custom.layers.len(), 1);

        // Master kill-switch OFF: hides profile effect non-destructively
        set_cosmetics_settings_for_test(&mgr.pool, false, false).await;
        assert!(mgr.get_profile_cosmetics_state("default").await.unwrap().profile_effect.is_none());

        // Re-enable: immediately restored
        set_cosmetics_settings_for_test(&mgr.pool, true, false).await;
        let restored = mgr
            .get_profile_cosmetics_state("default")
            .await
            .unwrap()
            .profile_effect;
        assert!(restored.is_some());
        assert_eq!(restored.unwrap().id, custom.id);

        // Delete pack prunes both layer files from disk
        let (deleted, pruned) = mgr.delete_pack("effects-pack").await.unwrap();
        assert!(deleted);
        assert_eq!(pruned, 2);
    }

    #[tokio::test]
    async fn profile_theme_validates_hex_clamps_intensity_and_respects_kill_switch() {
        let (mgr, _tmp) = setup_test_manager().await;

        let saved = mgr
            .set_profile_theme(
                "default",
                Some(ProfileThemeConfig {
                    enabled: true,
                    primary_color: "#7F1D1D".to_string(),
                    accent_color: "#1E3A8A".to_string(),
                    intensity: 4.2,
                    preset_id: Some("crimson-web".to_string()),
                }),
            )
            .await
            .unwrap()
            .expect("saved theme");

        assert!(saved.enabled);
        assert_eq!(saved.primary_color, "#7f1d1d");
        assert_eq!(saved.accent_color, "#1e3a8a");
        assert!((saved.intensity - 1.0).abs() < f32::EPSILON);
        assert_eq!(saved.preset_id.as_deref(), Some("crimson-web"));

        // Invalid hex colors are rejected cleanly (returns Err)
        assert!(sanitize_profile_theme(ProfileThemeConfig {
            enabled: true,
            primary_color: "not-a-hex".to_string(),
            accent_color: "#1e3a8a".to_string(),
            intensity: 0.85,
            preset_id: None,
        })
        .is_err());

        // Master kill-switch OFF hides profile_theme non-destructively
        set_cosmetics_settings_for_test(&mgr.pool, false, false).await;
        assert!(mgr
            .get_profile_cosmetics_state("default")
            .await
            .unwrap()
            .profile_theme
            .is_none());

        // Re-enabling restores the exact saved theme immediately
        set_cosmetics_settings_for_test(&mgr.pool, true, false).await;
        let restored = mgr
            .get_profile_cosmetics_state("default")
            .await
            .unwrap()
            .profile_theme;
        assert_eq!(restored, Some(saved));
    }

    #[tokio::test]
    async fn name_style_full_schema_and_custom_font_upload_lifecycle() {
        let (mgr, _tmp) = setup_test_manager().await;

        // Upload valid WOFF2 custom font
        let woff2_bytes = b"wOF2\x00\x01\x00\x00fake-font-payload-for-test";
        let uploaded = mgr
            .upload_custom_font(Some("Saiyan Sans.woff2"), woff2_bytes)
            .await
            .expect("upload valid woff2");
        assert!(uploaded.is_custom);
        assert!(uploaded.id.starts_with("custom:"));
        assert_eq!(uploaded.name, "Saiyan Sans");

        // Reject invalid magic bytes
        assert!(mgr
            .upload_custom_font(Some("evil.exe"), b"MZ\x90\x00not-a-font")
            .await
            .is_err());

        // List includes built-in + custom font and serves bytes
        let all_fonts = mgr.list_fonts().await.unwrap();
        assert!(all_fonts.iter().any(|f| f.id == "unifraktur-maguntia"));
        assert!(all_fonts.iter().any(|f| f.id == "love-letter-tw"));
        assert!(all_fonts.iter().any(|f| f.id == uploaded.id));

        let (served, mime) = mgr.serve_custom_font(&uploaded.id).await.unwrap();
        assert_eq!(mime, "font/woff2");
        assert_eq!(served, woff2_bytes);

        // Save 5-color Prism + Outline + Custom Font + Clamped glow/speed
        let saved = mgr
            .set_profile_name_style(
                "default",
                Some(NameStyleConfig {
                    effect: "prism".to_string(),
                    colors: vec![
                        "#ff5f6d".into(),
                        "#ffc371".into(),
                        "#47e891".into(),
                        "#4facfe".into(),
                        "#b06ab3".into(),
                        "#000000".into(), // trimmed to 5 max
                    ],
                    outline: Some(NameStyleOutlineConfig {
                        enabled: true,
                        color: "#4A0428".into(),
                        width: 9.0, // clamped to 4.0
                    }),
                    font: uploaded.id.clone(),
                    glow_intensity: 3.0, // clamped to 1.5
                    speed: 0.1,          // clamped to 0.5
                    preset_id: Some("candy-gothic".into()),
                }),
            )
            .await
            .unwrap()
            .expect("saved name style");

        assert_eq!(saved.colors.len(), 5);
        assert_eq!(saved.outline.as_ref().unwrap().color, "#4a0428");
        assert!((saved.outline.as_ref().unwrap().width - 4.0).abs() < f32::EPSILON);
        assert!((saved.glow_intensity - 1.5).abs() < f32::EPSILON);
        assert!((saved.speed - 0.5).abs() < f32::EPSILON);
        assert_eq!(saved.font, uploaded.id);

        // Delete custom font removes row and file
        assert!(mgr.delete_custom_font(&uploaded.id).await.unwrap());
        assert!(mgr.serve_custom_font(&uploaded.id).await.is_err());
    }
}

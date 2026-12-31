use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use anyhow::{anyhow, Context, Result};
use rand::RngCore;
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use tokio::sync::Mutex;
use tracing::info;

use super::types::{
    now_ms, CreateProfileRequest, ProfileCosmetics, ProfilePlayback, ProfilePreferences,
    ProfileTrackerSummary, SourceSession, UpdateProfileRequest, UpsertProfileTrackerRequest,
    UserProfile,
};

pub const MAX_PROFILE_MEDIA_BYTES: usize = 15 * 1024 * 1024;
const MAX_TOP_FAVORITES: usize = 5;
const MAX_PINNED_BADGES: usize = 3;
const MAX_BIO_CHARS: usize = 180;

#[derive(Clone)]
pub struct ProfileManager {
    pool: SqlitePool,
    active_id: Arc<Mutex<String>>,
    data_dir: Option<PathBuf>,
}

impl ProfileManager {
    pub fn new_with_pool(pool: SqlitePool) -> Self {
        Self {
            pool,
            active_id: Arc::new(Mutex::new("default".to_string())),
            data_dir: None,
        }
    }

    pub fn new_with_pool_and_data_dir(pool: SqlitePool, data_dir: PathBuf) -> Self {
        Self {
            pool,
            active_id: Arc::new(Mutex::new("default".to_string())),
            data_dir: Some(data_dir),
        }
    }

    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    pub async fn initialize_or_default(&self) -> Result<()> {
        let active = sqlx::query_scalar::<_, String>(
            "SELECT value FROM settings WHERE key = 'active_profile_id'",
        )
        .fetch_optional(&self.pool)
        .await?
        .unwrap_or_else(|| "default".to_string());

        let exists = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM profiles WHERE id = ?")
            .bind(&active)
            .fetch_one(&self.pool)
            .await?;

        let resolved = if exists > 0 {
            active
        } else {
            sqlx::query_scalar::<_, String>(
                "SELECT id FROM profiles ORDER BY created_at ASC LIMIT 1",
            )
            .fetch_optional(&self.pool)
            .await?
            .unwrap_or_else(|| "default".to_string())
        };

        *self.active_id.lock().await = resolved;
        info!("[db] ProfileManager initialized (SQLite)");
        Ok(())
    }

    pub async fn list_profiles(&self) -> Vec<UserProfile> {
        sqlx::query_as::<_, ProfileRow>("SELECT * FROM profiles ORDER BY created_at ASC")
            .fetch_all(&self.pool)
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|r| r.into_user_profile())
            .collect()
    }

    pub async fn active_profile_id(&self) -> String {
        self.active_id.lock().await.clone()
    }

    pub async fn active_profile(&self) -> Option<UserProfile> {
        let id = self.active_profile_id().await;
        self.get_profile(&id).await.ok().flatten()
    }

    pub async fn get_profile(&self, profile_id: &str) -> Result<Option<UserProfile>> {
        let row = sqlx::query_as::<_, ProfileRow>("SELECT * FROM profiles WHERE id = ?")
            .bind(profile_id)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(|r| r.into_user_profile()))
    }

    pub async fn create_profile(&self, request: CreateProfileRequest) -> Result<UserProfile> {
        let name = clean_profile_name(&request.name)?;
        let now = now_ms();
        let existing = self.list_profiles().await;
        let id = unique_profile_id(&existing, &name, now);

        let mut preferences = request.preferences.unwrap_or_default();
        let mut playback = request.playback.unwrap_or_default();
        sync_preferences_and_playback(&mut preferences, &mut playback);

        let profile = UserProfile {
            id,
            name,
            avatar: request.avatar,
            accent_color: request
                .accent_color
                .or_else(|| Some(default_accent(&existing))),
            bio: clean_bio(request.bio),
            banner: clean_optional_url(request.banner),
            has_pin: false,
            top_favorites: Vec::new(),
            pinned_badges: Vec::new(),
            cosmetics: ProfileCosmetics::default(),
            avatar_decoration: None,
            nameplate: None,
            profile_effect: None,
            profile_theme: None,
            name_style: None,
            created_at: now,
            updated_at: now,
            preferences,
            playback,
        };

        self.insert_profile_row(&profile).await?;
        if existing.is_empty() {
            *self.active_id.lock().await = profile.id.clone();
            let _ = sqlx::query(
                "INSERT INTO settings (key, value, updated_at) VALUES ('active_profile_id', ?, ?)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            )
            .bind(&profile.id)
            .bind(now)
            .execute(&self.pool)
            .await;
        }
        Ok(profile)
    }

    pub async fn update_profile(
        &self,
        profile_id: &str,
        request: UpdateProfileRequest,
    ) -> Result<UserProfile> {
        let mut profile = self.get_profile_or_err(profile_id).await?;
        let now = now_ms();

        if let Some(name) = request.name {
            profile.name = clean_profile_name(&name)?;
        }
        if let Some(avatar) = request.avatar {
            profile.avatar = clean_optional_url(avatar);
        }
        if let Some(accent) = request.accent_color {
            profile.accent_color = accent;
        }
        if let Some(bio) = request.bio {
            profile.bio = clean_bio(bio);
        }
        if let Some(banner) = request.banner {
            profile.banner = clean_optional_url(banner);
        }
        let mut touched_fav_ids: Vec<i64> = Vec::new();
        if let Some(favorites) = request.top_favorites {
            for old in &profile.top_favorites {
                if let Ok(id) = old.parse::<i64>() {
                    touched_fav_ids.push(id);
                }
            }
            profile.top_favorites = normalize_id_list(favorites, MAX_TOP_FAVORITES);
            for new_id in &profile.top_favorites {
                if let Ok(id) = new_id.parse::<i64>() {
                    touched_fav_ids.push(id);
                }
            }
        }
        if let Some(badges) = request.pinned_badges {
            profile.pinned_badges = normalize_id_list(badges, MAX_PINNED_BADGES);
        }
        if let Some(cosmetics) = request.cosmetics {
            profile.cosmetics = sanitize_cosmetics(cosmetics);
        }
        if let Some(prefs) = request.preferences {
            profile.preferences = prefs;
        }
        if let Some(playback) = request.playback {
            profile.playback = playback;
        }
        sync_preferences_and_playback(&mut profile.preferences, &mut profile.playback);
        profile.updated_at = now;

        self.insert_profile_row(&profile).await?;
        for aid in touched_fav_ids {
            crate::infra::cache_pin::spawn_sync_pin_for_anime(aid);
        }
        Ok(profile)
    }

    pub async fn set_active_profile(&self, profile_id: &str) -> Result<UserProfile> {
        let profile = self.get_profile_or_err(profile_id).await?;
        *self.active_id.lock().await = profile_id.to_string();

        let now = now_ms();
        sqlx::query("INSERT INTO settings (key, value, updated_at) VALUES ('active_profile_id', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
            .bind(profile_id)
            .bind(now)
            .execute(&self.pool)
            .await?;

        Ok(profile)
    }

    pub async fn delete_profile(&self, profile_id: &str) -> Result<bool> {
        if profile_id == "default" {
            return Err(anyhow!("Cannot delete default profile"));
        }

        let result = sqlx::query("DELETE FROM profiles WHERE id = ?")
            .bind(profile_id)
            .execute(&self.pool)
            .await?;

        if result.rows_affected() == 0 {
            return Ok(false);
        }

        let mut active_guard = self.active_id.lock().await;
        if *active_guard == profile_id {
            let first = sqlx::query_scalar::<_, String>(
                "SELECT id FROM profiles ORDER BY created_at ASC LIMIT 1",
            )
            .fetch_optional(&self.pool)
            .await?;

            if let Some(next_id) = first {
                let now = now_ms();
                sqlx::query("INSERT INTO settings (key, value, updated_at) VALUES ('active_profile_id', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
                    .bind(&next_id)
                    .bind(now)
                    .execute(&self.pool)
                    .await?;
                *active_guard = next_id;
            } else {
                let _ = sqlx::query("DELETE FROM settings WHERE key = 'active_profile_id'")
                    .execute(&self.pool)
                    .await;
                *active_guard = "default".to_string();
            }
        }

        Ok(true)
    }

    // --- PIN (4-digit salted SHA-256, never exposed in JSON) ---

    pub async fn set_pin(
        &self,
        profile_id: &str,
        pin: &str,
        current_pin: Option<&str>,
    ) -> Result<UserProfile> {
        let _ = self.get_profile_or_err(profile_id).await?;
        validate_pin_format(pin)?;

        let existing_hash: Option<String> =
            sqlx::query_scalar("SELECT pin_hash FROM profiles WHERE id = ?")
                .bind(profile_id)
                .fetch_optional(&self.pool)
                .await?
                .flatten();

        if let Some(stored) = existing_hash.filter(|s| !s.is_empty()) {
            let provided = current_pin.ok_or_else(|| anyhow!("PIN atual obrigatório"))?;
            if !verify_salted_pin(&stored, provided) {
                return Err(anyhow!("PIN atual incorreto"));
            }
        }

        let hashed = hash_pin_salted(pin);
        let now = now_ms();
        sqlx::query("UPDATE profiles SET pin_hash = ?, updated_at = ? WHERE id = ?")
            .bind(&hashed)
            .bind(now)
            .bind(profile_id)
            .execute(&self.pool)
            .await?;

        self.get_profile_or_err(profile_id).await
    }

    pub async fn clear_pin(
        &self,
        profile_id: &str,
        current_pin: Option<&str>,
    ) -> Result<UserProfile> {
        let _ = self.get_profile_or_err(profile_id).await?;
        let existing_hash: Option<String> =
            sqlx::query_scalar("SELECT pin_hash FROM profiles WHERE id = ?")
                .bind(profile_id)
                .fetch_optional(&self.pool)
                .await?
                .flatten();

        if let Some(stored) = existing_hash.filter(|s| !s.is_empty()) {
            if let Some(provided) = current_pin {
                if !verify_salted_pin(&stored, provided) {
                    return Err(anyhow!("PIN atual incorreto"));
                }
            }
        }

        let now = now_ms();
        sqlx::query("UPDATE profiles SET pin_hash = NULL, updated_at = ? WHERE id = ?")
            .bind(now)
            .bind(profile_id)
            .execute(&self.pool)
            .await?;

        self.get_profile_or_err(profile_id).await
    }

    pub async fn verify_pin(&self, profile_id: &str, pin: &str) -> Result<bool> {
        let _ = self.get_profile_or_err(profile_id).await?;
        let stored: Option<String> =
            sqlx::query_scalar("SELECT pin_hash FROM profiles WHERE id = ?")
                .bind(profile_id)
                .fetch_optional(&self.pool)
                .await?
                .flatten();
        match stored.filter(|s| !s.is_empty()) {
            None => Ok(true),
            Some(hash) => Ok(verify_salted_pin(&hash, pin)),
        }
    }

    // --- Local Media Upload (Avatar & Banner) ---

    pub async fn save_profile_media(
        &self,
        profile_id: &str,
        kind: &str,
        bytes: &[u8],
    ) -> Result<(String, UserProfile)> {
        if kind != "avatar" && kind != "banner" {
            return Err(anyhow!("Tipo de mídia inválido"));
        }
        let mut profile = self.get_profile_or_err(profile_id).await?;
        if bytes.is_empty() {
            return Err(anyhow!("Arquivo de imagem vazio"));
        }
        if bytes.len() > MAX_PROFILE_MEDIA_BYTES {
            return Err(anyhow!("Imagem ou GIF excede o limite de 15 MB"));
        }
        let ext = detect_image_extension(bytes)
            .ok_or_else(|| anyhow!("Formato inválido: envie PNG, JPG, WEBP ou GIF"))?;

        let media_dir = self.profile_media_dir(profile_id);
        fs::create_dir_all(&media_dir).context("Falha ao criar pasta de mídia do perfil")?;

        // Clean up old uploaded files of the same kind for this profile
        if let Ok(entries) = fs::read_dir(&media_dir) {
            let prefix = format!("{kind}-");
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str() {
                    if name.starts_with(&prefix) {
                        let _ = fs::remove_file(entry.path());
                    }
                }
            }
        }

        let now = now_ms();
        let filename = format!("{kind}-{now}.{ext}");
        let file_path = media_dir.join(&filename);
        let tmp_path = media_dir.join(format!(".{filename}.tmp"));
        fs::write(&tmp_path, bytes).context("Falha ao gravar arquivo de mídia")?;
        fs::rename(&tmp_path, &file_path).context("Falha ao finalizar gravação de mídia")?;

        let public_url = format!("/profiles/{}/media/{filename}", sanitize_path_part(profile_id));
        if kind == "avatar" {
            profile.avatar = Some(public_url.clone());
        } else {
            profile.banner = Some(public_url.clone());
        }
        profile.updated_at = now;
        self.insert_profile_row(&profile).await?;
        let animated_path = crate::infra::cosmetics::is_animated_media_bytes(bytes)
            .then_some(public_url.as_str());
        crate::infra::cosmetics::CosmeticsManager::record_animated_profile_media(
            &self.pool,
            profile_id,
            kind,
            animated_path,
        )
        .await;
        Ok((public_url, profile))
    }

    pub fn resolve_profile_media_path(
        &self,
        profile_id: &str,
        filename: &str,
    ) -> Result<(PathBuf, &'static str)> {
        if filename.is_empty()
            || filename.contains('/')
            || filename.contains('\\')
            || filename.contains("..")
        {
            return Err(anyhow!("Nome de arquivo inválido"));
        }
        let safe_name = sanitize_path_part(filename);
        if safe_name != filename {
            return Err(anyhow!("Nome de arquivo inválido"));
        }
        let ext = filename.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
        let content_type = match ext.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "gif" => "image/gif",
            _ => return Err(anyhow!("Formato não suportado")),
        };
        let path = self.profile_media_dir(profile_id).join(&safe_name);
        if !path.is_file() {
            return Err(anyhow!("Arquivo de mídia não encontrado"));
        }
        Ok((path, content_type))
    }

    // --- Profile-scoped Trackers / Scrobbler ---

    pub async fn list_trackers(&self, profile_id: &str) -> Result<Vec<ProfileTrackerSummary>> {
        let _ = self.get_profile_or_err(profile_id).await?;
        let rows = sqlx::query_as::<_, ProfileTrackerRow>(
            "SELECT profile_id, provider, username, access_token, expires_at, config_json, updated_at
             FROM profile_trackers
             WHERE profile_id = ?
             ORDER BY provider ASC",
        )
        .bind(profile_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(ProfileTrackerRow::into_summary).collect())
    }

    pub async fn upsert_tracker(
        &self,
        profile_id: &str,
        provider: &str,
        req: UpsertProfileTrackerRequest,
    ) -> Result<ProfileTrackerSummary> {
        let _ = self.get_profile_or_err(profile_id).await?;
        let provider = clean_provider_name(provider)?;
        let now = now_ms();
        let existing = sqlx::query_as::<_, ProfileTrackerRow>(
            "SELECT profile_id, provider, username, access_token, expires_at, config_json, updated_at
             FROM profile_trackers
             WHERE profile_id = ? AND provider = ?",
        )
        .bind(profile_id)
        .bind(&provider)
        .fetch_optional(&self.pool)
        .await?;

        let access_token = req
            .access_token
            .or_else(|| existing.as_ref().and_then(|r| r.access_token.clone()));
        let username = req
            .username
            .or_else(|| existing.as_ref().and_then(|r| r.username.clone()));
        let expires_at = req
            .expires_at
            .or_else(|| existing.as_ref().and_then(|r| r.expires_at));
        let config_json = match req.config {
            Some(v) => serde_json::to_string(&v)?,
            None => existing
                .as_ref()
                .map(|r| r.config_json.clone())
                .unwrap_or_else(|| "{}".to_string()),
        };

        sqlx::query(
            "INSERT INTO profile_trackers
             (profile_id, provider, username, access_token, refresh_token, expires_at, config_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(profile_id, provider) DO UPDATE SET
               username = excluded.username,
               access_token = excluded.access_token,
               refresh_token = COALESCE(excluded.refresh_token, profile_trackers.refresh_token),
               expires_at = excluded.expires_at,
               config_json = excluded.config_json,
               updated_at = excluded.updated_at",
        )
        .bind(profile_id)
        .bind(&provider)
        .bind(&username)
        .bind(&access_token)
        .bind(&req.refresh_token)
        .bind(expires_at)
        .bind(&config_json)
        .bind(now)
        .execute(&self.pool)
        .await?;

        Ok(ProfileTrackerSummary {
            profile_id: profile_id.to_string(),
            provider,
            username,
            has_token: access_token.as_deref().is_some_and(|t| !t.trim().is_empty()),
            expires_at,
            config: serde_json::from_str(&config_json).unwrap_or(Value::Object(Default::default())),
            updated_at: now,
        })
    }

    pub async fn delete_tracker(&self, profile_id: &str, provider: &str) -> Result<bool> {
        let provider = clean_provider_name(provider)?;
        let res = sqlx::query("DELETE FROM profile_trackers WHERE profile_id = ? AND provider = ?")
            .bind(profile_id)
            .bind(&provider)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    // --- Source session (stored as source_auth in SQLite) ---

    pub async fn read_source_session(
        &self,
        profile_id: &str,
        source_id: &str,
    ) -> Result<Option<SourceSession>> {
        let row = sqlx::query_scalar::<_, String>(
            "SELECT payload_json FROM source_auth WHERE source_id = ? AND profile_id = ?",
        )
        .bind(source_id)
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await?;

        if let Some(json) = row {
            let session = serde_json::from_str::<SourceSession>(&json).with_context(|| {
                format!(
                    "Invalid source session JSON for {}/{}",
                    profile_id, source_id
                )
            })?;
            return Ok(Some(session));
        }

        Ok(None)
    }

    pub async fn write_source_session(
        &self,
        profile_id: &str,
        source_id: &str,
        mut session: SourceSession,
    ) -> Result<SourceSession> {
        session.touch_for_save(profile_id, source_id);
        let now = now_ms();
        let json = serde_json::to_string(&session)?;

        // Ensure the target profile row exists so source_auth's FOREIGN KEY (profile_id)
        // never fails on fresh installs (e.g. Waluna Server Android before profile setup).
        sqlx::query(
            "INSERT OR IGNORE INTO profiles (id, name, created_at, updated_at)
             VALUES (?, ?, ?, ?)",
        )
        .bind(profile_id)
        .bind(if profile_id == "default" {
            "Principal"
        } else {
            profile_id
        })
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await?;

        sqlx::query(
            "INSERT INTO source_auth (source_id, profile_id, has_auth, auth_type, payload_json, expires_at, created_at, updated_at)
             VALUES (?, ?, 1, 'session', ?, ?, ?, ?)
             ON CONFLICT(source_id, profile_id) DO UPDATE SET
               has_auth = 1,
               payload_json = excluded.payload_json,
               expires_at = excluded.expires_at,
               updated_at = excluded.updated_at",
        )
        .bind(source_id)
        .bind(profile_id)
        .bind(&json)
        .bind(session.expires_at)
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await?;

        Ok(session)
    }

    pub async fn remove_source_session(&self, profile_id: &str, source_id: &str) -> Result<bool> {
        let result = sqlx::query("DELETE FROM source_auth WHERE source_id = ? AND profile_id = ?")
            .bind(source_id)
            .bind(profile_id)
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() > 0)
    }

    // --- Internal helpers ---

    pub fn root(&self) -> PathBuf {
        if let Some(dir) = &self.data_dir {
            return dir.join("profiles");
        }
        crate::infra::cache::CacheManager::global()
            .paths()
            .base
            .join("profiles")
    }

    pub fn profile_media_dir(&self, profile_id: &str) -> PathBuf {
        self.root().join(sanitize_path_part(profile_id)).join("media")
    }

    pub fn profile_source_auth_dir(&self, profile_id: &str) -> PathBuf {
        self.root()
            .join(sanitize_path_part(profile_id))
            .join("source-auth")
    }

    pub fn source_session_path(&self, profile_id: &str, source_id: &str) -> PathBuf {
        self.profile_source_auth_dir(profile_id)
            .join(format!("{}.session.json", sanitize_path_part(source_id)))
    }

    async fn insert_profile_row(&self, profile: &UserProfile) -> Result<()> {
        let prefs_json = serde_json::to_string(&profile.preferences)?;
        let playback_json = serde_json::to_string(&profile.playback)?;
        let top_favorites_json = serde_json::to_string(&profile.top_favorites)?;
        let pinned_badges_json = serde_json::to_string(&profile.pinned_badges)?;
        let cosmetics_json = serde_json::to_string(&profile.cosmetics)?;

        sqlx::query(
            "INSERT INTO profiles
             (id, name, avatar, accent_color, bio, banner, top_favorites_json, pinned_badges_json, cosmetics_json, preferences_json, playback_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               avatar = excluded.avatar,
               accent_color = excluded.accent_color,
               bio = excluded.bio,
               banner = excluded.banner,
               top_favorites_json = excluded.top_favorites_json,
               pinned_badges_json = excluded.pinned_badges_json,
               cosmetics_json = excluded.cosmetics_json,
               preferences_json = excluded.preferences_json,
               playback_json = excluded.playback_json,
               updated_at = excluded.updated_at",
        )
        .bind(&profile.id)
        .bind(&profile.name)
        .bind(&profile.avatar)
        .bind(&profile.accent_color)
        .bind(&profile.bio)
        .bind(&profile.banner)
        .bind(&top_favorites_json)
        .bind(&pinned_badges_json)
        .bind(&cosmetics_json)
        .bind(&prefs_json)
        .bind(&playback_json)
        .bind(profile.created_at)
        .bind(profile.updated_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn get_profile_or_err(&self, id: &str) -> Result<UserProfile> {
        sqlx::query_as::<_, ProfileRow>("SELECT * FROM profiles WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?
            .map(|r| r.into_user_profile())
            .ok_or_else(|| anyhow!("Profile '{}' not found", id))
    }
}

// --- Row mapping ---

#[derive(sqlx::FromRow)]
struct ProfileRow {
    id: String,
    name: String,
    avatar: Option<String>,
    accent_color: Option<String>,
    bio: Option<String>,
    banner: Option<String>,
    pin_hash: Option<String>,
    top_favorites_json: String,
    pinned_badges_json: String,
    #[sqlx(default)]
    cosmetics_json: String,
    preferences_json: String,
    playback_json: String,
    created_at: i64,
    updated_at: i64,
}

impl ProfileRow {
    fn into_user_profile(self) -> UserProfile {
        let mut preferences =
            serde_json::from_str::<ProfilePreferences>(&self.preferences_json).unwrap_or_default();
        let mut playback =
            serde_json::from_str::<ProfilePlayback>(&self.playback_json).unwrap_or_default();
        sync_preferences_and_playback(&mut preferences, &mut playback);

        let top_favorites = serde_json::from_str::<Vec<String>>(&self.top_favorites_json)
            .unwrap_or_default();
        let pinned_badges = serde_json::from_str::<Vec<String>>(&self.pinned_badges_json)
            .unwrap_or_default();
        let cosmetics = if self.cosmetics_json.trim().is_empty() {
            ProfileCosmetics::default()
        } else {
            serde_json::from_str::<ProfileCosmetics>(&self.cosmetics_json).unwrap_or_default()
        };

        UserProfile {
            id: self.id,
            name: self.name,
            avatar: self.avatar,
            accent_color: self.accent_color,
            bio: self.bio,
            banner: self.banner,
            has_pin: self.pin_hash.as_deref().is_some_and(|h| !h.is_empty()),
            top_favorites,
            pinned_badges,
            cosmetics,
            avatar_decoration: None,
            nameplate: None,
            profile_effect: None,
            profile_theme: None,
            name_style: None,
            created_at: self.created_at,
            updated_at: self.updated_at,
            preferences,
            playback,
        }
    }
}

#[derive(sqlx::FromRow)]
struct ProfileTrackerRow {
    profile_id: String,
    provider: String,
    username: Option<String>,
    access_token: Option<String>,
    expires_at: Option<i64>,
    config_json: String,
    updated_at: i64,
}

impl ProfileTrackerRow {
    fn into_summary(self) -> ProfileTrackerSummary {
        ProfileTrackerSummary {
            profile_id: self.profile_id,
            provider: self.provider,
            username: self.username,
            has_token: self
                .access_token
                .as_deref()
                .is_some_and(|t| !t.trim().is_empty()),
            expires_at: self.expires_at,
            config: serde_json::from_str(&self.config_json)
                .unwrap_or_else(|_| Value::Object(Default::default())),
            updated_at: self.updated_at,
        }
    }
}

// --- Utility functions ---

fn sync_preferences_and_playback(prefs: &mut ProfilePreferences, playback: &mut ProfilePlayback) {
    if let Some(v) = playback.skip_fillers {
        prefs.skip_fillers = v;
    } else {
        playback.skip_fillers = Some(prefs.skip_fillers);
    }
    if let Some(v) = playback.skip_outro {
        prefs.skip_outro = v;
    } else {
        playback.skip_outro = Some(prefs.skip_outro);
    }
    if let Some(v) = playback.exponential_volume {
        prefs.exponential_volume = v;
    } else {
        playback.exponential_volume = Some(prefs.exponential_volume);
    }
    if let Some(ref v) = playback.on_window_blur_action {
        let normalized = normalize_blur_action(v);
        prefs.on_window_blur_action = normalized.to_string();
        playback.on_window_blur_action = Some(normalized.to_string());
    } else {
        let normalized = normalize_blur_action(&prefs.on_window_blur_action);
        prefs.on_window_blur_action = normalized.to_string();
        playback.on_window_blur_action = Some(normalized.to_string());
    }
    if let Some(v) = playback.auto_resume_on_focus {
        prefs.auto_resume_on_focus = v;
    } else {
        playback.auto_resume_on_focus = Some(prefs.auto_resume_on_focus);
    }
    if let Some(v) = playback.subtitle_delay {
        let clamped = v.clamp(-30.0, 30.0);
        prefs.subtitle_delay = clamped;
        playback.subtitle_delay = Some(clamped);
    } else {
        let clamped = prefs.subtitle_delay.clamp(-30.0, 30.0);
        prefs.subtitle_delay = clamped;
        playback.subtitle_delay = Some(clamped);
    }
}

fn normalize_blur_action(raw: &str) -> &'static str {
    match raw.trim() {
        "none" => "none",
        "pause" => "pause",
        _ => "pip",
    }
}

fn clean_cosmetic_str(opt: Option<String>, max_len: usize) -> Option<String> {
    opt.map(|s| s.trim().chars().take(max_len).collect::<String>())
        .filter(|s| !s.is_empty())
}

fn sanitize_cosmetics(c: ProfileCosmetics) -> ProfileCosmetics {
    ProfileCosmetics {
        avatar_frame: clean_cosmetic_str(c.avatar_frame, 40),
        name_style: clean_cosmetic_str(c.name_style, 40),
        name_font: clean_cosmetic_str(c.name_font, 40),
        title_style: clean_cosmetic_str(c.title_style, 40),
        title_font: clean_cosmetic_str(c.title_font, 40),
        banner_effect: clean_cosmetic_str(c.banner_effect, 40),
        selected_title: clean_cosmetic_str(c.selected_title, 48),
        unlocked_all: c.unlocked_all,
        custom_level: c.custom_level.map(|v| v.clamp(0, 99999)),
        custom_level_label: clean_cosmetic_str(c.custom_level_label, 12),
        custom_title: clean_cosmetic_str(c.custom_title, 48),
        custom_title_color: clean_cosmetic_str(c.custom_title_color, 32),
        custom_title_color_end: clean_cosmetic_str(c.custom_title_color_end, 32),
        custom_title_animated: c.custom_title_animated,
        custom_badge_label: clean_cosmetic_str(c.custom_badge_label, 24),
        custom_badge_color: clean_cosmetic_str(c.custom_badge_color, 32),
        custom_badge_color_end: clean_cosmetic_str(c.custom_badge_color_end, 32),
        custom_badge_font: clean_cosmetic_str(c.custom_badge_font, 40),
        custom_badge_animated: c.custom_badge_animated,
        custom_name_color: clean_cosmetic_str(c.custom_name_color, 32),
        custom_name_color_end: clean_cosmetic_str(c.custom_name_color_end, 32),
        custom_name_animated: c.custom_name_animated,
        custom_frame_color: clean_cosmetic_str(c.custom_frame_color, 32),
        custom_frame_color_end: clean_cosmetic_str(c.custom_frame_color_end, 32),
        custom_frame_style: clean_cosmetic_str(c.custom_frame_style, 32),
    }
}

pub fn validate_pin_format(pin: &str) -> Result<()> {
    if pin.len() != 4 || !pin.bytes().all(|b| b.is_ascii_digit()) {
        return Err(anyhow!("O PIN deve conter exatamente 4 dígitos numéricos"));
    }
    Ok(())
}

pub fn hash_pin_salted(pin: &str) -> String {
    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    let salt_hex = hex::encode(salt);
    let digest = compute_pin_digest(&salt_hex, pin);
    format!("v1:{salt_hex}:{digest}")
}

pub fn verify_salted_pin(stored: &str, pin: &str) -> bool {
    let mut parts = stored.split(':');
    let Some(version) = parts.next() else {
        return false;
    };
    let Some(salt_hex) = parts.next() else {
        return false;
    };
    let Some(expected_hex) = parts.next() else {
        return false;
    };
    if version != "v1" || parts.next().is_some() {
        return false;
    }
    let actual_hex = compute_pin_digest(salt_hex, pin);
    constant_time_eq(expected_hex.as_bytes(), actual_hex.as_bytes())
}

fn compute_pin_digest(salt_hex: &str, pin: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt_hex.as_bytes());
    hasher.update(b":waluna-pin:");
    hasher.update(pin.as_bytes());
    hex::encode(hasher.finalize())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn detect_image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 8 && bytes[..8] == [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A] {
        return Some("png");
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("jpg");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some("gif");
    }
    None
}

fn clean_profile_name(raw: &str) -> Result<String> {
    let name = raw.trim().to_string();
    if name.is_empty() || name.len() > 32 {
        return Err(anyhow!("Profile name must be 1-32 characters"));
    }
    Ok(name)
}

fn clean_bio(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().chars().take(MAX_BIO_CHARS).collect::<String>())
        .filter(|s| !s.is_empty())
}

fn clean_optional_url(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn clean_provider_name(raw: &str) -> Result<String> {
    let cleaned = raw.trim().to_ascii_lowercase();
    if cleaned.is_empty()
        || cleaned.len() > 32
        || !cleaned
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(anyhow!("Provedor de tracker inválido"));
    }
    Ok(cleaned)
}

fn normalize_id_list(items: Vec<String>, max_len: usize) -> Vec<String> {
    let mut out = Vec::new();
    for item in items {
        let trimmed = item.trim().to_string();
        if trimmed.is_empty() || out.iter().any(|existing| existing == &trimmed) {
            continue;
        }
        out.push(trimmed);
        if out.len() >= max_len {
            break;
        }
    }
    out
}

fn unique_profile_id(existing: &[UserProfile], name: &str, now: i64) -> String {
    let base = name
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
        .take(16)
        .collect::<String>();
    let base = if base.is_empty() {
        "profile".to_string()
    } else {
        base
    };

    if !existing.iter().any(|p| p.id == base) {
        return base;
    }
    format!("{}-{}", base, now % 10000)
}

fn default_accent(existing: &[UserProfile]) -> String {
    const ACCENTS: &[&str] = &[
        "oklch(0.72 0.14 32)",
        "oklch(0.72 0.14 142)",
        "oklch(0.72 0.14 252)",
        "oklch(0.72 0.14 322)",
        "oklch(0.72 0.14 62)",
        "oklch(0.72 0.14 192)",
    ];
    let used: Vec<&str> = existing
        .iter()
        .filter_map(|p| p.accent_color.as_deref())
        .collect();
    ACCENTS
        .iter()
        .find(|a| !used.contains(a))
        .unwrap_or(&ACCENTS[0])
        .to_string()
}

fn sanitize_path_part(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_' || *c == '.')
        .collect()
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    use super::*;

    async fn test_manager() -> (ProfileManager, PathBuf) {
        let options = SqliteConnectOptions::new()
            .filename(":memory:")
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/001_initial_schema.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/006_library_v2.sql"))
            .execute(&pool)
            .await
            .unwrap();
        for sql in [
            "ALTER TABLE profiles ADD COLUMN bio TEXT",
            "ALTER TABLE profiles ADD COLUMN banner TEXT",
            "ALTER TABLE profiles ADD COLUMN pin_hash TEXT",
            "ALTER TABLE profiles ADD COLUMN top_favorites_json TEXT NOT NULL DEFAULT '[]'",
            "ALTER TABLE profiles ADD COLUMN pinned_badges_json TEXT NOT NULL DEFAULT '[]'",
            "ALTER TABLE profiles ADD COLUMN cosmetics_json TEXT NOT NULL DEFAULT '{}'",
        ] {
            let _ = sqlx::query(sql).execute(&pool).await;
        }
        sqlx::raw_sql(include_str!(
            "../../../migrations/008_profiles_v2_and_anilist_sync.sql"
        ))
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('default', 'Principal', 1, 1)",
        )
        .execute(&pool)
        .await
        .unwrap();
        static TEST_DIR_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        let seq = TEST_DIR_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let tmp = std::env::temp_dir().join(format!(
            "waluna_profile_mgr_test_{}_{}_{}",
            std::process::id(),
            now_ms(),
            seq
        ));
        (ProfileManager::new_with_pool_and_data_dir(pool, tmp.clone()), tmp)
    }

    #[tokio::test]
    async fn pin_hash_verify_clear_and_never_leaks_in_json() {
        let (mgr, tmp) = test_manager().await;

        assert!(mgr.set_pin("default", "12a4", None).await.is_err());
        let updated = mgr.set_pin("default", "4279", None).await.unwrap();
        assert!(updated.has_pin);

        // Ensure pin_hash is NEVER serialized into UserProfile JSON
        let serialized = serde_json::to_string(&updated).unwrap();
        assert!(serialized.contains("\"hasPin\":true"));
        assert!(!serialized.contains("pinHash"));
        assert!(!serialized.contains("pin_hash"));
        assert!(!serialized.contains("4279"));

        assert!(mgr.verify_pin("default", "4279").await.unwrap());
        assert!(!mgr.verify_pin("default", "0000").await.unwrap());

        // Changing PIN requires current PIN
        assert!(mgr.set_pin("default", "1111", Some("0000")).await.is_err());
        let changed = mgr.set_pin("default", "1111", Some("4279")).await.unwrap();
        assert!(changed.has_pin);
        assert!(mgr.verify_pin("default", "1111").await.unwrap());

        let cleared = mgr.clear_pin("default", Some("1111")).await.unwrap();
        assert!(!cleared.has_pin);
        assert!(mgr.verify_pin("default", "anything").await.unwrap());

        let _ = fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn local_media_upload_validates_magic_bytes_and_saves_file() {
        let (mgr, tmp) = test_manager().await;
        // Reject non-image bytes
        assert!(mgr.save_profile_media("default", "avatar", b"not-an-image").await.is_err());

        // Valid minimal PNG header
        let png_bytes = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01];
        let (url, profile) = mgr
            .save_profile_media("default", "avatar", &png_bytes)
            .await
            .unwrap();
        assert!(url.starts_with("/profiles/default/media/avatar-"));
        assert!(url.ends_with(".png"));
        assert_eq!(profile.avatar.as_deref(), Some(url.as_str()));

        let filename = url.rsplit('/').next().unwrap();
        let (path, mime) = mgr.resolve_profile_media_path("default", filename).unwrap();
        assert_eq!(mime, "image/png");
        assert!(path.is_file());
        // Path traversal rejected
        assert!(mgr.resolve_profile_media_path("default", "../secret.png").is_err());

        let _ = fs::remove_dir_all(tmp);
    }

    #[tokio::test]
    async fn cosmetics_and_owner_overrides_persist_in_sqlite() {
        let (mgr, tmp) = test_manager().await;
        let updated = mgr
            .update_profile(
                "default",
                UpdateProfileRequest {
                    cosmetics: Some(ProfileCosmetics {
                        avatar_frame: Some("eclipse".to_string()),
                        name_style: Some("wired_cyan".to_string()),
                        name_font: Some("lain_tech".to_string()),
                        title_style: Some("aurora".to_string()),
                        title_font: Some("lain_orbitron".to_string()),
                        banner_effect: Some("stardust".to_string()),
                        selected_title: Some("layer_11".to_string()),
                        unlocked_all: true,
                        custom_level: Some(999),
                        custom_level_label: Some("∞".to_string()),
                        custom_title: Some("Arquiteto do Waluna".to_string()),
                        custom_title_color: Some("#38bdf8".to_string()),
                        custom_title_color_end: Some("#c084fc".to_string()),
                        custom_title_animated: true,
                        custom_badge_label: Some("owner".to_string()),
                        custom_badge_color: Some("#fbbf24".to_string()),
                        custom_badge_color_end: Some("#f472b6".to_string()),
                        custom_badge_font: Some("lain_tech".to_string()),
                        custom_badge_animated: true,
                        custom_name_color: Some("#ffffff".to_string()),
                        custom_name_color_end: Some("#38bdf8".to_string()),
                        custom_name_animated: true,
                        custom_frame_color: Some("#fafafa".to_string()),
                        custom_frame_color_end: Some("#818cf8".to_string()),
                        custom_frame_style: Some("orbital".to_string()),
                    }),
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert!(updated.cosmetics.unlocked_all);
        assert_eq!(updated.cosmetics.custom_level, Some(999));
        assert_eq!(
            updated.cosmetics.custom_title.as_deref(),
            Some("Arquiteto do Waluna")
        );

        let reloaded = mgr.get_profile("default").await.unwrap().unwrap();
        assert_eq!(reloaded.cosmetics, updated.cosmetics);

        let _ = fs::remove_dir_all(tmp);
    }
}

use std::sync::Arc;

use anyhow::{anyhow, Context, Result};
use sqlx::SqlitePool;
use tokio::sync::Mutex;
use tracing::info;

use super::types::{
    now_ms, CreateProfileRequest, ProfilePlayback, ProfilePreferences, SourceSession,
    UpdateProfileRequest, UserProfile,
};

#[derive(Clone)]
pub struct ProfileManager {
    pool: SqlitePool,
    active_id: Arc<Mutex<String>>,
}

impl ProfileManager {
    pub fn new_with_pool(pool: SqlitePool) -> Self {
        Self {
            pool,
            active_id: Arc::new(Mutex::new("default".to_string())),
        }
    }

    pub async fn initialize_or_default(&self) -> Result<()> {
        // Load active profile from settings
        let active = sqlx::query_scalar::<_, String>(
            "SELECT value FROM settings WHERE key = 'active_profile_id'",
        )
        .fetch_optional(&self.pool)
        .await?
        .unwrap_or_else(|| "default".to_string());

        // Verify it exists
        let exists = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM profiles WHERE id = ?")
            .bind(&active)
            .fetch_one(&self.pool)
            .await?;

        let resolved = if exists > 0 {
            active
        } else {
            let first = sqlx::query_scalar::<_, String>(
                "SELECT id FROM profiles ORDER BY created_at ASC LIMIT 1",
            )
            .fetch_optional(&self.pool)
            .await?
            .unwrap_or_else(|| "default".to_string());
            first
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
        sqlx::query_as::<_, ProfileRow>("SELECT * FROM profiles WHERE id = ?")
            .bind(&id)
            .fetch_optional(&self.pool)
            .await
            .ok()
            .flatten()
            .map(|r| r.into_user_profile())
    }

    pub async fn create_profile(&self, request: CreateProfileRequest) -> Result<UserProfile> {
        let name = clean_profile_name(&request.name)?;
        let now = now_ms();
        let existing = self.list_profiles().await;
        let id = unique_profile_id(&existing, &name, now);

        let profile = UserProfile {
            id,
            name,
            avatar: request.avatar,
            accent_color: request
                .accent_color
                .or_else(|| Some(default_accent(&existing))),
            created_at: now,
            updated_at: now,
            preferences: request.preferences.unwrap_or_default(),
            playback: request.playback.unwrap_or_default(),
        };

        self.insert_profile_row(&profile).await?;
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
            profile.avatar = avatar;
        }
        if let Some(accent) = request.accent_color {
            profile.accent_color = accent;
        }
        if let Some(prefs) = request.preferences {
            profile.preferences = prefs;
        }
        if let Some(playback) = request.playback {
            profile.playback = playback;
        }
        profile.updated_at = now;

        self.insert_profile_row(&profile).await?;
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

        // If deleted profile was active, atomically switch and persist active_profile_id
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

        sqlx::query(
            "INSERT INTO source_auth (source_id, profile_id, has_auth, auth_type, payload_json, expires_at, created_at, updated_at)
             VALUES (?, ?, 1, 'session', ?, ?, ?, ?)
             ON CONFLICT(source_id, profile_id) DO UPDATE SET
               has_auth = 1,
               payload_json = excluded.payload_json,
               expires_at = excluded.expires_at,
               updated_at = excluded.updated_at"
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

    pub fn root(&self) -> std::path::PathBuf {
        crate::infra::cache::CacheManager::global()
            .paths()
            .base
            .join("profiles")
    }

    pub fn profile_source_auth_dir(&self, profile_id: &str) -> std::path::PathBuf {
        self.root()
            .join(sanitize_path_part(profile_id))
            .join("source-auth")
    }

    pub fn source_session_path(&self, profile_id: &str, source_id: &str) -> std::path::PathBuf {
        self.profile_source_auth_dir(profile_id)
            .join(format!("{}.session.json", sanitize_path_part(source_id)))
    }

    async fn insert_profile_row(&self, profile: &UserProfile) -> Result<()> {
        let prefs_json = serde_json::to_string(&profile.preferences)?;
        let playback_json = serde_json::to_string(&profile.playback)?;

        sqlx::query(
            "INSERT INTO profiles (id, name, avatar, accent_color, preferences_json, playback_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               avatar = excluded.avatar,
               accent_color = excluded.accent_color,
               preferences_json = excluded.preferences_json,
               playback_json = excluded.playback_json,
               updated_at = excluded.updated_at"
        )
        .bind(&profile.id)
        .bind(&profile.name)
        .bind(&profile.avatar)
        .bind(&profile.accent_color)
        .bind(&prefs_json)
        .bind(&playback_json)
        .bind(profile.created_at)
        .bind(profile.updated_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn get_profile_or_err(&self, id: &str) -> Result<UserProfile> {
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
    preferences_json: String,
    playback_json: String,
    created_at: i64,
    updated_at: i64,
}

impl ProfileRow {
    fn into_user_profile(self) -> UserProfile {
        let preferences =
            serde_json::from_str::<ProfilePreferences>(&self.preferences_json).unwrap_or_default();
        let playback =
            serde_json::from_str::<ProfilePlayback>(&self.playback_json).unwrap_or_default();

        UserProfile {
            id: self.id,
            name: self.name,
            avatar: self.avatar,
            accent_color: self.accent_color,
            created_at: self.created_at,
            updated_at: self.updated_at,
            preferences,
            playback,
        }
    }
}

// --- Utility functions (kept from original) ---

fn clean_profile_name(raw: &str) -> Result<String> {
    let name = raw.trim().to_string();
    if name.is_empty() || name.len() > 32 {
        return Err(anyhow!("Profile name must be 1-32 characters"));
    }
    Ok(name)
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

use serde::{Deserialize, Serialize};
use std::sync::{OnceLock, RwLock};

static ACTIVE_APP_CONFIG: OnceLock<AppConfig> = OnceLock::new();
static BROWSER_CONFIG_OVERRIDE: OnceLock<RwLock<Option<BrowserConfig>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppConfig {
    pub server: ServerConfig,
    pub cache: CacheConfig,
    #[serde(default)]
    pub discord: DiscordConfig,
    #[serde(default)]
    pub browser: BrowserConfig,
    #[serde(default)]
    pub anilist: AnilistConfig,
}

/// Public AniList OAuth Client ID for Waluna Desktop (Implicit Grant — no secret used).
pub const DEFAULT_ANILIST_CLIENT_ID: &str = "61075";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct AnilistConfig {
    #[serde(default)]
    pub client_id: Option<String>,
}

impl AnilistConfig {
    /// Resolve o OAuth Client ID do AniList: `ANILIST_CLIENT_ID` env var > `config.toml` > padrão embutido.
    pub fn resolved_client_id(&self) -> Option<String> {
        if let Ok(value) = std::env::var("ANILIST_CLIENT_ID") {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
        if let Some(configured) = self
            .client_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return Some(configured.to_string());
        }
        Some(DEFAULT_ANILIST_CLIENT_ID.to_string())
    }

    pub fn oauth_authorize_url(&self) -> Option<String> {
        self.resolved_client_id().map(|id| {
            format!("https://anilist.co/api/v2/oauth/authorize?client_id={id}&response_type=token")
        })
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub struct BrowserConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub executable_path: String,
    #[serde(default)]
    pub cdp_url: String,
    #[serde(default)]
    pub flaresolverr_url: String,
}

impl BrowserConfig {
    pub fn has_backend(&self) -> bool {
        !self.flaresolverr_url.trim().is_empty()
            || !self.cdp_url.trim().is_empty()
            || !self.executable_path.trim().is_empty()
    }
}

pub fn set_browser_config_override(cfg: BrowserConfig) {
    let lock = BROWSER_CONFIG_OVERRIDE.get_or_init(|| RwLock::new(None));
    if let Ok(mut guard) = lock.write() {
        *guard = Some(cfg);
    }
}

pub fn active_browser_config() -> BrowserConfig {
    if let Some(lock) = BROWSER_CONFIG_OVERRIDE.get() {
        if let Ok(guard) = lock.read() {
            if let Some(cfg) = guard.as_ref() {
                return cfg.clone();
            }
        }
    }
    AppConfig::active().browser
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerConfig {
    pub host: String,
    pub port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheConfig {
    pub base_dir: String,
    pub downloads_dir: String,
    #[serde(default = "default_anilist_ttl_seconds")]
    pub anilist_ttl_seconds: u64,
    #[serde(default = "default_anizip_ttl_seconds")]
    pub anizip_ttl_seconds: u64,
    #[serde(default = "default_anizip_mapping_ttl_seconds")]
    pub anizip_mapping_ttl_seconds: u64,
    #[serde(default = "default_tmdb_ttl_seconds")]
    pub tmdb_ttl_seconds: u64,
    #[serde(default = "default_merged_anime_ttl_seconds")]
    pub merged_anime_ttl_seconds: u64,
    #[serde(default = "default_negative_ttl_seconds")]
    pub negative_ttl_seconds: u64,
    #[serde(default = "default_stale_ttl_seconds")]
    pub stale_ttl_seconds: u64,
    #[serde(default = "default_image_cache_max_mb")]
    pub image_cache_max_mb: u64,
}

const fn default_anilist_ttl_seconds() -> u64 {
    6 * 60 * 60
}

const fn default_anizip_ttl_seconds() -> u64 {
    24 * 60 * 60
}

const fn default_anizip_mapping_ttl_seconds() -> u64 {
    14 * 24 * 60 * 60
}

const fn default_tmdb_ttl_seconds() -> u64 {
    7 * 24 * 60 * 60
}

const fn default_merged_anime_ttl_seconds() -> u64 {
    60 * 60
}

const fn default_negative_ttl_seconds() -> u64 {
    12 * 60 * 60
}

const fn default_stale_ttl_seconds() -> u64 {
    30 * 24 * 60 * 60
}

const fn default_image_cache_max_mb() -> u64 {
    500
}

/// Configuracao do Discord Rich Presence.
///
/// `app_id` deve apontar para uma aplicacao do Discord criada em
/// https://discord.com/developers/applications. E publico (nao e segredo)
/// e pode ser comitado no repositorio. Variavel de ambiente
/// `WALUNA_DISCORD_APP_ID` sobrescreve este valor.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DiscordConfig {
    #[serde(default)]
    pub app_id: Option<String>,
}

impl DiscordConfig {
    /// Resolve o app id efetivo: env var tem prioridade sobre config.toml.
    /// Retorna `None` quando ambos forem vazios.
    pub fn resolved_app_id(&self) -> Option<String> {
        if let Ok(value) = std::env::var("WALUNA_DISCORD_APP_ID") {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
        self.app_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    }
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".to_string(),
            port: 8080,
        }
    }
}

impl Default for CacheConfig {
    fn default() -> Self {
        Self {
            base_dir: "./cache".to_string(),
            downloads_dir: "./cache/downloads".to_string(),
            anilist_ttl_seconds: default_anilist_ttl_seconds(),
            anizip_ttl_seconds: default_anizip_ttl_seconds(),
            anizip_mapping_ttl_seconds: default_anizip_mapping_ttl_seconds(),
            tmdb_ttl_seconds: default_tmdb_ttl_seconds(),
            merged_anime_ttl_seconds: default_merged_anime_ttl_seconds(),
            negative_ttl_seconds: default_negative_ttl_seconds(),
            stale_ttl_seconds: default_stale_ttl_seconds(),
            image_cache_max_mb: default_image_cache_max_mb(),
        }
    }
}

impl AppConfig {
    pub fn set_active(config: AppConfig) {
        let _ = ACTIVE_APP_CONFIG.set(config);
    }

    pub fn active() -> Self {
        ACTIVE_APP_CONFIG.get().cloned().unwrap_or_else(Self::load)
    }

    pub fn load() -> Self {
        if let Ok(content) = std::fs::read_to_string("config.toml") {
            match toml::from_str(&content) {
                Ok(config) => {
                    tracing::info!("Configuração carregada de config.toml");
                    return config;
                }
                Err(e) => {
                    tracing::warn!("Erro ao parsear config.toml: {}, usando padrão", e);
                }
            }
        }

        tracing::info!("Usando configuração padrão");
        Self::default()
    }

    /// Carrega `AppConfig` de um caminho especifico. Retorna `None` se o
    /// arquivo nao existir ou estiver invalido. Util para o desktop ler o
    /// `config.toml` bundled como resource do Tauri.
    pub fn load_from(path: &std::path::Path) -> Option<Self> {
        let content = std::fs::read_to_string(path).ok()?;
        match toml::from_str(&content) {
            Ok(cfg) => Some(cfg),
            Err(err) => {
                tracing::warn!(
                    path = %path.display(),
                    error = %err,
                    "Erro ao parsear config bundled, ignorando"
                );
                None
            }
        }
    }

    pub fn init_cache_dirs(&self) -> std::io::Result<()> {
        let manager = crate::infra::cache::CacheManager::from_config(&self.cache);
        crate::infra::cache::set_global_cache_manager(manager.clone());
        manager.prepare_startup().map_err(std::io::Error::other)?;
        tracing::info!("Diretórios de cache preparados com recovery");
        Ok(())
    }

    pub fn cache_config_json(&self) -> serde_json::Value {
        serde_json::json!({
            "baseDir": self.cache.base_dir,
            "downloadsDir": self.cache.downloads_dir,
            "anilistTtlSeconds": self.cache.anilist_ttl_seconds,
            "anizipTtlSeconds": self.cache.anizip_ttl_seconds,
            "anizipMappingTtlSeconds": self.cache.anizip_mapping_ttl_seconds,
            "tmdbTtlSeconds": self.cache.tmdb_ttl_seconds,
            "mergedAnimeTtlSeconds": self.cache.merged_anime_ttl_seconds,
            "negativeTtlSeconds": self.cache.negative_ttl_seconds,
            "staleTtlSeconds": self.cache.stale_ttl_seconds,
            "imageCacheMaxMb": self.cache.image_cache_max_mb,
        })
    }

    pub fn full_config_json(&self) -> serde_json::Value {
        let browser = active_browser_config();
        serde_json::json!({
            "ok": true,
            "server": {
                "host": self.server.host,
                "port": self.server.port,
            },
            "cache": self.cache_config_json(),
            "browser": {
                "enabled": browser.enabled,
                "executablePath": browser.executable_path,
                "cdpUrl": browser.cdp_url,
                "flaresolverrUrl": browser.flaresolverr_url,
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_default_config() {
        let config = AppConfig::default();
        assert_eq!(config.server.port, 8080);
    }

    #[test]
    fn reads_previous_config_without_using_legacy_fields() {
        let old = include_str!("../config.toml").replace(
            "[cache]",
            "worker_threads = 2\n\n[media]\nvideo_codec = \"libx264\"\n\n[subtitles]\nenable_ocr = false\n\n[cache]\nhls_dir = \"./cache/hls\"\nttl_seconds = 3600\nmax_size_gb = 100",
        );
        let config: AppConfig = toml::from_str(&old).unwrap();
        let json = config.full_config_json();
        assert_eq!(config.server.port, 8080);
        assert!(json.get("media").is_none());
        assert!(json["cache"].get("hlsDir").is_none());
        assert!(json["server"].get("workerThreads").is_none());
    }

    #[test]
    fn test_full_config_json() {
        let config = AppConfig::default();
        let json = config.full_config_json();
        assert!(json["ok"].as_bool().unwrap());
        assert_eq!(json["server"]["port"], 8080);
    }
}

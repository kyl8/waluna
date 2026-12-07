use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

static ACTIVE_APP_CONFIG: OnceLock<AppConfig> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppConfig {
    pub server: ServerConfig,
    pub cache: CacheConfig,
    #[serde(default)]
    pub discord: DiscordConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerConfig {
    pub host: String,
    pub port: u16,
    #[serde(default)]
    pub worker_threads: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheConfig {
    pub base_dir: String,
    pub downloads_dir: String,
    pub hls_dir: String,
    pub ttl_seconds: u64,
    pub max_size_gb: u32,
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
            worker_threads: None,
        }
    }
}

impl Default for CacheConfig {
    fn default() -> Self {
        Self {
            base_dir: "./cache".to_string(),
            downloads_dir: "./cache/downloads".to_string(),
            hls_dir: "./cache/hls".to_string(),
            ttl_seconds: 3600,
            max_size_gb: 100,
            anilist_ttl_seconds: default_anilist_ttl_seconds(),
            anizip_ttl_seconds: default_anizip_ttl_seconds(),
            anizip_mapping_ttl_seconds: default_anizip_mapping_ttl_seconds(),
            tmdb_ttl_seconds: default_tmdb_ttl_seconds(),
            merged_anime_ttl_seconds: default_merged_anime_ttl_seconds(),
            negative_ttl_seconds: default_negative_ttl_seconds(),
            stale_ttl_seconds: default_stale_ttl_seconds(),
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
            "hlsDir": self.cache.hls_dir,
            "ttlSeconds": self.cache.ttl_seconds,
            "maxSizeGb": self.cache.max_size_gb,
            "anilistTtlSeconds": self.cache.anilist_ttl_seconds,
            "anizipTtlSeconds": self.cache.anizip_ttl_seconds,
            "anizipMappingTtlSeconds": self.cache.anizip_mapping_ttl_seconds,
            "tmdbTtlSeconds": self.cache.tmdb_ttl_seconds,
            "mergedAnimeTtlSeconds": self.cache.merged_anime_ttl_seconds,
            "negativeTtlSeconds": self.cache.negative_ttl_seconds,
            "staleTtlSeconds": self.cache.stale_ttl_seconds,
        })
    }

    pub fn full_config_json(&self) -> serde_json::Value {
        serde_json::json!({
            "ok": true,
            "server": {
                "host": self.server.host,
                "port": self.server.port,
                "workerThreads": self.server.worker_threads,
            },
            "cache": self.cache_config_json(),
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
            "[media]\nvideo_codec = \"libx264\"\n\n[subtitles]\nenable_ocr = false\n\n[cache]",
        );
        let config: AppConfig = toml::from_str(&old).unwrap();
        assert_eq!(config.server.port, 8080);
        assert!(config.full_config_json().get("media").is_none());
    }

    #[test]
    fn test_full_config_json() {
        let config = AppConfig::default();
        let json = config.full_config_json();
        assert!(json["ok"].as_bool().unwrap());
        assert_eq!(json["server"]["port"], 8080);
    }
}

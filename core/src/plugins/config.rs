//! Constantes e defaults configuraveis do subsistema de plugins.
//!
//! Toda constante numerica/string usada pelo sistema de plugins vive aqui.
//! Cada uma pode ser sobrescrita por variavel de ambiente, permitindo
//! ajustar limites em producao sem recompilar.
//!
//! As variaveis lidas:
//!
//! - `WALUNA_BUNDLED_PLUGINS_DIR`         override do diretorio bundled
//! - `WALUNA_PLUGIN_EVENT_BUFFER`         capacidade do ring buffer
//! - `WALUNA_PLUGIN_EVENT_PAYLOAD_BYTES`  payload maximo por evento
//! - `WALUNA_PLUGIN_TOAST_DURATION_MS`    duracao default de `ui.toast`
//! - `WALUNA_PLUGIN_EVENT_NAME_MAX_LEN`   tamanho maximo do nome em `ui.emit`
//! - `WALUNA_PLUGIN_LOG_DEFAULT_LINES`    qtd default de linhas em `/logs`
//! - `WALUNA_PLUGIN_LOG_MAX_LINES`        qtd maxima permitida em `/logs`
//! - `WALUNA_PLUGIN_EVENT_DEFAULT_LIMIT`  qtd default em `/events`
//! - `WALUNA_PLUGIN_EVENT_MAX_LIMIT`      qtd maxima permitida em `/events`
//! - `WALUNA_DISCORD_APP_ID`              app id do Discord (lido em core.rs)

use std::path::PathBuf;

/// Defaults compilados. Use somente como ultimo recurso. APIs publicas
/// devem chamar `PluginConfig::from_env()` ou similar para respeitar overrides.
pub mod defaults {
    pub const EVENT_BUFFER_CAPACITY: usize = 64;
    pub const EVENT_PAYLOAD_MAX_BYTES: usize = 16 * 1024;
    pub const TOAST_DURATION_MS: u64 = 4000;
    pub const EVENT_NAME_MAX_LEN: usize = 96;
    pub const LOG_DEFAULT_LINES: usize = 120;
    pub const LOG_MAX_LINES: usize = 500;
    pub const LOG_MAX_BYTES: u64 = 256 * 1024;
    pub const EVENT_DEFAULT_LIMIT: usize = 60;
    pub const EVENT_MAX_LIMIT: usize = 250;
    pub const LUA_MEMORY_LIMIT_BYTES: usize = 4 * 1024 * 1024;
    pub const TOAST_VALID_KINDS: [&str; 6] = [
        "info", "success", "warning", "error", "update", "release",
    ];
    pub const TOAST_FALLBACK_KIND: &str = "info";
    pub const TOAST_VALID_PRIORITIES: [&str; 4] = ["low", "normal", "high", "critical"];
    pub const TOAST_FALLBACK_PRIORITY: &str = "normal";
    pub const BUNDLED_PLUGINS_PATH: &str = "plugins";
}

/// Configuracao runtime para o subsistema de plugins. Construida via
/// `from_env` no startup (em `core.rs`) e injetada em `PluginManager` /
/// `PluginEventBus` via `with_*`.
#[derive(Debug, Clone)]
pub struct PluginConfig {
    pub event_buffer_capacity: usize,
    pub event_payload_max_bytes: usize,
    pub toast_duration_ms: u64,
    pub event_name_max_len: usize,
    pub log_default_lines: usize,
    pub log_max_lines: usize,
    pub log_max_bytes: u64,
    pub event_default_limit: usize,
    pub event_max_limit: usize,
    pub lua_memory_limit_bytes: usize,
}

impl Default for PluginConfig {
    fn default() -> Self {
        Self {
            event_buffer_capacity: defaults::EVENT_BUFFER_CAPACITY,
            event_payload_max_bytes: defaults::EVENT_PAYLOAD_MAX_BYTES,
            toast_duration_ms: defaults::TOAST_DURATION_MS,
            event_name_max_len: defaults::EVENT_NAME_MAX_LEN,
            log_default_lines: defaults::LOG_DEFAULT_LINES,
            log_max_lines: defaults::LOG_MAX_LINES,
            log_max_bytes: defaults::LOG_MAX_BYTES,
            event_default_limit: defaults::EVENT_DEFAULT_LIMIT,
            event_max_limit: defaults::EVENT_MAX_LIMIT,
            lua_memory_limit_bytes: defaults::LUA_MEMORY_LIMIT_BYTES,
        }
    }
}

impl PluginConfig {
    pub fn from_env() -> Self {
        let mut cfg = Self::default();
        if let Some(v) = read_usize("WALUNA_PLUGIN_EVENT_BUFFER") {
            cfg.event_buffer_capacity = v.max(8);
        }
        if let Some(v) = read_usize("WALUNA_PLUGIN_EVENT_PAYLOAD_BYTES") {
            cfg.event_payload_max_bytes = v.max(256);
        }
        if let Some(v) = read_u64("WALUNA_PLUGIN_TOAST_DURATION_MS") {
            cfg.toast_duration_ms = v;
        }
        if let Some(v) = read_usize("WALUNA_PLUGIN_EVENT_NAME_MAX_LEN") {
            cfg.event_name_max_len = v.max(8);
        }
        if let Some(v) = read_usize("WALUNA_PLUGIN_LOG_DEFAULT_LINES") {
            cfg.log_default_lines = v.max(1);
        }
        if let Some(v) = read_usize("WALUNA_PLUGIN_LOG_MAX_LINES") {
            cfg.log_max_lines = v.max(cfg.log_default_lines);
        }
        if let Some(v) = read_u64("WALUNA_PLUGIN_LOG_MAX_BYTES") {
            cfg.log_max_bytes = v.max(16 * 1024);
        }
        if let Some(v) = read_usize("WALUNA_PLUGIN_EVENT_DEFAULT_LIMIT") {
            cfg.event_default_limit = v.max(1);
        }
        if let Some(v) = read_usize("WALUNA_PLUGIN_EVENT_MAX_LIMIT") {
            cfg.event_max_limit = v.max(cfg.event_default_limit);
        }
        if let Some(v) = read_usize("WALUNA_PLUGIN_LUA_MEM_LIMIT_BYTES") {
            cfg.lua_memory_limit_bytes = v.max(512 * 1024);
        }
        cfg
    }
}

/// Resolve o diretorio de plugins bundled. Ordem:
///
/// 1. `WALUNA_BUNDLED_PLUGINS_DIR` (se existir como dir)
/// 2. `./plugins` relativo ao cwd (se existir)
/// 3. `None`
pub fn resolve_bundled_plugins_dir() -> Option<PathBuf> {
    if let Ok(value) = std::env::var("WALUNA_BUNDLED_PLUGINS_DIR") {
        let trimmed = value.trim();
        if !trimmed.is_empty() {
            let path = PathBuf::from(trimmed);
            if path.exists() {
                return Some(path);
            }
        }
    }
    let cwd = std::env::current_dir().ok()?;
    cwd.ancestors()
        .flat_map(|root| [
            root.join("core/bundled/plugins"),
            root.join("bundled/plugins"),
            root.join(defaults::BUNDLED_PLUGINS_PATH),
        ])
        .find(|path| path.is_dir())
}

fn read_usize(key: &str) -> Option<usize> {
    std::env::var(key).ok().and_then(|v| v.trim().parse().ok())
}

fn read_u64(key: &str) -> Option<u64> {
    std::env::var(key).ok().and_then(|v| v.trim().parse().ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_self_consistent() {
        let cfg = PluginConfig::default();
        assert!(cfg.log_max_lines >= cfg.log_default_lines);
        assert!(cfg.event_max_limit >= cfg.event_default_limit);
        assert!(cfg.event_buffer_capacity >= 8);
        assert!(cfg.event_payload_max_bytes >= 256);
    }

    #[test]
    fn fallback_kind_is_in_valid_kinds() {
        assert!(defaults::TOAST_VALID_KINDS.contains(&defaults::TOAST_FALLBACK_KIND));
    }
}

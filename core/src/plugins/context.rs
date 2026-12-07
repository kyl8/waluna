use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginAppContext {
    pub version: String,
    pub desktop: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginContext {
    pub app: PluginAppContext,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anime: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub episode: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub player: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stream: Option<Value>,
    #[serde(default)]
    pub extra: Value,
}

impl PluginContext {
    pub fn app_start(version: impl Into<String>, desktop: bool) -> Self {
        Self {
            app: PluginAppContext {
                version: version.into(),
                desktop,
            },
            profile: None,
            anime: None,
            episode: None,
            player: None,
            stream: None,
            extra: json!({}),
        }
    }

    /// Contexto default para `POST /plugins/:id/test-hook` quando o cliente
    /// nao envia `ctx`. Usa a versao do crate (sem hardcode) e detecta
    /// `desktop` via env var `WALUNA_DESKTOP` (`1`/`true`).
    pub fn default_for_test() -> Self {
        let version = env!("CARGO_PKG_VERSION").to_string();
        let desktop = std::env::var("WALUNA_DESKTOP")
            .ok()
            .map(|v| matches!(v.trim(), "1" | "true" | "TRUE" | "yes" | "YES"))
            .unwrap_or(false);
        Self::app_start(version, desktop)
    }
}

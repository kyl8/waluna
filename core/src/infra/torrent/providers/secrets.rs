use super::TorrentProviderId;
use anyhow::Context;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::{
    env, fs,
    path::{Path, PathBuf},
    str::FromStr,
};

const USER_KEYS_ENV: &str = "WALUNA_USER_KEYS_FILE";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentBootstrapConfig {
    pub provider: TorrentProviderId,
    pub fallback_enabled: bool,
}

impl Default for TorrentBootstrapConfig {
    fn default() -> Self {
        Self {
            provider: TorrentProviderId::NekoBt,
            fallback_enabled: true,
        }
    }
}

pub fn read_nekobt_api_key() -> Option<String> {
    if let Ok(value) = env::var("NEKOBT_API_KEY") {
        let value = value.trim();
        if !value.is_empty() {
            return Some(value.to_string());
        }
    }

    let root = read_user_keys()?;
    root.pointer("/nekobt/apiKey")
        .or_else(|| root.pointer("/nekobt/api_key"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
}

pub fn read_torrent_bootstrap_config() -> Option<TorrentBootstrapConfig> {
    parse_torrent_bootstrap_config(&read_user_keys()?)
}

pub fn write_torrent_bootstrap_config(
    explicit_path: Option<&Path>,
    config: TorrentBootstrapConfig,
) -> anyhow::Result<()> {
    update_user_keys(explicit_path, |root| {
        root.insert(
            "torrent".to_string(),
            json!({
                "provider": config.provider,
                "fallback": {
                    "provider": TorrentProviderId::Nyaa,
                    "enabled": config.fallback_enabled,
                }
            }),
        );
    })
}

pub fn write_nekobt_api_key(
    explicit_path: Option<&Path>,
    api_key: Option<&str>,
) -> anyhow::Result<()> {
    update_user_keys(explicit_path, |root| {
        let api_key = api_key.map(str::trim).filter(|value| !value.is_empty());
        if let Some(api_key) = api_key {
            root.insert("nekobt".to_string(), json!({ "apiKey": api_key }));
        } else {
            root.remove("nekobt");
        }
    })
}

pub fn user_keys_path() -> PathBuf {
    user_keys_path_from(None)
}

fn parse_torrent_bootstrap_config(root: &Value) -> Option<TorrentBootstrapConfig> {
    let torrent = root.get("torrent")?;
    let provider = torrent
        .get("provider")
        .and_then(Value::as_str)
        .and_then(|value| TorrentProviderId::from_str(value).ok())?;
    let fallback_enabled = torrent
        .pointer("/fallback/enabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    Some(TorrentBootstrapConfig {
        provider,
        fallback_enabled,
    })
}

fn read_user_keys() -> Option<Value> {
    let path = existing_user_keys_path()?;
    let content = fs::read_to_string(path).ok()?;
    serde_json::from_str(&content).ok()
}

fn update_user_keys(
    explicit_path: Option<&Path>,
    update: impl FnOnce(&mut Map<String, Value>),
) -> anyhow::Result<()> {
    let path = user_keys_path_from(explicit_path);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let mut root = fs::read_to_string(&path)
        .ok()
        .and_then(|content| serde_json::from_str::<Value>(&content).ok())
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default();
    update(&mut root);

    let bytes = serde_json::to_vec_pretty(&Value::Object(root))?;
    fs::write(&path, bytes)
        .with_context(|| format!("failed to write user key store at {}", path.display()))
}

fn user_keys_path_from(explicit_path: Option<&Path>) -> PathBuf {
    if let Some(path) = explicit_path {
        return path.to_path_buf();
    }
    if let Ok(path) = env::var(USER_KEYS_ENV) {
        let path = path.trim();
        if !path.is_empty() {
            return PathBuf::from(path);
        }
    }
    existing_user_keys_path().unwrap_or_else(|| {
        env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("userkeys.json")
    })
}

fn existing_user_keys_path() -> Option<PathBuf> {
    if let Ok(path) = env::var(USER_KEYS_ENV) {
        let path = PathBuf::from(path.trim());
        if path.is_file() {
            return Some(path);
        }
    }

    let cwd = env::current_dir().ok()?;
    [
        cwd.join("userkeys.json"),
        cwd.join("../userkeys.json"),
        cwd.join("../../userkeys.json"),
        cwd.join("server/userkeys.json"),
    ]
    .into_iter()
    .find(|path| path.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_explicit_nyaa_bootstrap_config() {
        let value = json!({
            "torrent": {
                "provider": "nyaa",
                "fallback": { "provider": "nyaa", "enabled": false }
            }
        });
        let parsed = parse_torrent_bootstrap_config(&value).unwrap();
        assert_eq!(parsed.provider, TorrentProviderId::Nyaa);
        assert!(!parsed.fallback_enabled);
    }

    #[test]
    fn old_key_store_has_no_explicit_torrent_config() {
        assert!(parse_torrent_bootstrap_config(&json!({
            "tmdb": { "apiKey": "secret" }
        }))
        .is_none());
    }
}

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub entry: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub hooks: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PluginRuntimeStatus {
    ManifestLoaded,
    Loaded,
    Disabled,
    Error,
}

fn default_enabled() -> bool {
    true
}

impl PluginManifest {
    pub fn validate(&self) -> Result<(), String> {
        validate_plugin_id(&self.id)?;

        if self.name.trim().is_empty() {
            return Err("plugin name is required".to_string());
        }

        if self.version.trim().is_empty() {
            return Err("plugin version is required".to_string());
        }

        if self.entry.trim().is_empty() {
            return Err("plugin entry is required".to_string());
        }

        let entry = Path::new(&self.entry);
        if entry.is_absolute()
            || self.entry.contains("..")
            || self.entry.contains('\\')
            || self.entry.contains('/')
                && self
                    .entry
                    .split('/')
                    .any(|part| part.is_empty() || part == "." || part == "..")
        {
            return Err(
                "plugin entry must be a relative file inside the plugin directory".to_string(),
            );
        }

        Ok(())
    }

    pub fn entry_path(&self, plugin_dir: &Path) -> PathBuf {
        plugin_dir.join(&self.entry)
    }
}

pub fn validate_plugin_id(id: &str) -> Result<(), String> {
    let valid = !id.trim().is_empty()
        && id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.');

    if valid {
        Ok(())
    } else {
        Err(format!(
            "invalid plugin id '{}': use only ASCII letters, numbers, dash, underscore or dot",
            id
        ))
    }
}

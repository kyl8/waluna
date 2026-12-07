use std::{
    collections::HashMap,
    path::{Component, Path, PathBuf},
    sync::Arc,
};

use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileAvatar {
    pub id: String,
    pub name: String,
    pub accent: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileAvatarGroup {
    pub title: String,
    #[serde(default)]
    pub avatars: Vec<ProfileAvatar>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_plugin: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileAvatarManifest {
    #[serde(default)]
    groups: Vec<ProfileAvatarGroup>,
}

#[derive(Clone, Default)]
pub struct ProfileAvatarRegistry {
    groups_by_plugin: Arc<RwLock<HashMap<String, Vec<ProfileAvatarGroup>>>>,
}

impl ProfileAvatarRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_groups_blocking(
        &self,
        plugin_id: &str,
        groups: Vec<ProfileAvatarGroup>,
    ) -> Result<usize, String> {
        let plugin_id = plugin_id.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }

        let groups = normalize_groups(plugin_id, groups);
        let count = groups.iter().map(|group| group.avatars.len()).sum();
        self.groups_by_plugin
            .blocking_write()
            .insert(plugin_id.to_string(), groups);
        Ok(count)
    }

    pub fn register_manifest_blocking(
        &self,
        plugin_id: &str,
        plugin_dir: &Path,
        manifest_file: &str,
    ) -> Result<usize, String> {
        let manifest_path = safe_plugin_file(plugin_dir, manifest_file)?;
        let raw = std::fs::read_to_string(&manifest_path)
            .map_err(|err| format!("failed to read {}: {}", manifest_path.display(), err))?;
        let groups = parse_avatar_groups(&raw)?;
        self.register_groups_blocking(plugin_id, groups)
    }

    pub async fn list_groups(&self) -> Vec<ProfileAvatarGroup> {
        let groups_by_plugin = self.groups_by_plugin.read().await;
        let mut plugin_ids: Vec<_> = groups_by_plugin.keys().cloned().collect();
        plugin_ids.sort();

        plugin_ids
            .into_iter()
            .flat_map(|plugin_id| {
                groups_by_plugin
                    .get(&plugin_id)
                    .cloned()
                    .unwrap_or_default()
            })
            .collect()
    }

    pub async fn clear_plugin(&self, plugin_id: &str) {
        self.groups_by_plugin.write().await.remove(plugin_id);
    }
}

fn parse_avatar_groups(raw: &str) -> Result<Vec<ProfileAvatarGroup>, String> {
    if let Ok(groups) = serde_json::from_str::<Vec<ProfileAvatarGroup>>(raw) {
        return Ok(groups);
    }

    let manifest: ProfileAvatarManifest =
        serde_json::from_str(raw).map_err(|err| format!("invalid avatar manifest: {}", err))?;
    Ok(manifest.groups)
}

fn normalize_groups(plugin_id: &str, groups: Vec<ProfileAvatarGroup>) -> Vec<ProfileAvatarGroup> {
    groups
        .into_iter()
        .filter_map(|mut group| {
            group.title = group.title.trim().to_string();
            group.source_plugin = Some(plugin_id.to_string());
            group.avatars = group
                .avatars
                .into_iter()
                .filter_map(|avatar| normalize_avatar(plugin_id, avatar))
                .collect();

            if group.title.is_empty() || group.avatars.is_empty() {
                None
            } else {
                Some(group)
            }
        })
        .collect()
}

fn normalize_avatar(plugin_id: &str, mut avatar: ProfileAvatar) -> Option<ProfileAvatar> {
    avatar.id = avatar.id.trim().to_string();
    avatar.name = avatar.name.trim().to_string();
    avatar.accent = avatar.accent.trim().to_string();

    if avatar.id.is_empty() {
        return None;
    }
    if avatar.name.is_empty() {
        avatar.name = avatar.id.clone();
    }
    if avatar.accent.is_empty() {
        avatar.accent = "oklch(0.74 0.13 32)".to_string();
    }

    avatar.id = normalize_avatar_id(plugin_id, &avatar.id);
    Some(avatar)
}

fn normalize_avatar_id(plugin_id: &str, id: &str) -> String {
    let trimmed = id.trim();
    if trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("data:")
        || trimmed.starts_with("waluna://")
        || trimmed.starts_with("/plugins/")
    {
        return trimmed.to_string();
    }

    let local = trimmed.trim_start_matches('/');
    let Some(asset_path) = local.strip_prefix("avatars/") else {
        return trimmed.to_string();
    };
    let requested = Path::new(asset_path);
    if requested.as_os_str().is_empty()
        || requested.is_absolute()
        || requested
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return trimmed.to_string();
    }

    format!(
        "/plugins/{}/avatars/{}",
        plugin_id,
        asset_path.replace('\\', "/")
    )
}

fn safe_plugin_file(plugin_dir: &Path, file_name: &str) -> Result<PathBuf, String> {
    let requested = Path::new(file_name);
    if requested.is_absolute()
        || requested
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return Err("avatar manifest must be a file inside the plugin directory".to_string());
    }

    Ok(plugin_dir.join(requested))
}

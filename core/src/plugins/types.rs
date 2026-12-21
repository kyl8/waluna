use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginAllowConfig {
    #[serde(default)]
    pub domains: Vec<String>,
    #[serde(default)]
    pub read_paths: Vec<String>,
    #[serde(default)]
    pub write_paths: Vec<String>,
}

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
    #[serde(default = "default_priority")]
    pub priority: i32,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub allow: PluginAllowConfig,
    #[serde(default)]
    pub unsafe_flags: Vec<String>,
    #[serde(default)]
    pub hooks: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PluginRuntimeStatus {
    ManifestLoaded,
    Loaded,
    Disabled,
    PendingApproval,
    Error,
}

fn default_enabled() -> bool {
    true
}

fn default_priority() -> i32 {
    50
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

    pub fn permissions_hash(&self) -> String {
        let permissions: Vec<String> = self
            .permissions
            .iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        let domains: Vec<String> = self
            .allow
            .domains
            .iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        let read_paths: Vec<String> = self
            .allow
            .read_paths
            .iter()
            .map(|s| s.trim().replace('\\', "/"))
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        let write_paths: Vec<String> = self
            .allow
            .write_paths
            .iter()
            .map(|s| s.trim().replace('\\', "/"))
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        let unsafe_flags: Vec<String> = self
            .unsafe_flags
            .iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();

        let canonical = serde_json::json!({
            "permissions": permissions,
            "allow": {
                "domains": domains,
                "readPaths": read_paths,
                "writePaths": write_paths,
            },
            "unsafeFlags": unsafe_flags,
        });
        let bytes = serde_json::to_vec(&canonical).unwrap_or_default();
        let digest = Sha256::digest(&bytes);
        hex::encode(digest)
    }

    pub fn has_unsafe_flag(&self, flag: &str) -> bool {
        self.unsafe_flags
            .iter()
            .any(|f| f.trim().eq_ignore_ascii_case(flag))
    }
}

pub fn host_matches_domain_allowlist(host: &str, patterns: &[String]) -> bool {
    let host_norm = host.trim().trim_end_matches('.').to_ascii_lowercase();
    if host_norm.is_empty() {
        return false;
    }
    for raw in patterns {
        let pat = raw.trim().trim_end_matches('.').to_ascii_lowercase();
        if pat.is_empty() {
            continue;
        }
        if let Some(suffix) = pat.strip_prefix("*.") {
            if !suffix.is_empty() && host_norm.ends_with(&format!(".{suffix}")) {
                return true;
            }
        } else if host_norm == pat {
            return true;
        }
    }
    false
}

pub fn validate_allowed_fs_path(
    raw_path: &str,
    allowed_roots: &[String],
    plugin_dir: &Path,
    storage_dir: &Path,
    for_write: bool,
) -> Result<PathBuf, String> {
    if allowed_roots.is_empty() {
        let kind = if for_write { "writePaths" } else { "readPaths" };
        return Err(format!(
            "waluna.fs blocked: allow.{kind} is empty in plugin.json"
        ));
    }
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("fs path is required".to_string());
    }
    let requested = PathBuf::from(trimmed);
    let candidate = if requested.is_absolute() {
        requested
    } else {
        storage_dir.join(requested)
    };
    let canonical_target = canonicalize_with_missing_tail(&candidate)?;

    for root_raw in allowed_roots {
        let expanded = expand_allowed_root(root_raw, plugin_dir, storage_dir);
        let Ok(canonical_root) = canonicalize_with_missing_tail(&expanded) else {
            continue;
        };
        if canonical_target.starts_with(&canonical_root) {
            return Ok(canonical_target);
        }
    }
    Err(format!(
        "waluna.fs blocked: '{}' is outside allowed {} roots",
        trimmed,
        if for_write { "writePaths" } else { "readPaths" }
    ))
}

fn expand_allowed_root(raw: &str, plugin_dir: &Path, storage_dir: &Path) -> PathBuf {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("$PLUGIN_DIR") {
        let rel = rest.trim_start_matches(['/', '\\']);
        if rel.is_empty() {
            plugin_dir.to_path_buf()
        } else {
            plugin_dir.join(rel)
        }
    } else if let Some(rest) = trimmed.strip_prefix("$STORAGE_DIR") {
        let rel = rest.trim_start_matches(['/', '\\']);
        if rel.is_empty() {
            storage_dir.to_path_buf()
        } else {
            storage_dir.join(rel)
        }
    } else {
        let p = PathBuf::from(trimmed);
        if p.is_absolute() {
            p
        } else {
            storage_dir.join(p)
        }
    }
}

fn canonicalize_with_missing_tail(path: &Path) -> Result<PathBuf, String> {
    if path.exists() {
        return path
            .canonicalize()
            .map_err(|e| format!("failed to canonicalize path '{}': {e}", path.display()));
    }
    let mut missing = Vec::new();
    let mut current = path.to_path_buf();
    loop {
        if current.exists() {
            let mut base = current
                .canonicalize()
                .map_err(|e| format!("failed to canonicalize ancestor '{}': {e}", current.display()))?;
            for part in missing.into_iter().rev() {
                if part == ".." {
                    base.pop();
                } else if part != "." {
                    base.push(part);
                }
            }
            return Ok(base);
        }
        let Some(name) = current.file_name().map(ToOwned::to_owned) else {
            return Err(format!("path '{}' has no existing root", path.display()));
        };
        missing.push(name);
        if !current.pop() {
            return Err(format!("path '{}' has no existing root", path.display()));
        }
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

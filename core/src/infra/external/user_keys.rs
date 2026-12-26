use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use tracing::debug;

pub(crate) fn read_user_keys() -> Option<Value> {
    let mut candidates = Vec::new();

    if let Ok(path) = std::env::var("WALUNA_USER_KEYS_FILE") {
        candidates.push(PathBuf::from(path));
    }
    if let Ok(cwd) = std::env::current_dir() {
        push_candidates(&mut candidates, &cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            push_candidates(&mut candidates, exe_dir);
        }
    }
    if let Some(manifest_dir) = option_env!("CARGO_MANIFEST_DIR") {
        push_candidates(&mut candidates, &Path::new(manifest_dir).join("core"));
        push_candidates(&mut candidates, Path::new(manifest_dir));
    }

    for path in candidates {
        let Ok(content) = std::fs::read_to_string(&path) else {
            continue;
        };
        match serde_json::from_str::<Value>(&content) {
            Ok(value) => return Some(value),
            Err(error) => debug!(%error, path = %path.display(), "userkeys.json invalid"),
        }
    }

    None
}

pub(crate) fn resolve_user_keys_write_path(fallback_data_dir: &Path) -> PathBuf {
    if let Ok(path) = std::env::var("WALUNA_USER_KEYS_FILE") {
        let trimmed = path.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let path = fallback_data_dir.join("userkeys.json");
    std::env::set_var("WALUNA_USER_KEYS_FILE", &path);
    path
}

pub(crate) fn read_user_key_at(path: &Path, section: &str) -> Option<String> {
    let content = std::fs::read_to_string(path).ok()?;
    let root = serde_json::from_str::<Value>(&content).ok()?;
    root.get(section)
        .and_then(|obj| obj.get("apiKey"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

/// Applies optional updates (`Some(Some("key"))` = set, `Some(None)` = remove, `None` = keep)
/// to `userkeys.json` using the exact Desktop-compatible structure.
pub(crate) fn write_user_keys_patch(
    path: &Path,
    tmdb: Option<Option<&str>>,
    fanart_tv: Option<Option<&str>>,
) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let mut root = std::fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<Value>(&content).ok())
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default();

    root.remove("omdb");
    root.remove("tvdb");

    if let Some(next) = tmdb {
        apply_key(&mut root, "tmdb", next);
    }
    if let Some(next) = fanart_tv {
        apply_key(&mut root, "fanartTv", next);
    }

    std::fs::write(path, serde_json::to_vec_pretty(&Value::Object(root))?)?;
    Ok(())
}

fn apply_key(
    root: &mut serde_json::Map<String, Value>,
    section: &str,
    value: Option<&str>,
) {
    let cleaned = value.map(str::trim).filter(|s| !s.is_empty());
    if let Some(api_key) = cleaned {
        root.insert(section.to_string(), json!({ "apiKey": api_key }));
    } else {
        root.remove(section);
    }
}

fn push_candidates(candidates: &mut Vec<PathBuf>, base: &Path) {
    for relative in [
        "userkeys.json",
        "../userkeys.json",
        "../../userkeys.json",
        "../../../userkeys.json",
        "core/userkeys.json",
    ] {
        candidates.push(base.join(relative));
    }
}

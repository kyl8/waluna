use std::path::{Path, PathBuf};

use serde_json::Value;
use tracing::debug;

pub(super) fn read_user_keys() -> Option<Value> {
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
        push_candidates(&mut candidates, &Path::new(manifest_dir).join("server"));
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

fn push_candidates(candidates: &mut Vec<PathBuf>, base: &Path) {
    for relative in [
        "userkeys.json",
        "../userkeys.json",
        "../../userkeys.json",
        "../../../userkeys.json",
        "server/userkeys.json",
    ] {
        candidates.push(base.join(relative));
    }
}

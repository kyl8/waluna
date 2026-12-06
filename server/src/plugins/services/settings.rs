use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::db::repositories::settings as settings_repo;

const SETTINGS_KEY: &str = "waluna_settings_v2";

#[derive(Clone)]
pub struct PluginSettingsService {
    pool: SqlitePool,
    defaults: Value,
}

impl PluginSettingsService {
    pub fn new(pool: SqlitePool, defaults: Value) -> Self {
        Self { pool, defaults }
    }

    pub async fn load(&self) -> Value {
        let mut settings = self.defaults.clone();
        if let Ok(Some(raw)) = settings_repo::get(&self.pool, SETTINGS_KEY).await {
            if let Ok(saved) = serde_json::from_str::<Value>(&raw) {
                deep_merge(&mut settings, saved);
            }
        }
        settings
    }

    pub async fn patch(&self, patch: Value) -> Result<Value, String> {
        let mut current = self.load().await;
        deep_merge(&mut current, patch);
        self.persist(&current).await?;
        Ok(current)
    }

    pub async fn set_path(&self, path: &str, value: Value) -> Result<Value, String> {
        let mut current = self.load().await;
        set_dotted_path(&mut current, path, value)?;
        self.persist(&current).await?;
        Ok(current)
    }

    async fn persist(&self, value: &Value) -> Result<(), String> {
        let now = chrono::Utc::now().timestamp_millis();
        let raw = serde_json::to_string(value).map_err(|err| err.to_string())?;
        settings_repo::set(&self.pool, SETTINGS_KEY, &raw, now)
            .await
            .map_err(|err| err.to_string())
    }
}

pub fn get_dotted_path(value: &Value, path: &str) -> Value {
    let mut current = value;
    for segment in path.split('.').filter(|segment| !segment.is_empty()) {
        let Some(next) = current.get(segment) else {
            return Value::Null;
        };
        current = next;
    }
    current.clone()
}

fn set_dotted_path(value: &mut Value, path: &str, next_value: Value) -> Result<(), String> {
    let parts: Vec<_> = path
        .split('.')
        .map(str::trim)
        .filter(|segment| !segment.is_empty())
        .collect();
    if parts.is_empty() {
        return Err("settings path is required".to_string());
    }

    if !value.is_object() {
        *value = json!({});
    }

    let mut current = value;
    for part in &parts[..parts.len() - 1] {
        let object = current
            .as_object_mut()
            .ok_or_else(|| format!("settings path '{}' is not an object", part))?;
        current = object
            .entry((*part).to_string())
            .or_insert_with(|| json!({}));
        if !current.is_object() {
            *current = json!({});
        }
    }

    let object = current
        .as_object_mut()
        .ok_or_else(|| "settings parent path is not an object".to_string())?;
    object.insert(parts[parts.len() - 1].to_string(), next_value);
    Ok(())
}

fn deep_merge(target: &mut Value, patch: Value) {
    match (target, patch) {
        (Value::Object(target_map), Value::Object(patch_map)) => {
            for (key, value) in patch_map {
                match target_map.get_mut(&key) {
                    Some(existing) => deep_merge(existing, value),
                    None => {
                        target_map.insert(key, value);
                    }
                }
            }
        }
        (target, patch) => *target = patch,
    }
}

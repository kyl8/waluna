use std::{
    collections::HashMap,
    sync::{Arc, RwLock},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginUiSlot {
    pub id: String,
    pub plugin_id: String,
    pub kind: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub route: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placement: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub badge: Option<String>,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PluginUiSlotInput {
    id: String,
    label: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    icon: Option<String>,
    #[serde(default)]
    route: Option<String>,
    #[serde(default)]
    command: Option<String>,
    #[serde(default)]
    event: Option<String>,
    #[serde(default)]
    placement: Option<String>,
    #[serde(default)]
    badge: Option<String>,
    #[serde(default)]
    payload: Value,
}

#[derive(Clone, Default)]
pub struct PluginUiRegistry {
    slots_by_plugin: Arc<RwLock<HashMap<String, Vec<PluginUiSlot>>>>,
}

impl PluginUiRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_slot_blocking(
        &self,
        plugin_id: &str,
        kind: &str,
        value: Value,
    ) -> Result<PluginUiSlot, String> {
        let plugin_id = plugin_id.trim();
        let kind = kind.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }
        if kind.is_empty() {
            return Err("ui slot kind is required".to_string());
        }

        let input: PluginUiSlotInput = serde_json::from_value(value)
            .map_err(|err| format!("invalid ui slot payload: {}", err))?;
        let slot = normalize_slot(plugin_id, kind, input)?;

        let mut slots_by_plugin = self
            .slots_by_plugin
            .write()
            .map_err(|_| "ui slot registry lock poisoned".to_string())?;
        let slots = slots_by_plugin.entry(plugin_id.to_string()).or_default();
        slots.retain(|existing| !(existing.kind == slot.kind && existing.id == slot.id));
        slots.push(slot.clone());
        Ok(slot)
    }

    pub fn set_badge_blocking(
        &self,
        plugin_id: &str,
        id: &str,
        badge: Option<String>,
    ) -> Result<bool, String> {
        let mut slots_by_plugin = self
            .slots_by_plugin
            .write()
            .map_err(|_| "ui slot registry lock poisoned".to_string())?;
        let Some(slots) = slots_by_plugin.get_mut(plugin_id) else {
            return Ok(false);
        };

        let mut changed = false;
        for slot in slots.iter_mut().filter(|slot| slot.id == id) {
            slot.badge = badge.clone();
            changed = true;
        }
        Ok(changed)
    }

    pub async fn list_slots(&self) -> Vec<PluginUiSlot> {
        let slots_by_plugin = match self.slots_by_plugin.read() {
            Ok(slots) => slots,
            Err(_) => return Vec::new(),
        };
        let mut plugin_ids: Vec<_> = slots_by_plugin.keys().cloned().collect();
        plugin_ids.sort();

        plugin_ids
            .into_iter()
            .flat_map(|plugin_id| slots_by_plugin.get(&plugin_id).cloned().unwrap_or_default())
            .collect()
    }

    pub async fn clear_plugin(&self, plugin_id: &str) {
        if let Ok(mut slots_by_plugin) = self.slots_by_plugin.write() {
            slots_by_plugin.remove(plugin_id);
        }
    }

    pub async fn retain_plugins(&self, valid_plugin_ids: &[String]) {
        if let Ok(mut slots_by_plugin) = self.slots_by_plugin.write() {
            slots_by_plugin.retain(|id, _| valid_plugin_ids.iter().any(|valid| valid == id));
        }
    }
}

fn normalize_slot(
    plugin_id: &str,
    kind: &str,
    input: PluginUiSlotInput,
) -> Result<PluginUiSlot, String> {
    let id = normalize_identifier(&input.id, "ui slot id")?;
    let label = input.label.trim().to_string();
    if label.is_empty() {
        return Err("ui slot label is required".to_string());
    }

    Ok(PluginUiSlot {
        id,
        plugin_id: plugin_id.to_string(),
        kind: kind.to_string(),
        label,
        title: clean_optional(input.title),
        icon: clean_optional(input.icon),
        route: clean_optional(input.route),
        command: clean_optional(input.command),
        event: clean_optional(input.event),
        placement: clean_optional(input.placement),
        badge: clean_optional(input.badge),
        payload: input.payload,
    })
}

fn normalize_identifier(value: &str, name: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("{} is required", name));
    }
    if trimmed.len() > 80 {
        return Err(format!("{} is too long", name));
    }
    if !trimmed
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
    {
        return Err(format!(
            "{} must contain only letters, numbers, dots, hyphens or underscores",
            name
        ));
    }
    Ok(trimmed.to_string())
}

fn clean_optional(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

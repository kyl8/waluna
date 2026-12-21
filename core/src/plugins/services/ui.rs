use std::{
    collections::HashMap,
    sync::{Arc, RwLock},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::watch;

fn default_true() -> bool {
    true
}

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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tooltip: Option<String>,
    #[serde(default)]
    pub loading: bool,
    #[serde(default)]
    pub disabled: bool,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on_run: Option<String>,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginUiView {
    pub id: String,
    pub plugin_id: String,
    pub title: String,
    pub entry_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placement: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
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
    shortcut: Option<String>,
    #[serde(default)]
    tooltip: Option<String>,
    #[serde(default)]
    loading: bool,
    #[serde(default)]
    disabled: bool,
    #[serde(default = "default_true")]
    visible: bool,
    #[serde(default)]
    variant: Option<String>,
    #[serde(default, alias = "on_run")]
    on_run: Option<String>,
    #[serde(default)]
    payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginUiStyle {
    pub id: String,
    pub plugin_id: String,
    pub css: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginSettingsPreviewImage {
    pub src: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginSettingsOptionPreview {
    #[serde(default)]
    pub images: Vec<PluginSettingsPreviewImage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub badge_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginSettingsOption {
    pub value: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub badge: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preview: Option<PluginSettingsOptionPreview>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginSettingsField {
    pub id: String,
    #[serde(rename = "type")]
    pub field_type: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layout: Option<String>,
    #[serde(default)]
    pub options: Vec<PluginSettingsOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placeholder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginSettingsSchema {
    pub plugin_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub live_preview: bool,
    #[serde(default)]
    pub fields: Vec<PluginSettingsField>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PluginSettingsSchemaInput {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    live_preview: bool,
    #[serde(default)]
    fields: Vec<PluginSettingsField>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginNativeCursorProfile {
    pub plugin_id: String,
    #[serde(default = "default_native_cursor_size")]
    pub size: i32,
    #[serde(default)]
    pub roles: HashMap<String, String>,
}

fn default_native_cursor_size() -> i32 {
    32
}

#[derive(Clone)]
pub struct PluginUiRegistry {
    slots_by_plugin: Arc<RwLock<HashMap<String, Vec<PluginUiSlot>>>>,
    views_by_plugin: Arc<RwLock<HashMap<String, Vec<PluginUiView>>>>,
    state_by_plugin: Arc<RwLock<HashMap<String, HashMap<String, Value>>>>,
    settings_by_plugin: Arc<RwLock<HashMap<String, PluginSettingsSchema>>>,
    styles_by_plugin: Arc<RwLock<HashMap<String, Vec<PluginUiStyle>>>>,
    native_cursors_by_plugin: Arc<RwLock<HashMap<String, PluginNativeCursorProfile>>>,
    native_cursor_tx: Arc<watch::Sender<Option<PluginNativeCursorProfile>>>,
}

impl std::fmt::Debug for PluginUiRegistry {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PluginUiRegistry").finish_non_exhaustive()
    }
}

impl Default for PluginUiRegistry {
    fn default() -> Self {
        let (tx, _rx) = watch::channel(None);
        Self {
            slots_by_plugin: Arc::new(RwLock::new(HashMap::new())),
            views_by_plugin: Arc::new(RwLock::new(HashMap::new())),
            state_by_plugin: Arc::new(RwLock::new(HashMap::new())),
            settings_by_plugin: Arc::new(RwLock::new(HashMap::new())),
            styles_by_plugin: Arc::new(RwLock::new(HashMap::new())),
            native_cursors_by_plugin: Arc::new(RwLock::new(HashMap::new())),
            native_cursor_tx: Arc::new(tx),
        }
    }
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
        drop(slots_by_plugin);
        crate::api::handlers::ws::socket_hub().emit(
            "plugin.ui.slots",
            None,
            json!({ "pluginId": plugin_id, "slot": slot }),
        );
        Ok(slot)
    }

    pub fn update_slot_blocking(
        &self,
        plugin_id: &str,
        id: &str,
        patch: Value,
    ) -> Result<Option<PluginUiSlot>, String> {
        let mut slots_by_plugin = self
            .slots_by_plugin
            .write()
            .map_err(|_| "ui slot registry lock poisoned".to_string())?;
        let Some(slots) = slots_by_plugin.get_mut(plugin_id) else {
            return Ok(None);
        };
        let Some(slot) = slots.iter_mut().find(|slot| slot.id == id) else {
            return Ok(None);
        };
        if let Some(obj) = patch.as_object() {
            if let Some(label) = obj.get("label").and_then(Value::as_str) {
                let trimmed = label.trim();
                if !trimmed.is_empty() {
                    slot.label = trimmed.to_string();
                }
            }
            if let Some(v) = obj.get("loading").and_then(Value::as_bool) {
                slot.loading = v;
            }
            if let Some(v) = obj.get("disabled").and_then(Value::as_bool) {
                slot.disabled = v;
            }
            if let Some(v) = obj.get("visible").and_then(Value::as_bool) {
                slot.visible = v;
            }
            if obj.contains_key("tooltip") {
                slot.tooltip = obj.get("tooltip").and_then(Value::as_str).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            }
            if obj.contains_key("variant") {
                slot.variant = obj.get("variant").and_then(Value::as_str).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            }
            if obj.contains_key("badge") {
                slot.badge = obj.get("badge").and_then(Value::as_str).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            }
        }
        let updated = slot.clone();
        drop(slots_by_plugin);
        crate::api::handlers::ws::socket_hub().emit(
            "plugin.ui.slots",
            None,
            json!({ "pluginId": plugin_id, "slot": updated }),
        );
        Ok(Some(updated))
    }

    pub fn remove_slot_blocking(&self, plugin_id: &str, id: &str) -> Result<bool, String> {
        let mut slots_by_plugin = self
            .slots_by_plugin
            .write()
            .map_err(|_| "ui slot registry lock poisoned".to_string())?;
        let Some(slots) = slots_by_plugin.get_mut(plugin_id) else {
            return Ok(false);
        };
        let before = slots.len();
        slots.retain(|slot| slot.id != id);
        let removed = slots.len() != before;
        drop(slots_by_plugin);
        if removed {
            crate::api::handlers::ws::socket_hub().emit(
                "plugin.ui.slots",
                None,
                json!({ "pluginId": plugin_id, "removedId": id }),
            );
        }
        Ok(removed)
    }

    pub fn set_state_blocking(&self, plugin_id: &str, key: &str, value: Value) -> Result<(), String> {
        let k = key.trim();
        if k.is_empty() {
            return Err("state key is required".to_string());
        }
        let mut map = self
            .state_by_plugin
            .write()
            .map_err(|_| "ui state registry lock poisoned".to_string())?;
        map.entry(plugin_id.to_string())
            .or_default()
            .insert(k.to_string(), value.clone());
        drop(map);
        crate::api::handlers::ws::socket_hub().emit(
            "plugin.ui.state",
            None,
            json!({ "pluginId": plugin_id, "key": k, "value": value }),
        );
        Ok(())
    }

    pub fn get_state_blocking(&self, plugin_id: &str, key: &str) -> Value {
        self.state_by_plugin
            .read()
            .ok()
            .and_then(|map| map.get(plugin_id).and_then(|m| m.get(key.trim()).cloned()))
            .unwrap_or(Value::Null)
    }

    pub async fn list_state(&self) -> HashMap<String, HashMap<String, Value>> {
        self.state_by_plugin
            .read()
            .map(|map| map.clone())
            .unwrap_or_default()
    }

    pub fn mount_view_blocking(&self, plugin_id: &str, value: Value) -> Result<PluginUiView, String> {
        let obj = value
            .as_object()
            .ok_or_else(|| "mount_view expects a table".to_string())?;
        let raw_id = obj
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| "view id is required".to_string())?;
        let id = normalize_identifier(raw_id, "ui view id")?;
        let title = obj
            .get("title")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&id)
            .to_string();
        let entry = obj
            .get("entry")
            .or_else(|| obj.get("path"))
            .and_then(Value::as_str)
            .map(|s| s.trim().trim_start_matches('/').replace('\\', "/"))
            .filter(|s| !s.is_empty() && !s.contains(".."))
            .ok_or_else(|| "view entry html path is required".to_string())?;
        let entry_url = format!("/plugins/{plugin_id}/view/{entry}");
        let view = PluginUiView {
            id: id.clone(),
            plugin_id: plugin_id.to_string(),
            title,
            entry_url,
            placement: clean_optional(obj.get("placement").and_then(Value::as_str).map(ToString::to_string)),
            width: obj.get("width").and_then(Value::as_u64).map(|v| v as u32),
            height: obj.get("height").and_then(Value::as_u64).map(|v| v as u32),
            payload: obj.get("payload").cloned().unwrap_or(Value::Null),
        };
        let mut views = self
            .views_by_plugin
            .write()
            .map_err(|_| "ui view registry lock poisoned".to_string())?;
        let list = views.entry(plugin_id.to_string()).or_default();
        list.retain(|v| v.id != id);
        list.push(view.clone());
        drop(views);
        crate::api::handlers::ws::socket_hub().emit(
            "plugin.ui.views",
            None,
            json!({ "pluginId": plugin_id, "view": view }),
        );
        Ok(view)
    }

    pub fn unmount_view_blocking(&self, plugin_id: &str, id: &str) -> Result<bool, String> {
        let mut views = self
            .views_by_plugin
            .write()
            .map_err(|_| "ui view registry lock poisoned".to_string())?;
        let Some(list) = views.get_mut(plugin_id) else {
            return Ok(false);
        };
        let before = list.len();
        list.retain(|v| v.id != id);
        let removed = list.len() != before;
        drop(views);
        if removed {
            crate::api::handlers::ws::socket_hub().emit(
                "plugin.ui.views",
                None,
                json!({ "pluginId": plugin_id, "removedId": id }),
            );
        }
        Ok(removed)
    }

    pub async fn list_views(&self) -> Vec<PluginUiView> {
        let Ok(map) = self.views_by_plugin.read() else {
            return Vec::new();
        };
        let mut ids: Vec<_> = map.keys().cloned().collect();
        ids.sort();
        ids.into_iter()
            .flat_map(|id| map.get(&id).cloned().unwrap_or_default())
            .collect()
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
        if let Ok(mut views_by_plugin) = self.views_by_plugin.write() {
            views_by_plugin.remove(plugin_id);
        }
        if let Ok(mut state_by_plugin) = self.state_by_plugin.write() {
            state_by_plugin.remove(plugin_id);
        }
        if let Ok(mut settings_by_plugin) = self.settings_by_plugin.write() {
            settings_by_plugin.remove(plugin_id);
        }
        if let Ok(mut styles_by_plugin) = self.styles_by_plugin.write() {
            styles_by_plugin.remove(plugin_id);
        }
        if let Ok(mut native) = self.native_cursors_by_plugin.write() {
            if native.remove(plugin_id).is_some() {
                self.publish_effective_native_cursors(&native);
            }
        }
    }

    pub async fn retain_plugins(&self, valid_plugin_ids: &[String]) {
        if let Ok(mut slots_by_plugin) = self.slots_by_plugin.write() {
            slots_by_plugin.retain(|id, _| valid_plugin_ids.iter().any(|valid| valid == id));
        }
        if let Ok(mut views_by_plugin) = self.views_by_plugin.write() {
            views_by_plugin.retain(|id, _| valid_plugin_ids.iter().any(|valid| valid == id));
        }
        if let Ok(mut state_by_plugin) = self.state_by_plugin.write() {
            state_by_plugin.retain(|id, _| valid_plugin_ids.iter().any(|valid| valid == id));
        }
        if let Ok(mut settings_by_plugin) = self.settings_by_plugin.write() {
            settings_by_plugin.retain(|id, _| valid_plugin_ids.iter().any(|valid| valid == id));
        }
        if let Ok(mut styles_by_plugin) = self.styles_by_plugin.write() {
            styles_by_plugin.retain(|id, _| valid_plugin_ids.iter().any(|valid| valid == id));
        }
        if let Ok(mut native) = self.native_cursors_by_plugin.write() {
            let before = native.len();
            native.retain(|id, _| valid_plugin_ids.iter().any(|valid| valid == id));
            if native.len() != before {
                self.publish_effective_native_cursors(&native);
            }
        }
    }

    pub fn register_settings_blocking(
        &self,
        plugin_id: &str,
        value: Value,
    ) -> Result<PluginSettingsSchema, String> {
        let plugin_id = plugin_id.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }
        let input: PluginSettingsSchemaInput = serde_json::from_value(value)
            .map_err(|err| format!("invalid plugin settings schema: {}", err))?;

        let mut normalized_fields = Vec::with_capacity(input.fields.len());
        for mut field in input.fields {
            field.id = normalize_identifier(&field.id, "setting field id")?;
            field.field_type = field.field_type.trim().to_ascii_lowercase();
            field.label = field.label.trim().to_string();
            if field.label.is_empty() {
                return Err(format!("setting '{}' label is required", field.id));
            }
            if !matches!(
                field.field_type.as_str(),
                "boolean" | "select" | "text" | "number" | "range"
            ) {
                return Err(format!(
                    "unsupported setting field type '{}' for '{}'",
                    field.field_type, field.id
                ));
            }
            field.description = clean_optional(field.description);
            field.layout = clean_optional(field.layout);
            field.placeholder = clean_optional(field.placeholder);
            normalized_fields.push(field);
        }

        let schema = PluginSettingsSchema {
            plugin_id: plugin_id.to_string(),
            title: clean_optional(input.title).unwrap_or_else(|| "Configurações".to_string()),
            description: clean_optional(input.description),
            live_preview: input.live_preview,
            fields: normalized_fields,
        };

        let mut settings_by_plugin = self
            .settings_by_plugin
            .write()
            .map_err(|_| "ui settings registry lock poisoned".to_string())?;
        settings_by_plugin.insert(plugin_id.to_string(), schema.clone());
        Ok(schema)
    }

    pub async fn get_settings_schema(&self, plugin_id: &str) -> Option<PluginSettingsSchema> {
        self.settings_by_plugin
            .read()
            .ok()
            .and_then(|map| map.get(plugin_id).cloned())
    }

    pub fn get_settings_schema_blocking(&self, plugin_id: &str) -> Option<PluginSettingsSchema> {
        self.settings_by_plugin
            .read()
            .ok()
            .and_then(|map| map.get(plugin_id).cloned())
    }

    pub async fn list_settings_schemas(&self) -> Vec<PluginSettingsSchema> {
        let Ok(map) = self.settings_by_plugin.read() else {
            return Vec::new();
        };
        let mut ids: Vec<_> = map.keys().cloned().collect();
        ids.sort();
        ids.into_iter().filter_map(|id| map.get(&id).cloned()).collect()
    }

    pub fn set_style_blocking(
        &self,
        plugin_id: &str,
        style_id: &str,
        css: &str,
    ) -> Result<PluginUiStyle, String> {
        let plugin_id = plugin_id.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }
        let id = normalize_identifier(style_id, "ui style id")?;
        if css.len() > 256 * 1024 {
            return Err("ui style css exceeds 256KiB limit".to_string());
        }
        let style = PluginUiStyle {
            id: id.clone(),
            plugin_id: plugin_id.to_string(),
            css: css.to_string(),
        };
        let mut styles_by_plugin = self
            .styles_by_plugin
            .write()
            .map_err(|_| "ui style registry lock poisoned".to_string())?;
        let styles = styles_by_plugin.entry(plugin_id.to_string()).or_default();
        styles.retain(|existing| existing.id != id);
        styles.push(style.clone());
        Ok(style)
    }

    pub fn clear_style_blocking(&self, plugin_id: &str, style_id: &str) -> Result<bool, String> {
        let id = normalize_identifier(style_id, "ui style id")?;
        let mut styles_by_plugin = self
            .styles_by_plugin
            .write()
            .map_err(|_| "ui style registry lock poisoned".to_string())?;
        let Some(styles) = styles_by_plugin.get_mut(plugin_id.trim()) else {
            return Ok(false);
        };
        let before = styles.len();
        styles.retain(|existing| existing.id != id);
        Ok(styles.len() != before)
    }

    pub async fn list_styles(&self) -> Vec<PluginUiStyle> {
        let Ok(map) = self.styles_by_plugin.read() else {
            return Vec::new();
        };
        let mut ids: Vec<_> = map.keys().cloned().collect();
        ids.sort();
        ids.into_iter()
            .flat_map(|id| map.get(&id).cloned().unwrap_or_default())
            .collect()
    }

    pub fn set_native_cursors_blocking(
        &self,
        plugin_id: &str,
        size: i32,
        roles: HashMap<String, String>,
    ) -> Result<PluginNativeCursorProfile, String> {
        let plugin_id = plugin_id.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }
        if roles.is_empty() {
            return Err("at least one cursor role path is required".to_string());
        }
        let clamped_size = if size <= 0 {
            32
        } else {
            size.clamp(16, 96)
        };
        let profile = PluginNativeCursorProfile {
            plugin_id: plugin_id.to_string(),
            size: clamped_size,
            roles,
        };
        let mut map = self
            .native_cursors_by_plugin
            .write()
            .map_err(|_| "native cursor registry lock poisoned".to_string())?;
        map.insert(plugin_id.to_string(), profile.clone());
        self.publish_effective_native_cursors(&map);
        Ok(profile)
    }

    pub fn clear_native_cursors_blocking(&self, plugin_id: &str) -> Result<bool, String> {
        let mut map = self
            .native_cursors_by_plugin
            .write()
            .map_err(|_| "native cursor registry lock poisoned".to_string())?;
        let removed = map.remove(plugin_id.trim()).is_some();
        if removed {
            self.publish_effective_native_cursors(&map);
        }
        Ok(removed)
    }

    pub fn subscribe_native_cursors(&self) -> watch::Receiver<Option<PluginNativeCursorProfile>> {
        self.native_cursor_tx.subscribe()
    }

    pub fn current_native_cursors(&self) -> Option<PluginNativeCursorProfile> {
        self.native_cursor_tx.borrow().clone()
    }

    fn publish_effective_native_cursors(&self, map: &HashMap<String, PluginNativeCursorProfile>) {
        let mut ids: Vec<_> = map.keys().cloned().collect();
        ids.sort();
        let next = ids.into_iter().find_map(|id| map.get(&id).cloned());
        self.native_cursor_tx.send_replace(next);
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
        shortcut: clean_optional(input.shortcut),
        tooltip: clean_optional(input.tooltip),
        loading: input.loading,
        disabled: input.disabled,
        visible: input.visible,
        variant: clean_optional(input.variant),
        on_run: clean_optional(input.on_run),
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
